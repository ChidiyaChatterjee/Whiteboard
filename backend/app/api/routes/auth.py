from __future__ import annotations

from datetime import datetime, timedelta, timezone
import hashlib
import logging
import uuid
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.rate_limit import client_identifier, rate_limiter
from app.core.security import (
    generate_session_token,
    generate_verification_token,
    hash_password,
    hash_session_token,
    hash_verification_token,
    normalize_email,
    verify_password,
)
from app.db.database import db_session, get_database_identity
from app.db.models import EmailVerificationToken, SessionRecord, User
from app.schemas.auth import (
    AuthResponse,
    LoginRequest,
    RegisterRequest,
    RegisterResponse,
    ResendVerificationRequest,
    ResendVerificationResponse,
    UserPublic,
    VerifyEmailRequest,
    VerifyEmailResponse,
)
from app.services.email import EmailDeliveryError, send_verification_email

router = APIRouter(prefix="/auth", tags=["auth"])
logger = logging.getLogger("uvicorn.error")

# Dummy scrypt digest verified when an account is missing to keep failure timing uniform.
DUMMY_SCRYPT_HASH = hash_password("dummy-timing-guard-password")
GENERIC_RESEND_MESSAGE = (
    "If an eligible account exists for that email address, you may receive a verification link shortly."
)


def _email_fingerprint(normalized_email: str) -> str:
    return hashlib.sha256(normalized_email.encode("utf-8")).hexdigest()[:12]


def _safe_db_label() -> str:
    try:
        identity = get_database_identity()
        return f"{identity['host']}:{identity['port']}/{identity['database']}"
    except ValueError:
        return "unconfigured_or_test"


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _to_public_user(user: User) -> UserPublic:
    return UserPublic(
        id=user.id,
        email=user.email,
        email_verified=bool(user.email_verified),
        created_at=_ensure_utc(user.created_at).isoformat(),
    )


def _issue_session(db: Session, response: Response, user_id: str) -> None:
    raw_token = generate_session_token()
    token_hash = hash_session_token(raw_token)
    now = _utc_now()
    expires_at = now + timedelta(seconds=settings.session_ttl_seconds)

    db.execute(
        delete(SessionRecord).where(
            SessionRecord.user_id == user_id,
            SessionRecord.expires_at <= now,
        )
    )
    db.add(
        SessionRecord(
            id=str(uuid.uuid4()),
            user_id=user_id,
            token_hash=token_hash,
            expires_at=expires_at,
            created_at=now,
        )
    )

    response.set_cookie(
        key=settings.session_cookie_name,
        value=raw_token,
        max_age=settings.session_ttl_seconds,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        path="/",
    )


def _clear_session_cookie(response: Response) -> None:
    response.delete_cookie(
        key=settings.session_cookie_name,
        path="/",
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
    )


def _issue_verification_token(db: Session, user_id: str, now: datetime) -> str:
    # Prune expired unused tokens first, then enforce a strict cap on open tokens per user.
    db.execute(
        delete(EmailVerificationToken).where(
            EmailVerificationToken.user_id == user_id,
            EmailVerificationToken.used_at.is_(None),
            EmailVerificationToken.expires_at <= now,
        )
    )

    active_tokens = list(
        db.execute(
            select(EmailVerificationToken)
            .where(
                EmailVerificationToken.user_id == user_id,
                EmailVerificationToken.used_at.is_(None),
                EmailVerificationToken.expires_at > now,
            )
            .order_by(EmailVerificationToken.created_at.asc())
        ).scalars()
    )

    max_active = max(1, settings.max_active_verification_tokens_per_user)
    if len(active_tokens) >= max_active:
        excess_ids = [token.id for token in active_tokens[: len(active_tokens) - max_active + 1]]
        db.execute(
            update(EmailVerificationToken)
            .where(EmailVerificationToken.id.in_(excess_ids))
            .values(used_at=now)
        )

    raw_token = generate_verification_token()
    db.add(
        EmailVerificationToken(
            id=str(uuid.uuid4()),
            user_id=user_id,
            token_hash=hash_verification_token(raw_token),
            expires_at=now + timedelta(seconds=settings.verification_token_ttl_seconds),
            used_at=None,
            created_at=now,
        )
    )
    return raw_token


def _check_email_delivery_limits(request: Request, email: str) -> None:
    ip = client_identifier(request)
    rate_limiter.check(
        scope="email_delivery_ip",
        key=ip,
        limit=settings.email_delivery_rate_limit_requests,
        window_seconds=settings.email_delivery_rate_limit_window_seconds,
    )
    rate_limiter.check(
        scope="email_delivery_email",
        key=normalize_email(email),
        limit=settings.email_delivery_rate_limit_requests,
        window_seconds=settings.email_delivery_rate_limit_window_seconds,
    )


