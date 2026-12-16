"""Baseline auth tables (users and sessions).

Revision ID: 0001_baseline_auth
Revises:
Create Date: 2026-12-15 23:20:00

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0001_baseline_auth"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _existing_tables() -> set[str]:
    if op.get_context().as_sql:
        return set()
    return set(sa.inspect(op.get_bind()).get_table_names())


def upgrade() -> None:
    existing = _existing_tables()

    if "users" not in existing:
        op.create_table(
            "users",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("email", sa.String(length=254), nullable=False),
            sa.Column("password_hash", sa.String(length=256), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_users_email", "users", ["email"], unique=True)

    if "sessions" not in existing:
        op.create_table(
            "sessions",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("user_id", sa.String(length=36), nullable=False),
            sa.Column("token_hash", sa.String(length=64), nullable=False),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("token_hash"),
        )
        op.create_index("idx_sessions_user_id", "sessions", ["user_id"], unique=False)
        op.create_index("idx_sessions_expires_at", "sessions", ["expires_at"], unique=False)


def downgrade() -> None:
    existing = _existing_tables()
    if op.get_context().as_sql or "sessions" in existing:
        op.drop_index("idx_sessions_expires_at", table_name="sessions")
        op.drop_index("idx_sessions_user_id", table_name="sessions")
        op.drop_table("sessions")
    if op.get_context().as_sql or "users" in existing:
        op.drop_index("ix_users_email", table_name="users")
        op.drop_table("users")
