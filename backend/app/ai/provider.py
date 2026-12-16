from __future__ import annotations

import logging
from google import genai
from google.genai import errors as genai_errors
from google.genai import types
import httpx2
from pydantic import ValidationError

from app.ai.planner import GeminiDiagramPlan, SYSTEM_INSTRUCTION, build_planner_prompt
from app.core.config import settings
from app.schemas.ai import AIRequest

logger = logging.getLogger("uvicorn.error")

# Architecture note:
# WHITEBOARD uses stateless `client.models.generate_content` with `GenerateContentConfig`
# (`response_mime_type="application/json"`, `response_schema=GeminiDiagramPlan`) rather than
# stateful `client.interactions.create`, because users edit canvas objects directly between AI calls
# and each request passes authoritative live `canvas_context` alongside safety/finish diagnostics.

BLOCKED_FINISH_REASONS = frozenset(
    {
        "SAFETY",
        "RECITATION",
        "BLOCKLIST",
        "PROHIBITED_CONTENT",
        "SPII",
        "IMAGE_SAFETY",
    }
)


class AIProviderError(Exception):
    def __init__(self, message: str, *, code: str, status_code: int) -> None:
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code


def _extract_finish_reason(response: object) -> str | None:
    candidates = getattr(response, "candidates", None) or []
    if not candidates:
        return None
    raw_reason = getattr(candidates[0], "finish_reason", None)
    if raw_reason is None:
        return None
    reason_name = getattr(raw_reason, "name", None)
    return str(reason_name or raw_reason).split(".")[-1].upper()


def _extract_block_reason(response: object) -> str | None:
    feedback = getattr(response, "prompt_feedback", None)
    raw_reason = getattr(feedback, "block_reason", None) if feedback is not None else None
    if raw_reason is None:
        return None
    reason_name = getattr(raw_reason, "name", None)
    cleaned = str(reason_name or raw_reason).split(".")[-1].upper()
    if cleaned in ("", "NONE", "BLOCK_REASON_UNSPECIFIED"):
        return None
    return cleaned


