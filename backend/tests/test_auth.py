from __future__ import annotations

import asyncio
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from http.cookies import SimpleCookie
import io
import json
import operator
import os
import threading
import unittest
import urllib.error
from unittest.mock import patch
from typing import Any, Iterator

from sqlalchemy.dialects import postgresql
from sqlalchemy.exc import IntegrityError
from sqlalchemy.schema import CreateTable
from sqlalchemy.sql.dml import Delete, Update

from app.ai.planner import GeminiDiagramPlan, PlannedNode
from app.api.routes import ai as ai_routes
from app.api.routes import auth as auth_routes
from app.api.routes import boards as boards_routes
from app.core.config import BACKEND_ROOT, Settings, settings
from app.core.rate_limit import rate_limiter
from app.core.security import hash_session_token, hash_verification_token
from app.db.database import get_database_identity, normalize_database_url, resolve_database_url
from app.db.models import Board, EmailVerificationToken, SessionRecord, User
from app.main import app
from app.services import email as email_service


class ASGIResponse:
    def __init__(self, status_code: int, raw_headers: list[tuple[bytes, bytes]], body: bytes) -> None:
        self.status_code = status_code
        self.raw_headers = raw_headers
        self.body = body

    @property
    def set_cookie_headers(self) -> list[str]:
        return [
            value.decode("latin-1")
            for name, value in self.raw_headers
            if name.lower() == b"set-cookie"
        ]

    def json(self) -> Any:
        if not self.body:
            return None
        return json.loads(self.body.decode("utf-8"))


async def _call_asgi(
    method: str,
    path: str,
    json_body: dict[str, Any] | None = None,
    cookies: dict[str, str] | None = None,
) -> ASGIResponse:
    body_bytes = b""
    headers: list[tuple[bytes, bytes]] = [(b"host", b"testserver")]
    if json_body is not None:
        body_bytes = json.dumps(json_body).encode("utf-8")
        headers.append((b"content-type", b"application/json"))
        headers.append((b"content-length", str(len(body_bytes)).encode("ascii")))
    if cookies:
        cookie_str = "; ".join(f"{k}={v}" for k, v in cookies.items())
        headers.append((b"cookie", cookie_str.encode("latin-1")))

    scope = {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": "2.3"},
        "http_version": "1.1",
        "method": method.upper(),
        "scheme": "http",
        "path": path,
        "raw_path": path.encode("ascii"),
        "query_string": b"",
        "headers": headers,
        "client": ("127.0.0.1", 50000),
        "server": ("testserver", 80),
    }

    sent_body = False
    status_code = 500
    response_headers: list[tuple[bytes, bytes]] = []
    chunks: list[bytes] = []

    async def receive() -> dict[str, Any]:
        nonlocal sent_body
        if not sent_body:
            sent_body = True
            return {"type": "http.request", "body": body_bytes, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message: dict[str, Any]) -> None:
        nonlocal status_code, response_headers
        if message["type"] == "http.response.start":
            status_code = int(message["status"])
            response_headers = list(message.get("headers", []))
        elif message["type"] == "http.response.body":
            chunks.append(message.get("body", b""))

    await app(scope, receive, send)
    return ASGIResponse(status_code=status_code, raw_headers=response_headers, body=b"".join(chunks))


def request_asgi(
    method: str,
    path: str,
    json_body: dict[str, Any] | None = None,
    cookies: dict[str, str] | None = None,
) -> ASGIResponse:
    return asyncio.run(_call_asgi(method, path, json_body=json_body, cookies=cookies))


def extract_session_cookie(res: ASGIResponse) -> str | None:
    jar = SimpleCookie()
    for header in res.set_cookie_headers:
        jar.load(header)
    morsel = jar.get(settings.session_cookie_name)
    return morsel.value if morsel is not None else None


def extract_token_from_url(verification_url: str) -> str:
    return verification_url.split("token=", 1)[1]


class _FakeResult:
    def __init__(self, rows: list[Any]) -> None:
        self._rows = rows

    def scalar_one_or_none(self) -> Any:
        return self._rows[0] if self._rows else None

    def scalars(self) -> list[Any]:
        return list(self._rows)

    def first(self) -> Any:
        return self._rows[0] if self._rows else None


def _flatten_criteria(whereclause: Any) -> tuple[Any, ...]:
    if whereclause is None:
        return ()
    if hasattr(whereclause, "clauses"):
        items: list[Any] = []
        for sub in whereclause.clauses:
            items.extend(_flatten_criteria(sub))
        return tuple(items)
    return (whereclause,)


def _matches_criteria(record: Any, criteria: tuple[Any, ...]) -> bool:
    for criterion in criteria:
        field_name = criterion.left.key
        actual = getattr(record, field_name)
        op_fn = criterion.operator

        if getattr(op_fn, "__name__", "") == "is_" or criterion.right.__class__.__name__ == "Null":
            expected = None
            if actual is not expected:
                return False
            continue

        expected = criterion.right.value
        if op_fn is operator.eq:
            if actual != expected:
                return False
        elif op_fn is operator.le:
            if actual is None or not (actual <= expected):
                return False
        elif op_fn is operator.gt:
            if actual is None or not (actual > expected):
                return False
        elif getattr(op_fn, "__name__", "") == "in_op":
            if actual not in expected:
                return False
        else:
            raise AssertionError(f"Unsupported test operator: {op_fn}")
    return True


class _InMemoryStore:
    def __init__(self) -> None:
        self.lock = threading.RLock()
        self.users: dict[str, User] = {}
        self.sessions: dict[str, SessionRecord] = {}
        self.verification_tokens: dict[str, EmailVerificationToken] = {}
        self.boards: dict[str, Board] = {}


