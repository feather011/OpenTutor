"""Record the per-turn teaching approach requested by the learner.

Revision ID: 0036_mentor_teaching_mode
Revises: 0035_web_import
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0036_mentor_teaching_mode"
down_revision = "0035_web_import"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("mentor_messages") as batch_op:
        batch_op.add_column(sa.Column("teaching_mode", sa.String(length=20), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    stored = bind.execute(
        sa.text("SELECT COUNT(*) FROM mentor_messages WHERE teaching_mode IS NOT NULL")
    ).scalar_one()
    if stored:
        raise RuntimeError("无法降级：已有消息记录了教学方式；请先导出或显式清除这些请求，再降级")
    with op.batch_alter_table("mentor_messages") as batch_op:
        batch_op.drop_column("teaching_mode")
