"""Persist source candidates separately from learning-path draft JSON.

Revision ID: 0029_learning_path_candidates
Revises: 0028_learning_path_drafts

File bytes remain attached to a draft candidate. They are not formal resources
until a later explicit apply transaction.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0029_learning_path_candidates"
down_revision = "0028_learning_path_drafts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("learning_path_drafts") as batch_op:
        batch_op.drop_column("candidates")
    op.create_table(
        "learning_path_candidates",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("draft_id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=100), nullable=False),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("source_url", sa.Text(), nullable=True),
        sa.Column("resolved_url", sa.Text(), nullable=True),
        sa.Column("filename", sa.String(length=120), nullable=True),
        sa.Column("content_type", sa.String(length=100), nullable=True),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=True),
        sa.Column("fingerprint", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=30), nullable=False),
        sa.Column("content", sa.LargeBinary(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["draft_id"],
            ["learning_path_drafts.id"],
            name="fk_learning_path_candidates_draft_id",
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint(
            "draft_id", "fingerprint", name="uq_learning_path_candidate_fingerprint"
        ),
    )
    op.create_index(
        "ix_learning_path_candidates_user_draft",
        "learning_path_candidates",
        ["user_id", "draft_id"],
    )


def downgrade() -> None:
    bind = op.get_bind()
    count = bind.execute(sa.text("SELECT COUNT(*) FROM learning_path_candidates")).scalar_one()
    if count:
        raise RuntimeError("无法降级：学习路径草稿中仍有来源候选；请先删除候选")
    op.drop_index("ix_learning_path_candidates_user_draft", table_name="learning_path_candidates")
    op.drop_table("learning_path_candidates")
    # SQLite needs a server default to add a NOT NULL column to a table that
    # may still contain drafts. Keeping the empty-array default is compatible
    # with 0028 and avoids a second table rebuild during downgrade.
    op.add_column(
        "learning_path_drafts",
        sa.Column("candidates", sa.JSON(), nullable=False, server_default="[]"),
    )
