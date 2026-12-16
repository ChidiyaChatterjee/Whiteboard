from fastapi import APIRouter, Depends, HTTPException, Request, status

from app.api.routes.auth import get_optional_current_user
from app.core.config import settings
from app.core.rate_limit import client_identifier, rate_limiter
from app.schemas.ai import AIOperation, AIRequest, AIResponse
from app.schemas.auth import UserPublic

router = APIRouter(tags=["ai"])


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

    if not settings.ai_api_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "AI_NOT_CONFIGURED",
                "message": "Configure AI_API_KEY on the backend to enable generation.",
            },
        )

    return AIResponse(
        explanation="The AI provider integration is configured, but no provider adapter is attached yet.",
        operations=[
            AIOperation(
                kind="layout",
                properties={"prompt": payload.prompt},
            )
        ],
    )