def get_current_user(request: Request) -> UserPublic:
    raw_token = request.cookies.get(settings.session_cookie_name)
    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "UNAUTHORIZED", "message": "Authentication required."},
        )

    token_hash = hash_session_token(raw_token)
    now = _utc_now()
    expired = False
    unverified = False
    public_user: UserPublic | None = None

    with db_session() as db:
        row = db.execute(
            select(SessionRecord, User)
            .join(User, User.id == SessionRecord.user_id)
            .where(SessionRecord.token_hash == token_hash)
        ).first()

        if row is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={"code": "UNAUTHORIZED", "message": "Session is invalid or expired."},
            )

        session_record, user = row
        if _ensure_utc(session_record.expires_at) <= now:
            db.execute(delete(SessionRecord).where(SessionRecord.id == session_record.id))
            expired = True
        elif not user.email_verified:
            db.execute(delete(SessionRecord).where(SessionRecord.id == session_record.id))
            unverified = True
        else:
            public_user = _to_public_user(user)

    if expired:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "SESSION_EXPIRED", "message": "Session expired. Please sign in again."},
        )
    if unverified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "EMAIL_NOT_VERIFIED",
                "message": "Please verify your email address before signing in.",
            },
        )

    assert public_user is not None
    return public_user


def get_optional_current_user(request: Request) -> UserPublic | None:
    if not request.cookies.get(settings.session_cookie_name):
        return None
    return get_current_user(request)


@router.post("/register", response_model=RegisterResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, request: Request) -> RegisterResponse:
    ip = client_identifier(request)
    normalized_email = normalize_email(payload.email)
    rate_limiter.check(
        scope="auth_register",
        key=ip,
        limit=settings.auth_rate_limit_requests,
        window_seconds=settings.auth_rate_limit_window_seconds,
    )

    user_id = str(uuid.uuid4())
    now = _utc_now()
    password_hash = hash_password(payload.password)

    with db_session() as db:
        user = User(
            id=user_id,
            email=normalized_email,
            password_hash=password_hash,
            email_verified=False,
            email_verified_at=None,
            created_at=now,
        )
        db.add(user)
        try:
            db.flush()
        except IntegrityError as exc:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"code": "EMAIL_IN_USE", "message": "An account with this email already exists."},
            ) from exc

        _check_email_delivery_limits(request, normalized_email)
        raw_token = _issue_verification_token(db, user_id, now)
        db.flush()

        try:
            send_verification_email(to_email=normalized_email, raw_token=raw_token)
        except EmailDeliveryError as exc:
            # Propagates out of db_session() so user and token roll back cleanly together.
            raise HTTPException(
                status_code=exc.status_code,
                detail={"code": exc.code, "message": exc.message},
            ) from exc

        return RegisterResponse(
            user=_to_public_user(user),
            verification_required=True,
            message="Account created. Check your email to verify your address before signing in.",
        )


@router.post("/verify-email", response_model=VerifyEmailResponse)
def verify_email(payload: VerifyEmailRequest, request: Request) -> VerifyEmailResponse:
    rate_limiter.check(
        scope="auth_verify",
        key=client_identifier(request),
        limit=settings.auth_rate_limit_requests,
        window_seconds=settings.auth_rate_limit_window_seconds,
    )

    token_hash = hash_verification_token(payload.token)
    now = _utc_now()

    with db_session() as db:
        claimed = db.execute(
            update(EmailVerificationToken)
            .where(
                EmailVerificationToken.token_hash == token_hash,
                EmailVerificationToken.used_at.is_(None),
                EmailVerificationToken.expires_at > now,
            )
            .values(used_at=now)
            .returning(EmailVerificationToken.id, EmailVerificationToken.user_id)
        ).first()

        if claimed is None:
            existing = db.execute(
                select(EmailVerificationToken).where(EmailVerificationToken.token_hash == token_hash)
            ).scalar_one_or_none()
            if existing is None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail={"code": "INVALID_VERIFICATION_TOKEN", "message": "Verification link is invalid."},
                )
            if existing.used_at is not None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail={
                        "code": "VERIFICATION_TOKEN_USED",
                        "message": "This verification link has already been used.",
                    },
                )
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "code": "VERIFICATION_TOKEN_EXPIRED",
                    "message": "This verification link has expired. Request a new one.",
                },
            )

        _, user_id = claimed

        db.execute(
            update(EmailVerificationToken)
            .where(
                EmailVerificationToken.user_id == user_id,
                EmailVerificationToken.used_at.is_(None),
            )
            .values(used_at=now)
        )
        db.execute(
            update(User)
            .where(User.id == user_id)
            .values(
                email_verified=True,
                email_verified_at=func.coalesce(User.email_verified_at, now),
            )
        )

    return VerifyEmailResponse(
        email_verified=True,
        message="Your email has been verified. You can now sign in.",
    )


