from __future__ import annotations

import math
from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator


AIMode = Literal["generate", "explain", "modify"]
DiagramTypeHint = Literal["auto", "flowchart", "mindmap", "architecture", "wireframe", "sticky_board"]
DiagramKind = Literal["flowchart", "mindmap", "architecture", "wireframe", "sticky_board", "custom", "explanation"]
AllowedAIObjectType = Literal[
    "rectangle",
    "ellipse",
    "diamond",
    "line",
    "arrow",
    "text",
    "sticky",
    "frame",
]
OperationKind = Literal["create", "update", "delete", "layout"]


class AIPoint(BaseModel):
    model_config = ConfigDict(extra="forbid")

    x: float
    y: float

    @field_validator("x", "y")
    @classmethod
    def check_finite(cls, value: float) -> float:
        if not math.isfinite(value):
            raise ValueError("Coordinates must be finite numbers.")
        return value


class AICanvasObjectSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=200)
    type: str = Field(min_length=1, max_length=40)
    x: float
    y: float
    width: float
    height: float
    text: str | None = Field(default=None, max_length=1000)
    locked: bool = False
    fill: str | None = Field(default=None, max_length=100)
    stroke: str | None = Field(default=None, max_length=100)
    groupId: str | None = Field(default=None, max_length=200)
    textColor: str | None = Field(default=None, max_length=100)
    fontSize: float | None = Field(default=None, ge=10.0, le=72.0)
    textAlign: Literal["left", "center", "right"] | None = None
    fontWeight: Literal["normal", "bold"] | None = None
    fontStyle: Literal["normal", "italic"] | None = None

    @field_validator("x", "y", "width", "height")
    @classmethod
    def check_finite_geometry(cls, value: float) -> float:
        if not math.isfinite(value):
            raise ValueError("Object geometry values must be finite.")
        return value


class AICanvasContext(BaseModel):
    model_config = ConfigDict(extra="forbid")

    object_count: int = Field(default=0, ge=0, le=5000)
    viewport_center: AIPoint | None = None
    objects: list[AICanvasObjectSummary] = Field(default_factory=list, max_length=200)


class AIRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    prompt: str = Field(min_length=1, max_length=4000)
    mode: AIMode = "generate"
    diagram_type: DiagramTypeHint = "auto"
    selected_object_ids: list[str] = Field(default_factory=list, max_length=200)
    canvas_context: AICanvasContext | None = None


class AIOperation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: OperationKind
    object_id: str | None = Field(default=None, min_length=1, max_length=200)
    object_type: AllowedAIObjectType | None = None
    properties: dict[str, Any] = Field(default_factory=dict)


class AIResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    explanation: str
    diagram_kind: DiagramKind = "custom"
    operations: list[AIOperation]
    preview_required: bool = True
