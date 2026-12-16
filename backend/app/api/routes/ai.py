from __future__ import annotations

import logging
from fastapi import APIRouter, Depends, HTTPException, Request, status

from app.ai.planner import compile_plan_to_operations
from app.ai.provider import AIProviderError, generate_diagram_plan
from app.ai.validator import AIValidationError, validate_ai_operations
from app.api.routes.auth import get_optional_current_user
from app.core.config import settings
from app.core.rate_limit import client_identifier, rate_limiter
from app.schemas.ai import AIRequest, AIResponse
from app.schemas.auth import UserPublic

router = APIRouter(tags=["ai"])
logger = logging.getLogger("uvicorn.error")


@router.post("/ai/generate", response_model=AIResponse)
def generate(
    payload: AIRequest,
    request: Request,
    current_user: UserPublic | None = Depends(get_optional_current_user),
) -> AIResponse:
    if current_user is None:
        if not settings.ai_guest_enabled or settings.ai_guest_quota_requests <= 0:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={"code": "UNAUTHORIZED", "message": "Sign in to use AI features."},
            )
        rate_limiter.check(
            scope="ai_generate_guest",
            key=client_identifier(request),
            limit=settings.ai_guest_quota_requests,
            window_seconds=settings.ai_guest_quota_window_seconds,
        )
    else:
        rate_limiter.check(
            scope="ai_generate",
            key=f"{current_user.id}:{client_identifier(request)}",
            limit=settings.ai_rate_limit_requests,
            window_seconds=settings.ai_rate_limit_window_seconds,
        )

    try:
        plan = generate_diagram_plan(payload)
        compiled = compile_plan_to_operations(plan, payload)
        operations = validate_ai_operations(
            compiled,
            canvas_context=payload.canvas_context,
            max_operations=settings.ai_max_operations,
        )
    except AIProviderError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message},
        ) from exc
    except AIValidationError as exc:
        logger.warning("Compiled AI operations failed safety validation: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail={
                "code": "AI_INVALID_OPERATIONS",
                "message": "The generated diagram operations failed validation checks.",
            },
        ) from exc

    logger.info(
        "AI diagram generated: kind=%s ops=%s actor=%s",
        plan.diagram_kind,
        len(operations),
        "user" if current_user is not None else "guest",
    )

    return AIResponse(
        explanation=plan.explanation,
        diagram_kind=plan.diagram_kind,
        operations=operations,
        preview_required=True,
    )
