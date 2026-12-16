from __future__ import annotations

from datetime import datetime, timezone
import uuid
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select

from app.api.routes.auth import get_current_user
from app.db.database import db_session
from app.db.models import Board
from app.schemas.auth import UserPublic
from app.schemas.board import (
    BoardListResponse,
    BoardPublic,
    BoardResponse,
    BoardUpdateRequest,
    BoardUpsertRequest,
)

router = APIRouter(prefix="/boards", tags=["boards"])


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _to_public_board(board: Board) -> BoardPublic:
    return BoardPublic(
        id=board.id,
        title=board.title,
        objects=list(board.objects_json) if isinstance(board.objects_json, list) else [],
        seedKey=board.seed_key,
        createdAt=_ensure_utc(board.created_at).isoformat(),
        updatedAt=_ensure_utc(board.updated_at).isoformat(),
        ownerId=board.owner_id,
    )


def _get_owned_board_or_error(db, board_id: str, owner_id: str) -> Board:
    board = db.execute(select(Board).where(Board.id == board_id)).scalar_one_or_none()
    if board is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "BOARD_NOT_FOUND", "message": "Board not found."},
        )
    if board.owner_id != owner_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "BOARD_ACCESS_DENIED", "message": "You do not have access to this board."},
        )
    return board


@router.get("", response_model=BoardListResponse)
def list_boards(current_user: UserPublic = Depends(get_current_user)) -> BoardListResponse:
    with db_session() as db:
        rows = db.execute(
            select(Board)
            .where(Board.owner_id == current_user.id)
            .order_by(Board.updated_at.desc())
        ).scalars()
        return BoardListResponse(boards=[_to_public_board(row) for row in rows])


@router.post("", response_model=BoardResponse, status_code=status.HTTP_201_CREATED)
def upsert_board(
    payload: BoardUpsertRequest,
    current_user: UserPublic = Depends(get_current_user),
) -> BoardResponse:
    now = _utc_now()
    board_id = payload.id or str(uuid.uuid4())
    created_at = _ensure_utc(payload.created_at) if payload.created_at else now
    updated_at = _ensure_utc(payload.updated_at) if payload.updated_at else now

    with db_session() as db:
        existing = db.execute(select(Board).where(Board.id == board_id)).scalar_one_or_none()
        if existing is not None:
            if existing.owner_id != current_user.id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail={
                        "code": "BOARD_ACCESS_DENIED",
                        "message": "You do not have access to this board.",
                    },
                )
            existing.title = payload.title
            existing.objects_json = list(payload.objects)
            if payload.seed_key is not None:
                existing.seed_key = payload.seed_key
            existing.updated_at = updated_at
            db.flush()
            return BoardResponse(board=_to_public_board(existing))

        board = Board(
            id=board_id,
            owner_id=current_user.id,
            title=payload.title,
            objects_json=list(payload.objects),
            seed_key=payload.seed_key,
            created_at=created_at,
            updated_at=updated_at,
        )
        db.add(board)
        db.flush()
        return BoardResponse(board=_to_public_board(board))


@router.get("/{board_id}", response_model=BoardResponse)
def get_board(
    board_id: str,
    current_user: UserPublic = Depends(get_current_user),
) -> BoardResponse:
    with db_session() as db:
        board = _get_owned_board_or_error(db, board_id, current_user.id)
        return BoardResponse(board=_to_public_board(board))


@router.put("/{board_id}", response_model=BoardResponse)
def update_board(
    board_id: str,
    payload: BoardUpdateRequest,
    current_user: UserPublic = Depends(get_current_user),
) -> BoardResponse:
    now = _utc_now()
    with db_session() as db:
        board = _get_owned_board_or_error(db, board_id, current_user.id)
        if payload.title is not None:
            board.title = payload.title
        if payload.objects is not None:
            board.objects_json = list(payload.objects)
        board.updated_at = _ensure_utc(payload.updated_at) if payload.updated_at else now
        db.flush()
        return BoardResponse(board=_to_public_board(board))


@router.delete("/{board_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_board(
    board_id: str,
    current_user: UserPublic = Depends(get_current_user),
) -> None:
    with db_session() as db:
        board = _get_owned_board_or_error(db, board_id, current_user.id)
        db.delete(board)
