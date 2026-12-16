from __future__ import annotations

from datetime import datetime
from typing import Any
from pydantic import BaseModel, Field, field_validator


class BoardUpsertRequest(BaseModel):
    id: str | None = Field(default=None, max_length=64)
    title: str = Field(min_length=1, max_length=200)
    objects: list[dict[str, Any]] = Field(default_factory=list, max_length=5000)
    seed_key: str | None = Field(default=None, max_length=120)
    created_at: datetime | None = None
    updated_at: datetime | None = None

    @field_validator("id")
    @classmethod
    def clean_id(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        return cleaned

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str) -> str:
        cleaned = value.strip()
        return cleaned or "Untitled board"


class BoardUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    objects: list[dict[str, Any]] | None = Field(default=None, max_length=5000)
    updated_at: datetime | None = None

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or "Untitled board"


class BoardPublic(BaseModel):
    id: str
    title: str
    objects: list[dict[str, Any]]
    seedKey: str | None = None
    createdAt: str
    updatedAt: str
    ownerId: str


class BoardListResponse(BaseModel):
    boards: list[BoardPublic]


class BoardResponse(BaseModel):
    board: BoardPublic
