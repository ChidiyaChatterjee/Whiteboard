"""Add owner-scoped boards table.

Revision ID: 0003_boards
Revises: 0002_email_verification
Create Date: 2026-12-16 03:10:00

"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0003_boards"
down_revision: Union[str, Sequence[str], None] = "0002_email_verification"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _existing_tables() -> set[str]:
    if op.get_context().as_sql:
        return set()
    return set(sa.inspect(op.get_bind()).get_table_names())


def upgrade() -> None:
    existing = _existing_tables()
    if op.get_context().as_sql or "boards" not in existing:
        op.create_table(
            "boards",
            sa.Column("id", sa.String(length=64), nullable=False),
            sa.Column("owner_id", sa.String(length=36), nullable=False),
            sa.Column("title", sa.String(length=200), nullable=False),
            sa.Column("objects_json", sa.JSON(), nullable=False),
            sa.Column("seed_key", sa.String(length=120), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(["owner_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("idx_boards_owner_updated", "boards", ["owner_id", "updated_at"], unique=False)


def downgrade() -> None:
    existing = _existing_tables()
    if op.get_context().as_sql or "boards" in existing:
        op.drop_index("idx_boards_owner_updated", table_name="boards")
        op.drop_table("boards")
