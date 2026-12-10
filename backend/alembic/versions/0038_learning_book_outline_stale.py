"""Track whether selected resources invalidated the current outline.

Revision ID: 0038_learning_book_outline_stale
Revises: 0037_learning_books
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0038_learning_book_outline_stale"
down_revision = "0037_learning_books"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("learning_books") as batch:
        batch.add_column(
            sa.Column(
                "outline_stale",
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            )
        )


def downgrade() -> None:
    bind = op.get_bind()
    stored = int(bind.execute(sa.text("SELECT COUNT(*) FROM learning_books")).scalar_one())
    if stored:
        raise RuntimeError("无法降级：已有学习书；请先导出或显式清除这些数据，避免丢失大纲失效状态")
    with op.batch_alter_table("learning_books") as batch:
        batch.drop_column("outline_stale")
