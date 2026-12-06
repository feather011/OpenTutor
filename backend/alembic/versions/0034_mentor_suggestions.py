"""Persist the server-owned suggestion block on mentor assistant messages.

Revision ID: 0034_mentor_suggestions
Revises: 0033_learning_path_applied_state
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0034_mentor_suggestions"
down_revision = "0033_learning_path_applied_state"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("mentor_messages") as batch_op:
        batch_op.add_column(sa.Column("suggestions", sa.JSON(), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    stored = bind.execute(
        sa.text("SELECT COUNT(*) FROM mentor_messages WHERE suggestions IS NOT NULL")
    ).scalar_one()
    if stored:
        raise RuntimeError("无法降级：已有助手消息建议块；请先清理建议数据")
    with op.batch_alter_table("mentor_messages") as batch_op:
        batch_op.drop_column("suggestions")
