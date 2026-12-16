from __future__ import annotations

from contextlib import contextmanager
from threading import Lock
from typing import Iterator

from sqlalchemy import Engine, create_engine, inspect
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings
from app.db.models import Base

_engine_lock = Lock()
_engines: dict[str, Engine] = {}
_session_factories: dict[str, sessionmaker[Session]] = {}


def normalize_database_url(raw_url: str | None) -> str:
    cleaned = raw_url.strip() if raw_url else ""
    if not cleaned:
        raise ValueError(
            "DATABASE_URL is not configured. Set DATABASE_URL in backend/.env using postgresql:// or postgresql+psycopg://."
        )
    if cleaned.startswith("postgres://"):
        return "postgresql+psycopg://" + cleaned[len("postgres://") :]
    if cleaned.startswith("postgresql://"):
        return "postgresql+psycopg://" + cleaned[len("postgresql://") :]
    if cleaned.startswith("postgresql+psycopg://"):
        return cleaned
    raise ValueError(
        "Only PostgreSQL is supported. Set DATABASE_URL with postgresql:// or postgresql+psycopg://."
    )


def resolve_database_url(override: str | None = None) -> str:
    candidate = override if override is not None else settings.database_url
    return normalize_database_url(candidate)


def get_database_identity(override: str | None = None) -> dict[str, str | int | None]:
    """Return non-secret PostgreSQL connection target metadata (never credentials)."""
    parsed = make_url(resolve_database_url(override))
    return {
        "driver": parsed.drivername,
        "host": parsed.host,
        "port": parsed.port,
        "database": parsed.database,
        "user": parsed.username,
    }


def get_engine(override: str | None = None) -> Engine:
    db_url = resolve_database_url(override)
    with _engine_lock:
        engine = _engines.get(db_url)
        if engine is None:
            engine = create_engine(
                db_url,
                pool_pre_ping=True,
                connect_args={"connect_timeout": 5},
            )
            _engines[db_url] = engine
            _session_factories[db_url] = sessionmaker(
                bind=engine,
                autoflush=False,
                expire_on_commit=False,
            )
        return engine


def _verify_schema_current(engine: Engine) -> None:
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    if "users" not in tables:
        return
    user_columns = {col["name"] for col in inspector.get_columns("users")}
    missing_cols = {"email_verified", "email_verified_at"} - user_columns
    missing_tables = {"sessions", "email_verification_tokens", "boards"} - tables
    if missing_cols or missing_tables:
        raise RuntimeError(
            "Existing PostgreSQL schema is missing email verification updates "
            f"(columns={sorted(missing_cols)}, tables={sorted(missing_tables)}). "
            "Run 'alembic upgrade head' in backend/ to upgrade safely without losing existing data."
        )


def init_db(override: str | None = None) -> None:
    engine = get_engine(override)
    _verify_schema_current(engine)
    Base.metadata.create_all(bind=engine)
    _verify_schema_current(engine)


def dispose_engines() -> None:
    with _engine_lock:
        for engine in _engines.values():
            engine.dispose()
        _engines.clear()
        _session_factories.clear()


@contextmanager
def db_session(override: str | None = None) -> Iterator[Session]:
    db_url = resolve_database_url(override)
    get_engine(db_url)
    factory = _session_factories[db_url]
    session = factory()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
