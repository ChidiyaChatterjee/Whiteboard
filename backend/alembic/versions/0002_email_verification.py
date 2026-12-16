"""Add email verification columns and token table.

Revision ID: 0002_email_verification
Revises: 0001_baseline_auth
Create Date: 2026-12-15 23:25:00

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0002_email_verification"
down_revision: Union[str, Sequence[str], None] = "0001_baseline_auth"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _existing_tables() -> set[str]:
    if op.get_context().as_sql:
        return set()
    return set(sa.inspect(op.get_bind()).get_table_names())


def _existing_columns(table_name: str) -> set[str]:
    if op.get_context().as_sql:
        return set()
    inspector = sa.inspect(op.get_bind())
    if table_name not in inspector.get_table_names():
        return set()
    return {col["name"] for col in inspector.get_columns(table_name)}


def upgrade() -> None:
    user_cols = _existing_columns("users")
    if op.get_context().as_sql or "email_verified" not in user_cols:
        op.add_column(
            "users",
            sa.Column(
                "email_verified",
                sa.Boolean(),
                nullable=False,
                server_default=sa.text("false"),
            ),
        )
    if op.get_context().as_sql or "email_verified_at" not in user_cols:
        op.add_column(
            "users",
            sa.Column("email_verified_at", sa.DateTime(timezone=True), nullable=True),
        )

    existing_tables = _existing_tables()
    if op.get_context().as_sql or "email_verification_tokens" not in existing_tables:
        op.create_table(
            "email_verification_tokens",
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column("user_id", sa.String(length=36), nullable=False),
            sa.Column("token_hash", sa.String(length=64), nullable=False),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("token_hash"),
        )
        op.create_index(
            "idx_email_verification_tokens_user_id",
            "email_verification_tokens",
            ["user_id"],
            unique=False,
        )
        op.create_index(
            "idx_email_verification_tokens_expires_at",
            "email_verification_tokens",
            ["expires_at"],
            unique=False,
        )


def downgrade() -> None:
    existing_tables = _existing_tables()
    if op.get_context().as_sql or "email_verification_tokens" in existing_tables:
        op.drop_index("idx_email_verification_tokens_expires_at", table_name="email_verification_tokens")
        op.drop_index("idx_email_verification_tokens_user_id", table_name="email_verification_tokens")
        op.drop_table("email_verification_tokens")

    user_cols = _existing_columns("users")
    if op.get_context().as_sql or "email_verified_at" in user_cols:
        op.drop_column("users", "email_verified_at")
    if op.get_context().as_sql or "email_verified" in user_cols:
        op.drop_column("users", "email_verified")
