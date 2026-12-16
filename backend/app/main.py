from contextlib import asynccontextmanager
import logging
from pathlib import Path
import sys

if __package__ in (None, ""):
    backend_dir = str(Path(__file__).resolve().parent.parent)
    if backend_dir not in sys.path:
        sys.path.insert(0, backend_dir)

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError

from app.api.routes import ai, auth, boards, health
from app.core.config import settings
from app.db.database import dispose_engines, get_database_identity, init_db

logger = logging.getLogger("uvicorn.error")


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    identity = get_database_identity()
    logger.info(
        "Database target initialized: driver=%s host=%s port=%s database=%s user=%s",
        identity["driver"],
        identity["host"],
        identity["port"],
        identity["database"],
        identity["user"],
    )
    try:
        yield
    finally:
        dispose_engines()


app = FastAPI(
    title="Whiteboard API",
    version="0.1.0",
    lifespan=lifespan,
)


@app.exception_handler(OperationalError)
def handle_database_error(_request: Request, _exc: OperationalError) -> JSONResponse:
    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        content={
            "detail": {
                "code": "DATABASE_UNAVAILABLE",
                "message": "Unable to connect to PostgreSQL. Check backend/.env DATABASE_URL and ensure PostgreSQL is running.",
            }
        },
    )

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Content-Type"],
)

app.include_router(health.router, prefix="/api")
app.include_router(auth.router, prefix="/api")
app.include_router(boards.router, prefix="/api")
app.include_router(ai.router, prefix="/api")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "app.main:app",
        host="127.0.0.1",
        port=8000,
        reload=True,
        app_dir=str(Path(__file__).resolve().parent.parent),
    )
