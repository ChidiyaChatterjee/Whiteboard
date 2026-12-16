from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timezone
import json
import os
from types import SimpleNamespace
from typing import Any, Iterator
import unittest
from unittest.mock import MagicMock, patch

from google.genai import errors as genai_errors
import httpx2

from app.ai.planner import GeminiDiagramPlan, PlannedContainer, PlannedEdge, PlannedLayout, PlannedNode, PlannedUpdate
from app.ai import provider as ai_provider
from app.ai.validator import AIValidationError, validate_ai_operations
from app.api.routes import auth as auth_routes
from app.core.config import Settings, settings
from app.core.rate_limit import rate_limiter
from app.core.security import hash_password
from app.db.models import User
from app.schemas.ai import AICanvasContext, AICanvasObjectSummary, AIOperation
from tests.test_auth import _InMemoryAuthSession, _InMemoryStore, extract_session_cookie, request_asgi


class GeminiAIDrawingTests(unittest.TestCase):
    def setUp(self) -> None:
        self.original_key = settings.gemini_api_key
        self.original_model = settings.gemini_model
        self.original_timeout = settings.gemini_timeout_seconds
        self.original_max_ops = settings.ai_max_operations
        self.original_guest_enabled = settings.ai_guest_enabled
        self.original_guest_quota = settings.ai_guest_quota_requests
        self.original_auth_db_session = auth_routes.db_session

        settings.gemini_api_key = "fake-gemini-key-never-logged"
        settings.gemini_model = "gemini-3.5-flash-lite"
        settings.gemini_timeout_seconds = 25.0
        settings.ai_max_operations = 60
        settings.ai_guest_enabled = False
        settings.ai_guest_quota_requests = 3
        rate_limiter.reset()

        self.store = _InMemoryStore()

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

        user = User(
            id="ai-user-1",
            email="designer@example.com",
            password_hash=hash_password("Sunrise!2026#Plan"),
            email_verified=True,
            email_verified_at=datetime.now(timezone.utc),
            created_at=datetime.now(timezone.utc),
        )
        self.store.users[user.id] = user
        login = request_asgi(
            "POST",
            "/api/auth/login",
            json_body={"email": "designer@example.com", "password": "Sunrise!2026#Plan"},
        )
        cookie = extract_session_cookie(login)
        assert cookie is not None
        self.session_cookie = cookie

    def tearDown(self) -> None:
        auth_routes.db_session = self.original_auth_db_session
        settings.gemini_api_key = self.original_key
        settings.gemini_model = self.original_model
        settings.gemini_timeout_seconds = self.original_timeout
        settings.ai_max_operations = self.original_max_ops
        settings.ai_guest_enabled = self.original_guest_enabled
        settings.ai_guest_quota_requests = self.original_guest_quota
        rate_limiter.reset()

    def _mock_genai_client(self, response: Any) -> MagicMock:
        mock_client = MagicMock()
        mock_client.models.generate_content.return_value = response
        return mock_client

    def test_settings_standardized_on_gemini_and_independent_of_legacy_ai_api_key(self) -> None:
        self.assertIn("gemini_api_key", Settings.model_fields)
        self.assertIn("gemini_model", Settings.model_fields)
        self.assertIn("gemini_timeout_seconds", Settings.model_fields)
        self.assertIn("ai_max_operations", Settings.model_fields)
        self.assertNotIn("ai_api_key", Settings.model_fields)
        self.assertEqual(Settings.model_fields["gemini_model"].default, "gemini-3.5-flash-lite")

        settings.gemini_api_key = ""
        with patch.dict(os.environ, {"AI_API_KEY": "legacy-ignored-key"}, clear=False):
            res = request_asgi(
                "POST",
                "/api/ai/generate",
                json_body={"prompt": "Draw a flowchart"},
                cookies={settings.session_cookie_name: self.session_cookie},
            )
        self.assertEqual(res.status_code, 503)
        self.assertEqual(res.json()["detail"]["code"], "AI_NOT_CONFIGURED")

    def test_flowchart_generation_compiles_frame_shapes_and_border_arrows(self) -> None:
        plan = GeminiDiagramPlan(
            explanation="Built a 3-node auth flowchart.",
            diagram_kind="flowchart",
            containers=[
                PlannedContainer(
                    id="flow-frame",
                    title="AUTH FLOW",
                    node_ids=["n1", "n2", "n3"],
                )
            ],
            nodes=[
                PlannedNode(id="n1", type="rectangle", label="Login", tier=0, tone="neutral"),
                PlannedNode(id="n2", type="diamond", label="Verified?", tier=1, tone="blue"),
                PlannedNode(id="n3", type="ellipse", label="Dashboard", tier=2, tone="accent"),
            ],
            edges=[
                PlannedEdge(id="e1", from_id="n1", to_id="n2", kind="arrow"),
                PlannedEdge(id="e2", from_id="n2", to_id="n3", kind="arrow", label="YES"),
            ],
        )
        fake_response = SimpleNamespace(
            text=plan.model_dump_json(),
            candidates=[SimpleNamespace(finish_reason="STOP")],
            prompt_feedback=SimpleNamespace(block_reason=None),
        )
        mock_client = self._mock_genai_client(fake_response)

        with patch.object(ai_provider.genai, "Client", return_value=mock_client) as client_cls:
            res = request_asgi(
                "POST",
                "/api/ai/generate",
                json_body={
                    "prompt": "Create a login verification flowchart",
                    "mode": "generate",
                    "diagram_type": "flowchart",
                },
                cookies={settings.session_cookie_name: self.session_cookie},
            )

        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["preview_required"])
        self.assertEqual(body["diagram_kind"], "flowchart")

        # Frame + 3 nodes + 2 arrows + 1 edge text label = 7 operations
        ops = body["operations"]
        self.assertEqual(len(ops), 7)
        self.assertEqual(ops[0]["object_type"], "frame")
        arrows = [op for op in ops if op["object_type"] == "arrow"]
        self.assertEqual(len(arrows), 2)
        for arrow in arrows:
            pts = arrow["properties"]["points"]
            self.assertEqual(len(pts), 4)
            self.assertGreater(pts[2], pts[0])

        # Verify Gemini SDK call options & privacy (no cookies/key leaked)
        _, client_kwargs = client_cls.call_args
        self.assertEqual(client_kwargs["api_key"], "fake-gemini-key-never-logged")
        self.assertEqual(client_kwargs["http_options"].timeout, 25000)
        _, gen_kwargs = mock_client.models.generate_content.call_args
        self.assertEqual(gen_kwargs["model"], "gemini-3.5-flash-lite")
        self.assertEqual(gen_kwargs["config"].response_mime_type, "application/json")
        self.assertIs(gen_kwargs["config"].response_schema, GeminiDiagramPlan)
        self.assertNotIn(self.session_cookie, gen_kwargs["contents"])

    def test_mindmap_architecture_wireframe_and_explain_modes(self) -> None:
        mindmap_plan = GeminiDiagramPlan(
            explanation="Mind map around Product Launch.",
            diagram_kind="mindmap",
            nodes=[
                PlannedNode(id="root", type="ellipse", label="Product Launch", tone="accent"),
                PlannedNode(id="b1", type="sticky", label="Docs", tone="sticky"),
                PlannedNode(id="b2", type="sticky", label="QA", tone="sticky"),
            ],
            edges=[
                PlannedEdge(id="me1", from_id="root", to_id="b1", kind="line"),
                PlannedEdge(id="me2", from_id="root", to_id="b2", kind="line"),
            ],
        )
        fake_response = SimpleNamespace(
            text=mindmap_plan.model_dump_json(),
            candidates=[SimpleNamespace(finish_reason="STOP")],
            prompt_feedback=None,
        )
        with patch.object(ai_provider.genai, "Client", return_value=self._mock_genai_client(fake_response)):
            mm = request_asgi(
                "POST",
                "/api/ai/generate",
                json_body={"prompt": "Mind map for product launch", "diagram_type": "mindmap"},
                cookies={settings.session_cookie_name: self.session_cookie},
            )
        self.assertEqual(mm.status_code, 200)
        self.assertEqual(mm.json()["diagram_kind"], "mindmap")
        self.assertEqual(len(mm.json()["operations"]), 5)

        wireframe_plan = GeminiDiagramPlan(
            explanation="Simple landing wireframe.",
            diagram_kind="wireframe",
            nodes=[
                PlannedNode(id="wf-frame", type="frame", label="DESKTOP VIEW", x=100, y=100, width=720, height=480),
                PlannedNode(id="wf-nav", type="rectangle", label="Top Nav", x=130, y=150, width=660, height=56, tone="blue"),
                PlannedNode(id="wf-hero", type="rectangle", label="Hero CTA", x=130, y=230, width=660, height=180, tone="neutral"),
            ],
        )
        with patch.object(
            ai_provider.genai,
            "Client",
            return_value=self._mock_genai_client(SimpleNamespace(text=wireframe_plan.model_dump_json())),
        ):
            wf = request_asgi(
                "POST",
                "/api/ai/generate",
                json_body={"prompt": "Simple SaaS wireframe", "diagram_type": "wireframe"},
                cookies={settings.session_cookie_name: self.session_cookie},
            )
        self.assertEqual(wf.status_code, 200)
        self.assertEqual(wf.json()["operations"][1]["properties"]["x"], 130.0)

        explain_plan = GeminiDiagramPlan(
            explanation="This diagram shows the API gateway forwarding traffic to PostgreSQL.",
            diagram_kind="explanation",
        )
        with patch.object(
            ai_provider.genai,
            "Client",
            return_value=self._mock_genai_client(SimpleNamespace(text=explain_plan.model_dump_json())),
        ):
            exp = request_asgi(
                "POST",
                "/api/ai/generate",
                json_body={"prompt": "Explain this board", "mode": "explain"},
                cookies={settings.session_cookie_name: self.session_cookie},
            )
        self.assertEqual(exp.status_code, 200)
        self.assertEqual(exp.json()["operations"], [])

    def test_modify_respects_unlocked_objects_and_skips_locked_or_unknown_targets(self) -> None:
        modify_plan = GeminiDiagramPlan(
            explanation="Updated unlocked card, ignored locked card, arranged row.",
            diagram_kind="custom",
            updates=[
                PlannedUpdate(object_id="unlocked-1", text="Renamed Node", fill="#F1F8E5"),
                PlannedUpdate(object_id="locked-1", text="Should Not Apply"),
                PlannedUpdate(object_id="missing-1", text="Ghost"),
            ],
            delete_ids=["locked-1", "unlocked-2"],
            layouts=[PlannedLayout(arrangement="row", object_ids=["unlocked-1", "unlocked-2", "locked-1"])],
        )
        fake_response = SimpleNamespace(text=modify_plan.model_dump_json())

        ctx = {
            "object_count": 3,
            "objects": [
                {"id": "unlocked-1", "type": "rectangle", "x": 100, "y": 100, "width": 160, "height": 80, "locked": False},
                {"id": "unlocked-2", "type": "rectangle", "x": 400, "y": 240, "width": 160, "height": 80, "locked": False},
                {"id": "locked-1", "type": "rectangle", "x": 700, "y": 100, "width": 160, "height": 80, "locked": True},
            ],
        }
        with patch.object(ai_provider.genai, "Client", return_value=self._mock_genai_client(fake_response)):
            res = request_asgi(
                "POST",
                "/api/ai/generate",
                json_body={"prompt": "Rename and align selected items", "mode": "modify", "canvas_context": ctx},
                cookies={settings.session_cookie_name: self.session_cookie},
            )

        self.assertEqual(res.status_code, 200)
        ops = res.json()["operations"]
        targeted_ids = {op.get("object_id") for op in ops if op.get("object_id")}
        self.assertIn("unlocked-1", targeted_ids)
        self.assertIn("unlocked-2", targeted_ids)
        self.assertNotIn("locked-1", targeted_ids)
        self.assertNotIn("missing-1", targeted_ids)
        layout_ops = [op for op in ops if op["kind"] == "layout"]
        self.assertEqual(layout_ops[0]["properties"]["object_ids"], ["unlocked-1", "unlocked-2"])

    def test_validator_rejects_unsupported_types_unsafe_markup_bad_coords_and_oversized_plans(self) -> None:
        ctx = AICanvasContext(
            object_count=1,
            objects=[
                AICanvasObjectSummary(
                    id="locked-box",
                    type="rectangle",
                    x=10,
                    y=10,
                    width=100,
                    height=60,
                    locked=True,
                )
            ],
        )

        # Unsupported object_type cannot even pass Pydantic AIOperation schema
        with self.assertRaises(Exception):
            AIOperation(kind="create", object_id="img-1", object_type="image", properties={"x": 0, "y": 0, "width": 10, "height": 10})  # type: ignore[arg-type]

        # Out-of-bounds coordinates
        with self.assertRaises(AIValidationError):
            validate_ai_operations(
                [AIOperation(kind="create", object_id="bad-1", object_type="rectangle", properties={"x": 999999, "y": 0, "width": 100, "height": 60})],
                canvas_context=ctx,
                max_operations=10,
            )

        # Script injection attempt rejected
        with self.assertRaises(AIValidationError):
            validate_ai_operations(
                [AIOperation(kind="create", object_id="xss-1", object_type="text", properties={"x": 0, "y": 0, "width": 100, "height": 30, "text": "<script>alert(1)</script>"})],
                canvas_context=ctx,
                max_operations=10,
            )

        # Locked update rejected directly at validator layer
        with self.assertRaises(AIValidationError):
            validate_ai_operations(
                [AIOperation(kind="update", object_id="locked-box", properties={"text": "Hack"})],
                canvas_context=ctx,
                max_operations=10,
            )

        # Exceeding max_operations rejected
        many = [
            AIOperation(
                kind="create",
                object_id=f"n-{i}",
                object_type="rectangle",
                properties={"x": float(i * 10), "y": 0.0, "width": 50.0, "height": 40.0},
            )
            for i in range(5)
        ]
        with self.assertRaises(AIValidationError):
            validate_ai_operations(many, canvas_context=ctx, max_operations=4)

    def test_provider_handles_safety_blocks_malformed_json_rate_limits_timeouts_and_redacts_secrets(self) -> None:
        # 1. Safety block
        blocked_resp = SimpleNamespace(
            text="",
            candidates=[SimpleNamespace(finish_reason="SAFETY")],
            prompt_feedback=SimpleNamespace(block_reason=None),
        )
        with patch.object(ai_provider.genai, "Client", return_value=self._mock_genai_client(blocked_resp)):
            res_safety = request_asgi(
                "POST",
                "/api/ai/generate",
                json_body={"prompt": "Unsafe prompt"},
                cookies={settings.session_cookie_name: self.session_cookie},
            )
        self.assertEqual(res_safety.status_code, 422)
        self.assertEqual(res_safety.json()["detail"]["code"], "AI_GENERATION_BLOCKED")

        # 2. Malformed JSON
        malformed_resp = SimpleNamespace(text="{not valid json", candidates=[], prompt_feedback=None)
        with patch.object(ai_provider.genai, "Client", return_value=self._mock_genai_client(malformed_resp)):
            res_bad = request_asgi(
                "POST",
                "/api/ai/generate",
                json_body={"prompt": "Diagram"},
                cookies={settings.session_cookie_name: self.session_cookie},
            )
        self.assertEqual(res_bad.status_code, 502)
        self.assertEqual(res_bad.json()["detail"]["code"], "AI_INVALID_RESPONSE")

        # 3. Provider 429 & APIError never leak GEMINI_API_KEY in response or logs
        api_429 = genai_errors.APIError(
            429,
            {"error": {"message": f"Quota exceeded for key {settings.gemini_api_key}"}},
        )
        err_client = MagicMock()
        err_client.models.generate_content.side_effect = api_429
        with patch.object(ai_provider.genai, "Client", return_value=err_client):
            with self.assertLogs(ai_provider.logger, level="WARNING") as api_logs:
                res_429 = request_asgi(
                    "POST",
                    "/api/ai/generate",
                    json_body={"prompt": "Diagram"},
                    cookies={settings.session_cookie_name: self.session_cookie},
                )
        self.assertEqual(res_429.status_code, 429)
        self.assertEqual(res_429.json()["detail"]["code"], "PROVIDER_RATE_LIMITED")
        self.assertNotIn("fake-gemini-key-never-logged", json.dumps(res_429.json()))
        self.assertNotIn("fake-gemini-key-never-logged", "\n".join(api_logs.output))

        # 4. Timeout returns 504 AI_PROVIDER_TIMEOUT
        timeout_client = MagicMock()
        timeout_client.models.generate_content.side_effect = httpx2.ReadTimeout("timed out")
        with patch.object(ai_provider.genai, "Client", return_value=timeout_client):
            res_timeout = request_asgi(
                "POST",
                "/api/ai/generate",
                json_body={"prompt": "Huge diagram"},
                cookies={settings.session_cookie_name: self.session_cookie},
            )
        self.assertEqual(res_timeout.status_code, 504)
        self.assertEqual(res_timeout.json()["detail"]["code"], "AI_PROVIDER_TIMEOUT")

        # 5. Model 404 returns AI_MODEL_UNAVAILABLE and logs available model IDs
        rate_limiter.reset()
        not_found_client = MagicMock()
        not_found_client.models.generate_content.side_effect = genai_errors.APIError(
            404,
            {"error": {"status": "NOT_FOUND", "message": "Model not found"}},
        )
        not_found_client.models.list.return_value = [
            SimpleNamespace(name="models/gemini-2.5-flash-lite", supported_actions=["generateContent"]),
        ]
        with patch.object(ai_provider.genai, "Client", return_value=not_found_client):
            with self.assertLogs(ai_provider.logger, level="WARNING") as model_logs:
                res_404 = request_asgi(
                    "POST",
                    "/api/ai/generate",
                    json_body={"prompt": "Diagram"},
                    cookies={settings.session_cookie_name: self.session_cookie},
                )
        self.assertEqual(res_404.status_code, 502)
        self.assertEqual(res_404.json()["detail"]["code"], "AI_MODEL_UNAVAILABLE")
        self.assertIn("gemini-2.5-flash-lite", "\n".join(model_logs.output))

        # 6. Invalid API key (400 API key not valid) returns AI_AUTH_ERROR without exposing key
        bad_key_client = MagicMock()
        bad_key_client.models.generate_content.side_effect = genai_errors.APIError(
            400,
            {"error": {"status": "INVALID_ARGUMENT", "message": "API key not valid."}},
        )
        with patch.object(ai_provider.genai, "Client", return_value=bad_key_client):
            res_bad_key = request_asgi(
                "POST",
                "/api/ai/generate",
                json_body={"prompt": "Diagram"},
                cookies={settings.session_cookie_name: self.session_cookie},
            )
        self.assertEqual(res_bad_key.status_code, 502)
        self.assertEqual(res_bad_key.json()["detail"]["code"], "AI_AUTH_ERROR")
        self.assertNotIn("fake-gemini-key-never-logged", json.dumps(res_bad_key.json()))

    def test_sticky_board_retrospective_colors_typography_and_validation(self) -> None:
        plan = GeminiDiagramPlan(
            explanation="Created a 3-column retrospective board with grouped colored sticky notes.",
            diagram_kind="sticky_board",
            containers=[
                PlannedContainer(id="col-good", title="What Went Well", node_ids=["s1"]),
                PlannedContainer(id="col-improve", title="What Could Improve", node_ids=["s2"]),
                PlannedContainer(id="col-action", title="Action Items", node_ids=["s3"]),
            ],
            nodes=[
                PlannedNode(
                    id="s1",
                    type="sticky",
                    label="Fast CI\nBuilds dropped to 2m",
                    tone="green",
                    group_id="retro-group",
                    text_color="#1F3A1A",
                    font_size=18,
                    text_align="left",
                    font_weight="bold",
                ),
                PlannedNode(
                    id="s2",
                    type="sticky",
                    label="Flaky E2E\nNeeds retry polish",
                    tone="pink",
                    group_id="retro-group",
                    font_style="italic",
                ),
                PlannedNode(
                    id="s3",
                    type="sticky",
                    label="Automate Alerts\nOwner: QA team",
                    fill="#D8E8FA",
                    group_id="retro-group",
                    text_color="#102A43",
                    text_align="center",
                ),
            ],
        )
        fake_response = SimpleNamespace(
            text=plan.model_dump_json(),
            candidates=[SimpleNamespace(finish_reason="STOP")],
            prompt_feedback=SimpleNamespace(block_reason=None),
        )
        mock_client = self._mock_genai_client(fake_response)

        with patch.object(ai_provider.genai, "Client", return_value=mock_client):
            res = request_asgi(
                "POST",
                "/api/ai/generate",
                json_body={
                    "prompt": "Create a retrospective board with 3 columns of colored sticky notes",
                    "mode": "generate",
                    "diagram_type": "sticky_board",
                },
                cookies={settings.session_cookie_name: self.session_cookie},
            )

        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["diagram_kind"], "sticky_board")
        ops = body["operations"]
        # 3 column frames + 3 sticky notes
        self.assertEqual(len(ops), 6)

        stickies = {op["object_id"]: op for op in ops if op["object_type"] == "sticky"}
        self.assertEqual(stickies["s1"]["properties"]["fill"], "#D9F2B4")
        self.assertEqual(stickies["s1"]["properties"]["groupId"], "retro-group")
        self.assertEqual(stickies["s1"]["properties"]["textColor"], "#1F3A1A")
        self.assertEqual(stickies["s1"]["properties"]["fontSize"], 18.0)
        self.assertEqual(stickies["s1"]["properties"]["fontWeight"], "bold")
        self.assertEqual(stickies["s2"]["properties"]["fill"], "#F7D6E0")
        self.assertEqual(stickies["s2"]["properties"]["fontStyle"], "italic")
        self.assertEqual(stickies["s3"]["properties"]["fill"], "#D8E8FA")
        self.assertEqual(stickies["s3"]["properties"]["textAlign"], "center")

        # Distinct side-by-side column X positions (no column overlap)
        self.assertLess(stickies["s1"]["properties"]["x"], stickies["s2"]["properties"]["x"])
        self.assertLess(stickies["s2"]["properties"]["x"], stickies["s3"]["properties"]["x"])

    def test_sticky_edit_align_distribute_and_validator_bounds(self) -> None:
        context = AICanvasContext(
            object_count=3,
            objects=[
                AICanvasObjectSummary(
                    id="note-1", type="sticky", x=40, y=60, width=210, height=128, text="First", locked=False
                ),
                AICanvasObjectSummary(
                    id="note-2", type="sticky", x=300, y=100, width=210, height=128, text="Second", locked=False
                ),
                AICanvasObjectSummary(
                    id="note-locked", type="sticky", x=600, y=60, width=210, height=128, text="Locked", locked=True
                ),
            ],
        )

        # Align & distribute compilation compiles cleanly and omits locked targets
        plan = GeminiDiagramPlan(
            explanation="Updated typography and aligned unlocked notes.",
            diagram_kind="sticky_board",
            updates=[
                PlannedUpdate(
                    object_id="note-1",
                    fill="#D8E8FA",
                    text_color="#112233",
                    font_size=20,
                    font_weight="bold",
                    text_align="center",
                    group_id="grp-notes",
                )
            ],
            layouts=[
                PlannedLayout(
                    arrangement="align_top",
                    object_ids=["note-1", "note-2", "note-locked"],
                )
            ],
        )
        fake_response = SimpleNamespace(
            text=plan.model_dump_json(),
            candidates=[SimpleNamespace(finish_reason="STOP")],
            prompt_feedback=SimpleNamespace(block_reason=None),
        )
        mock_client = self._mock_genai_client(fake_response)

        with patch.object(ai_provider.genai, "Client", return_value=mock_client):
            res = request_asgi(
                "POST",
                "/api/ai/generate",
                json_body={
                    "prompt": "Recolor note 1 blue and align notes to top",
                    "mode": "modify",
                    "diagram_type": "sticky_board",
                    "canvas_context": context.model_dump(),
                },
                cookies={settings.session_cookie_name: self.session_cookie},
            )
        self.assertEqual(res.status_code, 200)
        ops = res.json()["operations"]
        layout_op = next(op for op in ops if op["kind"] == "layout")
        self.assertEqual(layout_op["properties"]["object_ids"], ["note-1", "note-2"])
        self.assertEqual(layout_op["properties"]["positions"]["note-2"]["y"], 60.0)

        # Reject invalid font size or invalid hex textColor in validator
        with self.assertRaises(AIValidationError):
            validate_ai_operations(
                [
                    AIOperation(
                        kind="create",
                        object_id="bad-font",
                        object_type="sticky",
                        properties={"x": 0, "y": 0, "width": 200, "height": 120, "fontSize": 120},
                    )
                ],
                canvas_context=None,
                max_operations=10,
            )
        with self.assertRaises(AIValidationError):
            validate_ai_operations(
                [
                    AIOperation(
                        kind="create",
                        object_id="bad-color",
                        object_type="sticky",
                        properties={"x": 0, "y": 0, "width": 200, "height": 120, "textColor": "red;alert(1)"},
                    )
                ],
                canvas_context=None,
                max_operations=10,
            )


if __name__ == "__main__":
    unittest.main()
