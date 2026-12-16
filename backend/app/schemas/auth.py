from __future__ import annotations

import re
from pydantic import BaseModel, Field, field_validator

from app.core.security import validate_password_strength

EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def _validate_email(value: str) -> str:
    cleaned = value.strip().lower()
    if len(cleaned) > 254 or not EMAIL_PATTERN.match(cleaned):
        raise ValueError("Enter a valid email address.")
    return cleaned


def validate_registration_password(value: str) -> str:
    """Shared password strength validation for registration and future password changes."""
    return validate_password_strength(value)


class RegisterRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1)

    @field_validator("email")
    @classmethod
    def check_email(cls, value: str) -> str:
        return _validate_email(value)

    @field_validator("password")
    @classmethod
    def check_password(cls, value: str) -> str:
        return validate_registration_password(value)


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def check_email(cls, value: str) -> str:
        return _validate_email(value)


class VerifyEmailRequest(BaseModel):
    token: str = Field(min_length=16, max_length=512)

    @field_validator("token")
    @classmethod
    def strip_token(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 16:
            raise ValueError("Verification token is invalid.")
        return cleaned


class ResendVerificationRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)

    @field_validator("email")
    @classmethod
    def check_email(cls, value: str) -> str:
        return _validate_email(value)


class UserPublic(BaseModel):
    id: str
    email: str
    email_verified: bool
    created_at: str


class AuthResponse(BaseModel):
    user: UserPublic


class RegisterResponse(BaseModel):
    user: UserPublic
    verification_required: bool = True
    message: str


class VerifyEmailResponse(BaseModel):
    email_verified: bool = True
    message: str


class ResendVerificationResponse(BaseModel):
    message: str
