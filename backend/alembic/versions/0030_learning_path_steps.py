"""Selected sources and structured steps for a learning-path draft.

Revision ID: 0030_learning_path_steps
Revises: 0029_learning_path_candidates

Selection and generated steps stay on the draft. They do not create resources,
knowledge nodes, tasks, plan entries or assessments.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0030_learning_path_steps"
down_revision = "0029_learning_path_candidates"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("learning_path_drafts") as batch_op:
        batch_op.add_column(
            sa.Column("selected_resource_ids", sa.JSON(), nullable=False, server_default="[]")
        )
        batch_op.add_column(
            sa.Column("selected_candidate_ids", sa.JSON(), nullable=False, server_default="[]")
        )
        batch_op.add_column(sa.Column("steps", sa.JSON(), nullable=False, server_default="[]"))


def downgrade() -> None:
    bind = op.get_bind()
    generated = bind.execute(
        sa.text(
            "SELECT COUNT(*) FROM learning_path_drafts "
            "WHERE steps IS NOT NULL AND steps NOT IN ('[]', 'null')"
        )
    ).scalar_one()
    if generated:
        raise RuntimeError("无法降级：已有生成的学习路径步骤；请先清理草稿中的步骤")
    with op.batch_alter_table("learning_path_drafts") as batch_op:
        batch_op.drop_column("steps")
        batch_op.drop_column("selected_candidate_ids")
        batch_op.drop_column("selected_resource_ids")
