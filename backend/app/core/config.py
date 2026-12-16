from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    app_name: str = "Whiteboard API"
    allowed_origins: list[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
    database_url: str | None = None
    session_cookie_name: str = "whiteboard_session"
    session_ttl_seconds: int = 60 * 60 * 24 * 7
    cookie_secure: bool = False
    auth_rate_limit_requests: int = 15
    auth_rate_limit_window_seconds: int = 60
    ai_rate_limit_requests: int = 20
    ai_rate_limit_window_seconds: int = 60
    ai_guest_enabled: bool = False
    ai_guest_quota_requests: int = 3
    ai_guest_quota_window_seconds: int = 3600
    resend_api_key: str | None = None
    resend_api_base: str = "https://api.resend.com"
    resend_timeout_seconds: float = 10.0
    email_from: str = "Whiteboard <onboarding@resend.dev>"
    frontend_url: str = "http://localhost:5173"
    verification_token_ttl_seconds: int = 60 * 30
    max_active_verification_tokens_per_user: int = 3
    resend_rate_limit_requests: int = 3
    resend_rate_limit_window_seconds: int = 300
    email_delivery_rate_limit_requests: int = 5
    email_delivery_rate_limit_window_seconds: int = 300
    gemini_api_key: str | None = None
    gemini_model: str = "gemini-3.5-flash-lite"
    gemini_timeout_seconds: float = 25.0
    ai_max_operations: int = 60

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_ROOT / ".env"),
        env_file_encoding="utf-8-sig",
        extra="ignore",
    )


settings = Settings()
