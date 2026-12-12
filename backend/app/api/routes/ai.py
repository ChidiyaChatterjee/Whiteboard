from fastapi import APIRouter, HTTPException, status

from app.core.config import settings
from app.schemas.ai import AIRequest, AIResponse, AIOperation

router = APIRouter(tags=["ai"])


@router.post("/ai/generate", response_model=AIResponse)
def generate(request: AIRequest) -> AIResponse:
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
                properties={"prompt": request.prompt},
            )
        ],
    )