class _InMemoryAuthSession:
    def __init__(self, store: _InMemoryStore) -> None:
        self._store = store
        self._store.lock.acquire()
        self._released = False
        self._added_users: list[User] = []
        self._added_sessions: list[SessionRecord] = []
        self._added_tokens: list[EmailVerificationToken] = []
        self._added_boards: list[Board] = []
        self._deleted_boards: list[str] = []
        self._snapshot_users = {k: dict(v.__dict__) for k, v in store.users.items()}
        self._snapshot_sessions = {k: dict(v.__dict__) for k, v in store.sessions.items()}
        self._snapshot_tokens = {
            k: dict(v.__dict__) for k, v in store.verification_tokens.items()
        }
        self._snapshot_boards = {k: dict(v.__dict__) for k, v in store.boards.items()}

    def add(self, obj: Any) -> None:
        if isinstance(obj, User):
            self._added_users.append(obj)
        elif isinstance(obj, SessionRecord):
            self._added_sessions.append(obj)
        elif isinstance(obj, EmailVerificationToken):
            self._added_tokens.append(obj)
        elif isinstance(obj, Board):
            self._added_boards.append(obj)

    def delete(self, obj: Any) -> None:
        if isinstance(obj, Board):
            self._deleted_boards.append(obj.id)

    def flush(self) -> None:
        for user in self._added_users:
            if any(existing.email == user.email for existing in self._store.users.values()):
                raise IntegrityError("INSERT INTO users", {}, Exception("duplicate email"))
            self._store.users[user.id] = user
        self._added_users.clear()

        for session_record in self._added_sessions:
            self._store.sessions[session_record.id] = session_record
        self._added_sessions.clear()

        for token_record in self._added_tokens:
            if any(
                existing.token_hash == token_record.token_hash
                for existing in self._store.verification_tokens.values()
            ):
                raise IntegrityError("INSERT INTO tokens", {}, Exception("duplicate token_hash"))
            self._store.verification_tokens[token_record.id] = token_record
        self._added_tokens.clear()

        for board in self._added_boards:
            self._store.boards[board.id] = board
        self._added_boards.clear()

        for board_id in self._deleted_boards:
            self._store.boards.pop(board_id, None)
        self._deleted_boards.clear()

    def _table_map(self, table_name: str) -> dict[str, Any]:
        if table_name == "users":
            return self._store.users
        if table_name == "sessions":
            return self._store.sessions
        if table_name == "email_verification_tokens":
            return self._store.verification_tokens
        if table_name == "boards":
            return self._store.boards
        raise AssertionError(f"Unknown table in test double: {table_name}")

    def execute(self, statement: Any) -> _FakeResult:
        if isinstance(statement, Delete):
            target = self._table_map(statement.table.name)
            criteria = _flatten_criteria(statement.whereclause)
            to_delete = [
                row_id for row_id, row in target.items() if _matches_criteria(row, criteria)
            ]
            for row_id in to_delete:
                del target[row_id]
            return _FakeResult([])

        if isinstance(statement, Update):
            target = self._table_map(statement.table.name)
            criteria = _flatten_criteria(statement.whereclause)
            values_map = {
                col.key: val_bind.value if hasattr(val_bind, "value") else val_bind
                for col, val_bind in statement._values.items()
            }
            returned_rows: list[Any] = []
            for row in target.values():
                if not _matches_criteria(row, criteria):
                    continue
                for key, value in values_map.items():
                    if getattr(value, "__class__", None).__name__ == "Function":
                        # Support func.coalesce(User.email_verified_at, now)
                        args = list(value.clauses)
                        current = getattr(row, args[0].key)
                        fallback = args[1].value
                        setattr(row, key, current if current is not None else fallback)
                    else:
                        setattr(row, key, value)
                if statement._returning:
                    returned_rows.append(
                        tuple(getattr(row, expr.key) for expr in statement._returning)
                    )
            return _FakeResult(returned_rows)

        entities = [desc["entity"] for desc in statement.column_descriptions]
        criteria = _flatten_criteria(statement.whereclause)

        if entities == [User]:
            matches = [
                user for user in self._store.users.values() if _matches_criteria(user, criteria)
            ]
            return _FakeResult(matches)

        if entities == [EmailVerificationToken]:
            matches = [
                tok
                for tok in self._store.verification_tokens.values()
                if _matches_criteria(tok, criteria)
            ]
            matches.sort(key=lambda tok: tok.created_at)
            return _FakeResult(matches)

        if entities == [SessionRecord, User]:
            matches = []
            for sess in self._store.sessions.values():
                if _matches_criteria(sess, criteria):
                    user = self._store.users.get(sess.user_id)
                    if user is not None:
                        matches.append((sess, user))
            return _FakeResult(matches)

        if entities == [Board]:
            matches = [
                board for board in self._store.boards.values() if _matches_criteria(board, criteria)
            ]
            matches.sort(key=lambda board: board.updated_at, reverse=True)
            return _FakeResult(matches)

        raise AssertionError(f"Unsupported statement entities in test double: {entities}")

    def commit(self) -> None:
        self.flush()

    def rollback(self) -> None:
        self._added_users.clear()
        self._added_sessions.clear()
        self._added_tokens.clear()
        self._added_boards.clear()
        self._deleted_boards.clear()
        self._restore_dict(self._store.users, User, self._snapshot_users)
        self._restore_dict(self._store.sessions, SessionRecord, self._snapshot_sessions)
        self._restore_dict(
            self._store.verification_tokens, EmailVerificationToken, self._snapshot_tokens
        )
        self._restore_dict(self._store.boards, Board, self._snapshot_boards)

    def _restore_dict(
        self, target: dict[str, Any], model_cls: type[Any], snapshot: dict[str, dict[str, Any]]
    ) -> None:
        target.clear()
        for key, attrs in snapshot.items():
            clean = {k: v for k, v in attrs.items() if k != "_sa_instance_state"}
            target[key] = model_cls(**clean)

    def close(self) -> None:
        if not self._released:
            self._released = True
            self._store.lock.release()


class AuthEmailVerificationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.original_db_url = settings.database_url
        self.original_ai_key = settings.gemini_api_key
        self.original_resend_key = settings.resend_api_key
        self.original_email_from = settings.email_from
        self.original_frontend_url = settings.frontend_url
        self.original_auth_limit = settings.auth_rate_limit_requests
        self.original_resend_limit = settings.resend_rate_limit_requests
        self.original_delivery_limit = settings.email_delivery_rate_limit_requests
        self.original_ai_limit = settings.ai_rate_limit_requests
        self.original_ai_guest_enabled = settings.ai_guest_enabled
        self.original_ai_guest_limit = settings.ai_guest_quota_requests
        self.original_max_tokens = settings.max_active_verification_tokens_per_user
        self.original_db_session = auth_routes.db_session
        self.original_boards_db_session = boards_routes.db_session

        settings.gemini_api_key = ""
        settings.resend_api_key = "re_test_mock_key_unused"
        settings.email_from = "Whiteboard <onboarding@resend.dev>"
        settings.frontend_url = "http://localhost:5173"
        settings.auth_rate_limit_requests = 20
        settings.resend_rate_limit_requests = 5
        settings.email_delivery_rate_limit_requests = 10
        settings.ai_rate_limit_requests = 30
        settings.ai_guest_enabled = False
        settings.ai_guest_quota_requests = 3
        settings.max_active_verification_tokens_per_user = 3
        rate_limiter.reset()

        self.store = _InMemoryStore()
        self.sent_emails: list[dict[str, Any]] = []

        @contextmanager
        def _test_db_session() -> Iterator[Any]:
            session = _InMemoryAuthSession(self.store)
            try:
                yield session
                session.commit()
            except Exception:
                session.rollback()
                raise
            finally:
                session.close()

        auth_routes.db_session = _test_db_session
        boards_routes.db_session = _test_db_session

        def _fake_resend_post(payload: dict[str, Any], api_key: str) -> dict[str, Any]:
            self.sent_emails.append({"payload": payload, "api_key": api_key})
            return {"id": f"email_{len(self.sent_emails)}"}

        self.resend_patcher = patch.object(email_service, "_post_resend_json", side_effect=_fake_resend_post)
        self.resend_patcher.start()

    def tearDown(self) -> None:
        self.resend_patcher.stop()
        auth_routes.db_session = self.original_db_session
        boards_routes.db_session = self.original_boards_db_session
        settings.database_url = self.original_db_url
        settings.gemini_api_key = self.original_ai_key
        settings.resend_api_key = self.original_resend_key
        settings.email_from = self.original_email_from
        settings.frontend_url = self.original_frontend_url
        settings.auth_rate_limit_requests = self.original_auth_limit
        settings.resend_rate_limit_requests = self.original_resend_limit
        settings.email_delivery_rate_limit_requests = self.original_delivery_limit
        settings.ai_rate_limit_requests = self.original_ai_limit
        settings.ai_guest_enabled = self.original_ai_guest_enabled
        settings.ai_guest_quota_requests = self.original_ai_guest_limit
        settings.max_active_verification_tokens_per_user = self.original_max_tokens
        rate_limiter.reset()

    def test_only_postgresql_urls_are_accepted_and_ddl_compiles(self) -> None:
        self.assertEqual(
            normalize_database_url("postgres://user:pass@localhost:5432/whiteboard"),
            "postgresql+psycopg://user:pass@localhost:5432/whiteboard",
        )
        self.assertEqual(
            normalize_database_url("postgresql://user:pass@localhost:5432/whiteboard"),
            "postgresql+psycopg://user:pass@localhost:5432/whiteboard",
        )
        self.assertEqual(
            resolve_database_url("postgresql+psycopg://postgres:secret@127.0.0.1:5432/whiteboard"),
            "postgresql+psycopg://postgres:secret@127.0.0.1:5432/whiteboard",
        )

        with self.assertRaises(ValueError):
            normalize_database_url("sqlite:///whiteboard.db")
        with self.assertRaises(ValueError):
            normalize_database_url("")
        with self.assertRaises(ValueError):
            normalize_database_url(None)

        users_ddl = str(CreateTable(User.__table__).compile(dialect=postgresql.dialect()))
        tokens_ddl = str(
            CreateTable(EmailVerificationToken.__table__).compile(dialect=postgresql.dialect())
        )
        self.assertIn("email_verified BOOLEAN", users_ddl)
        self.assertIn("email_verified_at TIMESTAMP WITH TIME ZONE", users_ddl)
        self.assertIn("REFERENCES users (id) ON DELETE CASCADE", tokens_ddl)
        self.assertIsNone(Settings.model_fields["database_url"].default)
        self.assertEqual(BACKEND_ROOT.name, "backend")
        self.assertEqual(Settings.model_config.get("env_file"), str(BACKEND_ROOT / ".env"))
        self.assertFalse(os.path.exists("data/whiteboard.db"))

    def test_verify_schema_current_rejects_unmigrated_users_table(self) -> None:
        from unittest.mock import MagicMock
        from app.db.database import _verify_schema_current

        fake_inspector = MagicMock()
        fake_inspector.get_table_names.return_value = ["users", "sessions"]
        fake_inspector.get_columns.return_value = [
            {"name": "id"},
            {"name": "email"},
            {"name": "password_hash"},
            {"name": "created_at"},
        ]

        with patch("app.db.database.inspect", return_value=fake_inspector):
            with self.assertRaises(RuntimeError) as ctx:
                _verify_schema_current(MagicMock())

        self.assertIn("alembic upgrade head", str(ctx.exception))

        # Upgraded schema passes inspection
        fake_inspector.get_table_names.return_value = [
            "users",
            "sessions",
            "email_verification_tokens",
            "boards",
        ]
        fake_inspector.get_columns.return_value = [
            {"name": "id"},
            {"name": "email"},
            {"name": "password_hash"},
            {"name": "email_verified"},
            {"name": "email_verified_at"},
            {"name": "created_at"},
        ]
        with patch("app.db.database.inspect", return_value=fake_inspector):
            _verify_schema_current(MagicMock())

    def test_register_creates_unverified_account_hashes_token_and_blocks_login_until_verified(self) -> None:
        res = request_asgi(
            "POST",
            "/api/auth/register",
            json_body={"email": "  Alice@Example.com ", "password": "strong-password-1"},
        )
        self.assertEqual(res.status_code, 201)
        body = res.json()
        self.assertTrue(body["verification_required"])
        self.assertEqual(body["user"]["email"], "alice@example.com")
        self.assertFalse(body["user"]["email_verified"])
        self.assertIsNone(extract_session_cookie(res))
        self.assertEqual(len(self.store.sessions), 0)

        self.assertEqual(len(self.sent_emails), 1)
        sent_payload = self.sent_emails[0]["payload"]
        self.assertEqual(sent_payload["to"], ["alice@example.com"])
        self.assertEqual(sent_payload["from"], "Whiteboard <onboarding@resend.dev>")
        self.assertIn("http://localhost:5173/verify-email?token=", sent_payload["html"])
        self.assertIn("http://localhost:5173/verify-email?token=", sent_payload["text"])
        raw_token = extract_token_from_url(sent_payload["text"].split("http://localhost:5173/verify-email?", 1)[1].splitlines()[0])

        user_row = next(iter(self.store.users.values()))
        token_row = next(iter(self.store.verification_tokens.values()))
        self.assertFalse(user_row.email_verified)
        self.assertTrue(user_row.password_hash.startswith("scrypt$"))
        self.assertNotEqual(token_row.token_hash, raw_token)
        self.assertEqual(token_row.token_hash, hash_verification_token(raw_token))

        # Unverified account cannot log in
        unverified_login = request_asgi(
            "POST",
            "/api/auth/login",
            json_body={"email": "alice@example.com", "password": "strong-password-1"},
        )
        self.assertEqual(unverified_login.status_code, 403)
        self.assertEqual(unverified_login.json()["detail"]["code"], "EMAIL_NOT_VERIFIED")
        self.assertIsNone(extract_session_cookie(unverified_login))

        # Logout still works even while unverified
        logout_unverified = request_asgi("POST", "/api/auth/logout")
        self.assertEqual(logout_unverified.status_code, 204)

        # Duplicate registration fails safely without sending email
        dup = request_asgi(
            "POST",
            "/api/auth/register",
            json_body={"email": "ALICE@example.com", "password": "another-password-2"},
        )
        self.assertEqual(dup.status_code, 409)
        self.assertEqual(dup.json()["detail"]["code"], "EMAIL_IN_USE")
        self.assertEqual(len(self.sent_emails), 1)

        # Verify email with raw token
        verify = request_asgi("POST", "/api/auth/verify-email", json_body={"token": raw_token})
        self.assertEqual(verify.status_code, 200)
        self.assertTrue(verify.json()["email_verified"])
        user_row = self.store.users[user_row.id]
        token_row = self.store.verification_tokens[token_row.id]
        self.assertTrue(user_row.email_verified)
        self.assertIsNotNone(user_row.email_verified_at)
        self.assertIsNotNone(token_row.used_at)

        # Token reuse is rejected
        reused = request_asgi("POST", "/api/auth/verify-email", json_body={"token": raw_token})
        self.assertEqual(reused.status_code, 400)
        self.assertEqual(reused.json()["detail"]["code"], "VERIFICATION_TOKEN_USED")

        # Verified user can log in and use sessions normally
        login = request_asgi(
            "POST",
            "/api/auth/login",
            json_body={"email": "ALICE@Example.com", "password": "strong-password-1"},
        )
        self.assertEqual(login.status_code, 200)
        session_cookie = extract_session_cookie(login)
        self.assertIsNotNone(session_cookie)
        assert session_cookie is not None

        me = request_asgi("GET", "/api/auth/me", cookies={settings.session_cookie_name: session_cookie})
        self.assertEqual(me.status_code, 200)
        self.assertTrue(me.json()["user"]["email_verified"])

        logout = request_asgi(
            "POST",
            "/api/auth/logout",
            cookies={settings.session_cookie_name: session_cookie},
        )
        self.assertEqual(logout.status_code, 204)

        me_after_logout = request_asgi(
            "GET",
            "/api/auth/me",
            cookies={settings.session_cookie_name: session_cookie},
        )
        self.assertEqual(me_after_logout.status_code, 401)

    def test_register_rolls_back_user_and_token_when_resend_fails(self) -> None:
        with patch.object(
            email_service,
            "_post_resend_json",
            side_effect=urllib.error.URLError("Resend unreachable"),
        ):
            failed = request_asgi(
                "POST",
                "/api/auth/register",
                json_body={"email": "failuser@example.com", "password": "strong-password-1"},
            )

        self.assertEqual(failed.status_code, 502)
        self.assertEqual(failed.json()["detail"]["code"], "EMAIL_DELIVERY_FAILED")
        self.assertNotIn("Resend unreachable", failed.json()["detail"]["message"])
        self.assertEqual(len(self.store.users), 0)
        self.assertEqual(len(self.store.verification_tokens), 0)

        # User can still register once Resend recovers
        recovered = request_asgi(
            "POST",
            "/api/auth/register",
            json_body={"email": "failuser@example.com", "password": "strong-password-1"},
        )
        self.assertEqual(recovered.status_code, 201)
        self.assertEqual(len(self.store.users), 1)
        self.assertEqual(len(self.store.verification_tokens), 1)

    def test_resend_http_error_logs_sanitized_category_without_secrets_and_rolls_back(self) -> None:
        settings.email_from = "  Whiteboard <onboarding@resend.dev>  "
        secret_body = json.dumps(
            {
                "statusCode": 403,
                "name": "validation_error",
                "message": "You can only send testing emails to your own email address.",
            }
        ).encode("utf-8")
        http_error = urllib.error.HTTPError(
            url="https://api.resend.com/emails",
            code=403,
            msg="Forbidden",
            hdrs=None,
            fp=io.BytesIO(secret_body),
        )

        with patch.object(email_service, "_post_resend_json", side_effect=http_error):
            with self.assertLogs("uvicorn.error", level="WARNING") as captured_logs:
                res = request_asgi(
                    "POST",
                    "/api/auth/register",
                    json_body={"email": "victim@example.com", "password": "strong-password-1"},
                )

        self.assertEqual(res.status_code, 502)
        self.assertEqual(res.json()["detail"]["code"], "EMAIL_DELIVERY_FAILED")
        self.assertEqual(len(self.store.users), 0)
        self.assertEqual(len(self.store.verification_tokens), 0)

        joined_logs = "\n".join(captured_logs.output)
        self.assertIn("category=sender_or_domain_restricted", joined_logs)
        self.assertIn("status=403", joined_logs)
        self.assertIn("provider_error=validation_error", joined_logs)
        self.assertNotIn("re_test_mock_key_unused", joined_logs)
        self.assertNotIn("victim@example.com", joined_logs)

        payload = email_service.build_verification_email_payload(
            "victim@example.com",
            "http://localhost:5173/verify-email?token=abc",
            sender=settings.email_from.strip(),
        )
        self.assertEqual(payload["from"], "Whiteboard <onboarding@resend.dev>")

    def test_expired_and_invalid_tokens_are_rejected(self) -> None:
        request_asgi(
            "POST",
            "/api/auth/register",
            json_body={"email": "expired@example.com", "password": "strong-password-1"},
        )
        raw_token = extract_token_from_url(
            self.sent_emails[0]["payload"]["text"].split("http://localhost:5173/verify-email?", 1)[1].splitlines()[0]
        )

        token_row = next(iter(self.store.verification_tokens.values()))
        token_row.expires_at = datetime.now(timezone.utc) - timedelta(seconds=5)

        expired_res = request_asgi("POST", "/api/auth/verify-email", json_body={"token": raw_token})
        self.assertEqual(expired_res.status_code, 400)
        self.assertEqual(expired_res.json()["detail"]["code"], "VERIFICATION_TOKEN_EXPIRED")

        invalid_res = request_asgi(
            "POST",
            "/api/auth/verify-email",
            json_body={"token": "completely-invalid-token-value-123456"},
        )
        self.assertEqual(invalid_res.status_code, 400)
        self.assertEqual(invalid_res.json()["detail"]["code"], "INVALID_VERIFICATION_TOKEN")

    def test_concurrent_token_consumption_allows_only_one_success(self) -> None:
        request_asgi(
            "POST",
            "/api/auth/register",
            json_body={"email": "race@example.com", "password": "strong-password-1"},
        )
        raw_token = extract_token_from_url(
            self.sent_emails[0]["payload"]["text"].split("http://localhost:5173/verify-email?", 1)[1].splitlines()[0]
        )

        barrier = threading.Barrier(2)

        def _attempt() -> int:
            barrier.wait()
            return request_asgi(
                "POST",
                "/api/auth/verify-email",
                json_body={"token": raw_token},
            ).status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            statuses = list(pool.map(lambda _: _attempt(), range(2)))

        self.assertEqual(sorted(statuses), [200, 400])

    def test_multiple_outstanding_tokens_cap_and_atomic_invalidation(self) -> None:
        settings.max_active_verification_tokens_per_user = 2
        settings.resend_rate_limit_requests = 10
        settings.email_delivery_rate_limit_requests = 10

        request_asgi(
            "POST",
            "/api/auth/register",
            json_body={"email": "multi@example.com", "password": "strong-password-1"},
        )
        request_asgi("POST", "/api/auth/resend-verification", json_body={"email": "multi@example.com"})
        request_asgi("POST", "/api/auth/resend-verification", json_body={"email": "multi@example.com"})

        self.assertEqual(len(self.sent_emails), 3)
        tokens = [
            extract_token_from_url(
                entry["payload"]["text"].split("http://localhost:5173/verify-email?", 1)[1].splitlines()[0]
            )
            for entry in self.sent_emails
        ]
        token_1, token_2, token_3 = tokens

        # Max active cap = 2 => token_1 should already be invalidated, token_2 & token_3 active
        active_count = sum(1 for row in self.store.verification_tokens.values() if row.used_at is None)
        self.assertEqual(active_count, 2)

        t1_res = request_asgi("POST", "/api/auth/verify-email", json_body={"token": token_1})
        self.assertEqual(t1_res.status_code, 400)
        self.assertEqual(t1_res.json()["detail"]["code"], "VERIFICATION_TOKEN_USED")

        # Verify using token_3 -> invalidates token_2 atomically as well
        t3_res = request_asgi("POST", "/api/auth/verify-email", json_body={"token": token_3})
        self.assertEqual(t3_res.status_code, 200)

        t2_res = request_asgi("POST", "/api/auth/verify-email", json_body={"token": token_2})
        self.assertEqual(t2_res.status_code, 400)
        self.assertEqual(t2_res.json()["detail"]["code"], "VERIFICATION_TOKEN_USED")
        self.assertEqual(
            sum(1 for row in self.store.verification_tokens.values() if row.used_at is None),
            0,
        )

    def test_resend_rate_limiting_normalized_email_and_generic_unknown_response(self) -> None:
        settings.resend_rate_limit_requests = 2
        settings.email_delivery_rate_limit_requests = 2

        # Unknown account returns generic 200 and sends zero emails
        unknown = request_asgi(
            "POST",
            "/api/auth/resend-verification",
            json_body={"email": "nobody@example.com"},
        )
        self.assertEqual(unknown.status_code, 200)
        self.assertEqual(len(self.sent_emails), 0)

        # Register consumes 1 email delivery attempt; subsequent normalized resends share limits
        request_asgi(
            "POST",
            "/api/auth/register",
            json_body={"email": "ratelimit@example.com", "password": "strong-password-1"},
        )
        resend_1 = request_asgi(
            "POST",
            "/api/auth/resend-verification",
            json_body={"email": "  RATELIMIT@Example.com "},
        )
        self.assertEqual(resend_1.status_code, 200)

        # 3rd email delivery triggers 429 RATE_LIMITED
        resend_2 = request_asgi(
            "POST",
            "/api/auth/resend-verification",
            json_body={"email": "ratelimit@example.com"},
        )
        self.assertEqual(resend_2.status_code, 429)
        self.assertEqual(resend_2.json()["detail"]["code"], "RATE_LIMITED")

    def test_ai_generate_requires_verified_auth_and_rate_limits(self) -> None:
        unauth = request_asgi("POST", "/api/ai/generate", json_body={"prompt": "Draw system map"})
        self.assertEqual(unauth.status_code, 401)

        request_asgi(
            "POST",
            "/api/auth/register",
            json_body={"email": "eve@example.com", "password": "secret-passphrase"},
        )
        raw_token = extract_token_from_url(
            self.sent_emails[0]["payload"]["text"].split("http://localhost:5173/verify-email?", 1)[1].splitlines()[0]
        )
        request_asgi("POST", "/api/auth/verify-email", json_body={"token": raw_token})
        login = request_asgi(
            "POST",
            "/api/auth/login",
            json_body={"email": "eve@example.com", "password": "secret-passphrase"},
        )
        session_cookie = extract_session_cookie(login)
        assert session_cookie is not None

        settings.gemini_api_key = "test-only-server-key"
        settings.ai_rate_limit_requests = 1
        rate_limiter.reset()

        canned_plan = GeminiDiagramPlan(
            explanation="Generated 1 system node.",
            diagram_kind="architecture",
            nodes=[PlannedNode(id="sys-1", type="rectangle", label="API", tone="blue")],
        )
        with patch.object(ai_routes, "generate_diagram_plan", return_value=canned_plan):
            ok_1 = request_asgi(
                "POST",
                "/api/ai/generate",
                json_body={"prompt": "Draw system map"},
                cookies={settings.session_cookie_name: session_cookie},
            )
            self.assertEqual(ok_1.status_code, 200)
            self.assertTrue(ok_1.json()["preview_required"])

            throttled = request_asgi(
                "POST",
                "/api/ai/generate",
                json_body={"prompt": "One too many"},
                cookies={settings.session_cookie_name: session_cookie},
            )
            self.assertEqual(throttled.status_code, 429)
            self.assertEqual(throttled.json()["detail"]["code"], "RATE_LIMITED")

    def _register_verify_login(self, email: str, password: str = "strong-password-1") -> str:
        before_count = len(self.sent_emails)
        reg = request_asgi("POST", "/api/auth/register", json_body={"email": email, "password": password})
        self.assertEqual(reg.status_code, 201)
        self.assertEqual(len(self.sent_emails), before_count + 1)
        raw_token = extract_token_from_url(
            self.sent_emails[-1]["payload"]["text"].split("http://localhost:5173/verify-email?", 1)[1].splitlines()[0]
        )
        verify = request_asgi("POST", "/api/auth/verify-email", json_body={"token": raw_token})
        self.assertEqual(verify.status_code, 200)
        login = request_asgi("POST", "/api/auth/login", json_body={"email": email, "password": password})
        self.assertEqual(login.status_code, 200)
        cookie = extract_session_cookie(login)
        assert cookie is not None
        return cookie

    def test_board_ownership_and_idor_prevention_across_users(self) -> None:
        self.assertEqual(request_asgi("GET", "/api/boards").status_code, 401)

        cookie_a = self._register_verify_login("usera@example.com")
        cookie_b = self._register_verify_login("userb@example.com")

        created = request_asgi(
            "POST",
            "/api/boards",
            json_body={"id": "board-a-1", "title": "User A Map", "objects": []},
            cookies={settings.session_cookie_name: cookie_a},
        )
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.json()["board"]["title"], "User A Map")

        # User B cannot list, read, update, overwrite, or delete User A's board
        list_b = request_asgi("GET", "/api/boards", cookies={settings.session_cookie_name: cookie_b})
        self.assertEqual(list_b.status_code, 200)
        self.assertEqual(list_b.json()["boards"], [])

        get_b = request_asgi("GET", "/api/boards/board-a-1", cookies={settings.session_cookie_name: cookie_b})
        self.assertEqual(get_b.status_code, 403)

        put_b = request_asgi(
            "PUT",
            "/api/boards/board-a-1",
            json_body={"title": "Hijacked"},
            cookies={settings.session_cookie_name: cookie_b},
        )
        self.assertEqual(put_b.status_code, 403)

        post_b = request_asgi(
            "POST",
            "/api/boards",
            json_body={"id": "board-a-1", "title": "Overwritten", "objects": []},
            cookies={settings.session_cookie_name: cookie_b},
        )
        self.assertEqual(post_b.status_code, 403)

        del_b = request_asgi("DELETE", "/api/boards/board-a-1", cookies={settings.session_cookie_name: cookie_b})
        self.assertEqual(del_b.status_code, 403)

        # User A still sees their intact board
        list_a = request_asgi("GET", "/api/boards", cookies={settings.session_cookie_name: cookie_a})
        self.assertEqual(len(list_a.json()["boards"]), 1)
        self.assertEqual(list_a.json()["boards"][0]["title"], "User A Map")

        # After User A logs out, session is revoked and boards return 401
        self.assertEqual(
            request_asgi("POST", "/api/auth/logout", cookies={settings.session_cookie_name: cookie_a}).status_code,
            204,
        )
        self.assertEqual(
            request_asgi("GET", "/api/boards", cookies={settings.session_cookie_name: cookie_a}).status_code,
            401,
        )

    def test_guest_ai_quota_is_separately_configurable(self) -> None:
        settings.gemini_api_key = "test-only-server-key"
        settings.ai_guest_enabled = True
        settings.ai_guest_quota_requests = 2
        rate_limiter.reset()

        canned_plan = GeminiDiagramPlan(
            explanation="Generated guest node.",
            diagram_kind="flowchart",
            nodes=[PlannedNode(id="g-1", type="rectangle", label="Start")],
        )
        with patch.object(ai_routes, "generate_diagram_plan", return_value=canned_plan):
            g1 = request_asgi("POST", "/api/ai/generate", json_body={"prompt": "First guest diagram"})
            self.assertEqual(g1.status_code, 200)
            g2 = request_asgi("POST", "/api/ai/generate", json_body={"prompt": "Second guest diagram"})
            self.assertEqual(g2.status_code, 200)
            g3 = request_asgi("POST", "/api/ai/generate", json_body={"prompt": "Third guest blocked"})
            self.assertEqual(g3.status_code, 429)
            self.assertEqual(g3.json()["detail"]["code"], "RATE_LIMITED")

    def test_get_database_identity_omits_password(self) -> None:
        identity = get_database_identity("postgresql://wb_user:super-secret-pw@db.internal:5433/whiteboard_prod")
        self.assertEqual(
            identity,
            {
                "driver": "postgresql+psycopg",
                "host": "db.internal",
                "port": 5433,
                "database": "whiteboard_prod",
                "user": "wb_user",
            },
        )
        self.assertNotIn("super-secret-pw", json.dumps(identity))

    def test_resend_verification_for_verified_and_deleted_users_never_sends_email_and_logs_safely(self) -> None:
        target_email = "deleted-user@example.com"
        verified_email = "verified-user@example.com"
        password = "strong-password-1"

        # 1. Existing unverified user -> email sent on register & resend
        reg = request_asgi("POST", "/api/auth/register", json_body={"email": target_email, "password": password})
        self.assertEqual(reg.status_code, 201)
        self.assertEqual(len(self.sent_emails), 1)

        with self.assertLogs(auth_routes.logger, level="INFO") as resend_logs:
            resend_ok = request_asgi("POST", "/api/auth/resend-verification", json_body={"email": target_email})
        self.assertEqual(resend_ok.status_code, 200)
        self.assertEqual(resend_ok.json()["message"], auth_routes.GENERIC_RESEND_MESSAGE)
        self.assertEqual(len(self.sent_emails), 2)
        joined_ok_logs = "\n".join(resend_logs.output)
        self.assertIn("user_exists=True", joined_ok_logs)
        self.assertIn("email_verified=False", joined_ok_logs)
        self.assertIn("token_created=True", joined_ok_logs)
        self.assertIn("resend_called=True", joined_ok_logs)
        self.assertIn("resend_status=200", joined_ok_logs)
        self.assertNotIn(target_email, joined_ok_logs)
        self.assertNotIn(settings.resend_api_key or "", joined_ok_logs)

        # 2. Simulate deleting that user directly in PostgreSQL (and cascading tokens)
        deleted_ids = [uid for uid, u in self.store.users.items() if u.email == target_email]
        self.assertEqual(len(deleted_ids), 1)
        deleted_id = deleted_ids[0]
        del self.store.users[deleted_id]
        for tok_id in [tid for tid, t in self.store.verification_tokens.items() if t.user_id == deleted_id]:
            del self.store.verification_tokens[tok_id]

        # Login after deletion must report generic invalid credentials, not EMAIL_NOT_VERIFIED
        post_delete_login = request_asgi(
            "POST",
            "/api/auth/login",
            json_body={"email": target_email, "password": password},
        )
        self.assertEqual(post_delete_login.status_code, 401)
        self.assertEqual(post_delete_login.json()["detail"]["code"], "INVALID_CREDENTIALS")

        # Resend after deletion must return generic message and send zero emails
        sent_before = len(self.sent_emails)
        tokens_before = len(self.store.verification_tokens)
        with self.assertLogs(auth_routes.logger, level="INFO") as deleted_logs:
            resend_deleted = request_asgi(
                "POST",
                "/api/auth/resend-verification",
                json_body={"email": "  DELETED-USER@Example.com "},
            )
        self.assertEqual(resend_deleted.status_code, 200)
        self.assertEqual(resend_deleted.json()["message"], auth_routes.GENERIC_RESEND_MESSAGE)
        self.assertEqual(len(self.sent_emails), sent_before)
        self.assertEqual(len(self.store.verification_tokens), tokens_before)
        joined_deleted_logs = "\n".join(deleted_logs.output)
        self.assertIn("user_exists=False", joined_deleted_logs)
        self.assertIn("token_created=False", joined_deleted_logs)
        self.assertIn("resend_called=False", joined_deleted_logs)
        self.assertIn("resend_status=skipped", joined_deleted_logs)
        self.assertNotIn(target_email, joined_deleted_logs)

        # 3. Existing verified user -> no email sent
        request_asgi("POST", "/api/auth/register", json_body={"email": verified_email, "password": password})
        verify_token = extract_token_from_url(
            self.sent_emails[-1]["payload"]["text"].split("http://localhost:5173/verify-email?", 1)[1].splitlines()[0]
        )
        self.assertEqual(
            request_asgi("POST", "/api/auth/verify-email", json_body={"token": verify_token}).status_code,
            200,
        )
        sent_before_verified = len(self.sent_emails)
        with self.assertLogs(auth_routes.logger, level="INFO") as verified_logs:
            resend_verified = request_asgi(
                "POST",
                "/api/auth/resend-verification",
                json_body={"email": verified_email},
            )
        self.assertEqual(resend_verified.status_code, 200)
        self.assertEqual(len(self.sent_emails), sent_before_verified)
        self.assertIn("email_verified=True", "\n".join(verified_logs.output))
        self.assertIn("resend_called=False", "\n".join(verified_logs.output))

    def test_resend_verification_aborts_if_user_deleted_mid_request(self) -> None:
        email = "midrace@example.com"
        request_asgi("POST", "/api/auth/register", json_body={"email": email, "password": "strong-password-1"})
        sent_before = len(self.sent_emails)
        tokens_before = len(self.store.verification_tokens)

        original_issue = auth_routes._issue_verification_token

        def _delete_user_during_issue(db: Any, user_id: str, now: datetime) -> str:
            token = original_issue(db, user_id, now)
            # Simulate concurrent external deletion committing before confirmation / send
            self.store.users.pop(user_id, None)
            return token

        with patch.object(auth_routes, "_issue_verification_token", side_effect=_delete_user_during_issue):
            with self.assertLogs(auth_routes.logger, level="INFO") as race_logs:
                res = request_asgi("POST", "/api/auth/resend-verification", json_body={"email": email})

        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["message"], auth_routes.GENERIC_RESEND_MESSAGE)
        self.assertEqual(len(self.sent_emails), sent_before)
        self.assertEqual(len(self.store.verification_tokens), tokens_before)
        joined = "\n".join(race_logs.output)
        self.assertIn("resend_called=False", joined)
        self.assertNotIn(email, joined)

        # Also simulate PostgreSQL FK IntegrityError on flush when user row vanishes before flush
        request_asgi("POST", "/api/auth/register", json_body={"email": "fk-race@example.com", "password": "strong-password-1"})
        sent_before_fk = len(self.sent_emails)

        @contextmanager
        def _fk_failing_session() -> Iterator[Any]:
            session = _InMemoryAuthSession(self.store)
            real_flush = session.flush

            def _raising_flush() -> None:
                if session._added_tokens:
                    raise IntegrityError("INSERT INTO email_verification_tokens", {}, Exception("fk violation"))
                real_flush()

            session.flush = _raising_flush  # type: ignore[method-assign]
            try:
                yield session
                session.commit()
            except Exception:
                session.rollback()
                raise
            finally:
                session.close()

        saved_session = auth_routes.db_session
        auth_routes.db_session = _fk_failing_session
        try:
            res_fk = request_asgi("POST", "/api/auth/resend-verification", json_body={"email": "fk-race@example.com"})
        finally:
            auth_routes.db_session = saved_session

        self.assertEqual(res_fk.status_code, 200)
        self.assertEqual(res_fk.json()["message"], auth_routes.GENERIC_RESEND_MESSAGE)
        self.assertEqual(len(self.sent_emails), sent_before_fk)

    def test_registration_password_policy_and_existing_user_login_compatibility(self) -> None:
        from app.core.security import hash_password

        # Below minimum length (< 12) rejected cleanly without creating user or sending email
        short_res = request_asgi(
            "POST",
            "/api/auth/register",
            json_body={"email": "short@example.com", "password": "short12345"},
        )
        self.assertEqual(short_res.status_code, 422)
        self.assertIn("at least 12 characters", json.dumps(short_res.json()))
        self.assertEqual(len(self.sent_emails), 0)

        # Exceeding maximum length (> 128) rejected cleanly
        long_res = request_asgi(
            "POST",
            "/api/auth/register",
            json_body={"email": "long@example.com", "password": "A1!" + ("x" * 128)},
        )
        self.assertEqual(long_res.status_code, 422)
        self.assertIn("128 characters or fewer", json.dumps(long_res.json()))
        self.assertEqual(len(self.sent_emails), 0)

        # Common & repetitive passwords rejected cleanly
        for bad_pw in ("password1234", "PASSWORD1234", "123456789012", "aaaaaaaaaaaa"):
            common_res = request_asgi(
                "POST",
                "/api/auth/register",
                json_body={"email": "common@example.com", "password": bad_pw},
            )
            self.assertEqual(common_res.status_code, 422)
        self.assertEqual(len(self.sent_emails), 0)

        # Long non-common passphrase accepted without forcing arbitrary symbol rules,
        # and leading/trailing spaces are NOT silently trimmed
        padded_pw = "  aurora river cedar meadow  "
        ok_res = request_asgi(
            "POST",
            "/api/auth/register",
            json_body={"email": "passphrase@example.com", "password": padded_pw},
        )
        self.assertEqual(ok_res.status_code, 201)
        raw_token = extract_token_from_url(
            self.sent_emails[-1]["payload"]["text"].split("http://localhost:5173/verify-email?", 1)[1].splitlines()[0]
        )
        self.assertEqual(
            request_asgi("POST", "/api/auth/verify-email", json_body={"token": raw_token}).status_code,
            200,
        )
        # Stripped version must fail login, proving passwords are never silently trimmed
        trimmed_login = request_asgi(
            "POST",
            "/api/auth/login",
            json_body={"email": "passphrase@example.com", "password": padded_pw.strip()},
        )
        self.assertEqual(trimmed_login.status_code, 401)
        exact_login = request_asgi(
            "POST",
            "/api/auth/login",
            json_body={"email": "passphrase@example.com", "password": padded_pw},
        )
        self.assertEqual(exact_login.status_code, 200)

        # Existing verified account with a pre-policy 8-character password can still log in
        legacy_user = User(
            id="legacy-user-1",
            email="legacy@example.com",
            password_hash=hash_password("oldpass8"),
            email_verified=True,
            email_verified_at=datetime.now(timezone.utc),
            created_at=datetime.now(timezone.utc),
        )
        self.store.users[legacy_user.id] = legacy_user

        legacy_login = request_asgi(
            "POST",
            "/api/auth/login",
            json_body={"email": "legacy@example.com", "password": "oldpass8"},
        )
        self.assertEqual(legacy_login.status_code, 200)
        self.assertIsNotNone(extract_session_cookie(legacy_login))


if __name__ == "__main__":
    unittest.main()