@router.post("/resend-verification", response_model=ResendVerificationResponse)
def resend_verification(
    payload: ResendVerificationRequest,
    request: Request,
) -> ResendVerificationResponse:
    ip = client_identifier(request)
    normalized_email = normalize_email(payload.email)
    email_fp = _email_fingerprint(normalized_email)
    db_label = _safe_db_label()

    logger.info("Auth resend request received: email_fp=%s db=%s", email_fp, db_label)

    rate_limiter.check(
        scope="auth_resend_ip",
        key=ip,
        limit=settings.resend_rate_limit_requests,
        window_seconds=settings.resend_rate_limit_window_seconds,
    )
    rate_limiter.check(
        scope="auth_resend_email",
        key=normalized_email,
        limit=settings.resend_rate_limit_requests,
        window_seconds=settings.resend_rate_limit_window_seconds,
    )

    now = _utc_now()
    with db_session() as db:
        # Lock matching user row for the transaction so a concurrent delete cannot race past lookup.
        user = db.execute(
            select(User).where(User.email == normalized_email).with_for_update()
        ).scalar_one_or_none()
        user_exists = user is not None
        verified_status = bool(user.email_verified) if user is not None else None
        logger.info(
            "Auth resend lookup completed: email_fp=%s db=%s user_exists=%s email_verified=%s",
            email_fp,
            db_label,
            user_exists,
            verified_status,
        )

        if user is None:
            logger.info(
                "Auth resend completed: email_fp=%s user_exists=False email_verified=None token_created=False resend_called=False resend_status=skipped",
                email_fp,
            )
            return ResendVerificationResponse(message=GENERIC_RESEND_MESSAGE)

        if user.email_verified:
            logger.info(
                "Auth resend completed: email_fp=%s user_exists=True email_verified=True token_created=False resend_called=False resend_status=skipped",
                email_fp,
            )
            return ResendVerificationResponse(message=GENERIC_RESEND_MESSAGE)

        _check_email_delivery_limits(request, normalized_email)
        raw_token = _issue_verification_token(db, user.id, now)
        try:
            db.flush()
        except IntegrityError:
            db.rollback()
            logger.warning(
                "Auth resend aborted: email_fp=%s user_exists=False email_verified=None token_created=False resend_called=False resend_status=aborted_concurrent_delete",
                email_fp,
            )
            return ResendVerificationResponse(message=GENERIC_RESEND_MESSAGE)

        confirmed_user = db.execute(
            select(User)
            .where(User.id == user.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).scalar_one_or_none()
        if confirmed_user is None or confirmed_user.email_verified:
            db.rollback()
            logger.warning(
                "Auth resend aborted: email_fp=%s user_exists=%s email_verified=%s token_created=False resend_called=False resend_status=aborted_stale_user",
                email_fp,
                confirmed_user is not None,
                bool(confirmed_user.email_verified) if confirmed_user is not None else None,
            )
            return ResendVerificationResponse(message=GENERIC_RESEND_MESSAGE)

        logger.info(
            "Auth resend calling provider: email_fp=%s user_exists=True email_verified=False token_created=True resend_called=True",
            email_fp,
        )
        try:
            send_verification_email(to_email=normalized_email, raw_token=raw_token)
        except EmailDeliveryError as exc:
            logger.warning(
                "Auth resend provider error: email_fp=%s user_exists=True email_verified=False token_created=True resend_called=True resend_status=%s error_code=%s",
                email_fp,
                exc.status_code,
                exc.code,
            )
            raise HTTPException(
                status_code=exc.status_code,
                detail={"code": exc.code, "message": exc.message},
            ) from exc

        logger.info(
            "Auth resend completed: email_fp=%s user_exists=True email_verified=False token_created=True resend_called=True resend_status=200",
            email_fp,
        )

    return ResendVerificationResponse(message=GENERIC_RESEND_MESSAGE)


@router.post("/login", response_model=AuthResponse)
def login(payload: LoginRequest, request: Request, response: Response) -> AuthResponse:
    ip = client_identifier(request)
    normalized_email = normalize_email(payload.email)
    rate_limiter.check(
        scope="auth_login",
        key=ip,
        limit=settings.auth_rate_limit_requests,
        window_seconds=settings.auth_rate_limit_window_seconds,
    )
    rate_limiter.check(
        scope="auth_login_email",
        key=normalized_email,
        limit=settings.auth_rate_limit_requests,
        window_seconds=settings.auth_rate_limit_window_seconds,
    )

    with db_session() as db:
        user = db.execute(select(User).where(User.email == normalized_email)).scalar_one_or_none()

        candidate_hash = user.password_hash if user is not None else DUMMY_SCRYPT_HASH
        if not verify_password(payload.password, candidate_hash) or user is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={"code": "INVALID_CREDENTIALS", "message": "Invalid email or password."},
            )

        if not user.email_verified:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "EMAIL_NOT_VERIFIED",
                    "message": "Please verify your email address before signing in. Check your inbox or request a new verification link.",
                },
            )

        _issue_session(db, response, user.id)
        return AuthResponse(user=_to_public_user(user))


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(request: Request, response: Response) -> None:
    raw_token = request.cookies.get(settings.session_cookie_name)
    if raw_token:
        token_hash = hash_session_token(raw_token)
        with db_session() as db:
            db.execute(delete(SessionRecord).where(SessionRecord.token_hash == token_hash))
    _clear_session_cookie(response)


@router.get("/me", response_model=AuthResponse)
def me(current_user: UserPublic = Depends(get_current_user)) -> AuthResponse:
    return AuthResponse(user=current_user)