def generate_diagram_plan(request: AIRequest) -> GeminiDiagramPlan:
    api_key = settings.gemini_api_key.strip() if settings.gemini_api_key else ""
    if not api_key:
        raise AIProviderError(
            "Configure GEMINI_API_KEY on the backend to enable Gemini diagram generation.",
            code="AI_NOT_CONFIGURED",
            status_code=503,
        )

    model_name = settings.gemini_model.strip() if settings.gemini_model else ""
    if not model_name:
        raise AIProviderError(
            "Configure GEMINI_MODEL on the backend to enable Gemini diagram generation.",
            code="AI_NOT_CONFIGURED",
            status_code=503,
        )

    timeout_ms = max(1000, int(settings.gemini_timeout_seconds * 1000))
    client = genai.Client(
        api_key=api_key,
        http_options=types.HttpOptions(timeout=timeout_ms),
    )

    prompt_text = build_planner_prompt(request)
    config = types.GenerateContentConfig(
        system_instruction=SYSTEM_INSTRUCTION,
        response_mime_type="application/json",
        response_schema=GeminiDiagramPlan,
        temperature=0.15,
        max_output_tokens=4096,
    )

    try:
        response = client.models.generate_content(
            model=model_name,
            contents=prompt_text,
            config=config,
        )
    except genai_errors.APIError as exc:
        provider_status = int(getattr(exc, "code", 502) or 502)
        error_status = str(getattr(exc, "status", "") or "").strip() or "unknown"
        raw_message = str(getattr(exc, "message", "") or "").lower()
        logger.warning(
            "Gemini API request failed: model=%s provider_status=%s error_status=%s",
            model_name,
            provider_status,
            error_status,
        )
        if provider_status == 429:
            raise AIProviderError(
                "Gemini rate limit exceeded. Please wait before trying again.",
                code="PROVIDER_RATE_LIMITED",
                status_code=429,
            ) from exc
        if provider_status in (408, 504):
            raise AIProviderError(
                "Gemini generation timed out. Try a simpler prompt or try again.",
                code="AI_PROVIDER_TIMEOUT",
                status_code=504,
            ) from exc
        if (
            provider_status in (401, 403)
            or "api key" in raw_message
            or "api_key" in raw_message
            or error_status.upper() in ("UNAUTHENTICATED", "PERMISSION_DENIED")
        ):
            raise AIProviderError(
                "Gemini API key was rejected or lacks permission. Verify GEMINI_API_KEY in backend/.env.",
                code="AI_AUTH_ERROR",
                status_code=502,
            ) from exc
        if provider_status == 404 or error_status.upper() == "NOT_FOUND":
            try:
                available = [
                    str(getattr(m, "name", "")).removeprefix("models/")
                    for m in client.models.list()
                    if "generateContent" in (getattr(m, "supported_actions", None) or [])
                ][:8]
                if available:
                    logger.warning("Available Gemini generateContent models: %s", ", ".join(available))
            except Exception:
                pass
            raise AIProviderError(
                f"Configured Gemini model '{model_name}' was not found. Update GEMINI_MODEL in backend/.env.",
                code="AI_MODEL_UNAVAILABLE",
                status_code=502,
            ) from exc
        if provider_status == 400 or error_status.upper() == "INVALID_ARGUMENT":
            raise AIProviderError(
                "Gemini rejected the diagram generation request. Check GEMINI_MODEL compatibility or try rephrasing.",
                code="AI_SCHEMA_OR_REQUEST_ERROR",
                status_code=502,
            ) from exc
        raise AIProviderError(
            "Gemini could not complete this request right now. Please try again later.",
            code="AI_PROVIDER_ERROR",
            status_code=502,
        ) from exc
    except (TimeoutError, httpx2.TimeoutException) as exc:
        logger.warning("Gemini API request timed out: model=%s", model_name)
        raise AIProviderError(
            "Gemini generation timed out. Please try again.",
            code="AI_PROVIDER_TIMEOUT",
            status_code=504,
        ) from exc
    except (httpx2.HTTPError, OSError, ValueError) as exc:
        logger.warning(
            "Gemini transport failure: model=%s error_type=%s",
            model_name,
            type(exc).__name__,
        )
        raise AIProviderError(
            "Unable to reach Gemini right now. Please try again later.",
            code="AI_PROVIDER_ERROR",
            status_code=502,
        ) from exc

    block_reason = _extract_block_reason(response)
    if block_reason is not None:
        logger.warning("Gemini prompt blocked: model=%s block_reason=%s", model_name, block_reason)
        raise AIProviderError(
            "The prompt could not be processed due to model safety policies.",
            code="AI_GENERATION_BLOCKED",
            status_code=422,
        )

    finish_reason = _extract_finish_reason(response)
    if finish_reason in BLOCKED_FINISH_REASONS:
        logger.warning("Gemini output blocked: model=%s finish_reason=%s", model_name, finish_reason)
        raise AIProviderError(
            "The generated diagram was filtered by safety policies. Try rephrasing your prompt.",
            code="AI_GENERATION_BLOCKED",
            status_code=422,
        )

    if finish_reason == "MAX_TOKENS":
        logger.warning("Gemini output truncated: model=%s finish_reason=MAX_TOKENS", model_name)
        raise AIProviderError(
            "The generated diagram exceeded output length limits. Ask for a smaller diagram.",
            code="AI_INVALID_RESPONSE",
            status_code=502,
        )

    raw_text = getattr(response, "text", None)
    if not isinstance(raw_text, str) or not raw_text.strip():
        parsed = getattr(response, "parsed", None)
        if isinstance(parsed, GeminiDiagramPlan):
            return parsed
        logger.warning("Gemini returned empty response: model=%s", model_name)
        raise AIProviderError(
            "Gemini returned an empty response. Please try again.",
            code="AI_INVALID_RESPONSE",
            status_code=502,
        )

    try:
        return GeminiDiagramPlan.model_validate_json(raw_text)
    except ValidationError as exc:
        logger.warning(
            "Gemini structured output failed schema validation: model=%s errors=%s",
            model_name,
            len(exc.errors()),
        )
        raise AIProviderError(
            "Gemini returned an invalid diagram structure. Please try again.",
            code="AI_INVALID_RESPONSE",
            status_code=502,
        ) from exc
