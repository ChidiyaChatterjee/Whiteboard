from pydantic import BaseModel, Field


class AIRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=4000)
    mode: str = Field(default="generate", pattern="^(generate|explain|modify)$")
    selected_object_ids: list[str] = Field(default_factory=list, max_length=200)


class AIOperation(BaseModel):
    kind: str = Field(pattern="^(create|update|delete|layout)$")
    object_id: str | None = None
    object_type: str | None = None
    properties: dict[str, object] = Field(default_factory=dict)


class AIResponse(BaseModel):
    explanation: str
    operations: list[AIOperation]
    preview_required: bool = True
