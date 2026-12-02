"""Question bank, review items and practice attempts.

Revision ID: 0020_question_bank
Revises: 0019_mentor_confirm_token

Three owner-scoped, project-bound tables. Deletion is explicit in the domain
services because SQLite runs without foreign-key enforcement here; the foreign
keys only document intent.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0020_question_bank"
down_revision = "0019_mentor_confirm_token"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "question_bank_items",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=100), nullable=False),
        sa.Column("project_id", sa.String(length=36), nullable=False),
        sa.Column("assessment_id", sa.String(length=36), nullable=True),
        sa.Column("assessment_question_id", sa.String(length=36), nullable=True),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("prompt", sa.String(length=500), nullable=False),
        sa.Column("options", sa.JSON(), nullable=False),
        sa.Column("correct_index", sa.Integer(), nullable=False),
        sa.Column("explanation", sa.Text(), nullable=True),
        sa.Column("source", sa.JSON(), nullable=True),
        sa.Column("original_selected_index", sa.Integer(), nullable=False),
        sa.Column("original_answered_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint(
            "user_id",
            "assessment_question_id",
            name="uq_question_bank_items_source_question",
        ),
    )
    op.create_index(
        "ix_question_bank_items_user_project",
        "question_bank_items",
        ["user_id", "project_id", "created_at"],
    )

    op.create_table(
        "review_items",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=100), nullable=False),
        sa.Column("project_id", sa.String(length=36), nullable=False),
        sa.Column(
            "bank_item_id",
            sa.String(length=36),
            sa.ForeignKey(
                "question_bank_items.id",
                name="fk_review_items_bank_item_id",
                ondelete="CASCADE",
            ),
            nullable=False,
        ),
        sa.Column("planned_date", sa.Date(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "bank_item_id", name="uq_review_items_user_bank_item"),
    )
    op.create_index("ix_review_items_user_planned", "review_items", ["user_id", "planned_date"])
    op.create_index("ix_review_items_user_project", "review_items", ["user_id", "project_id"])

    op.create_table(
        "question_bank_attempts",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=100), nullable=False),
        sa.Column(
            "bank_item_id",
            sa.String(length=36),
            sa.ForeignKey(
                "question_bank_items.id",
                name="fk_question_bank_attempts_bank_item_id",
                ondelete="CASCADE",
            ),
            nullable=False,
        ),
        sa.Column("selected_index", sa.Integer(), nullable=False),
        sa.Column("is_correct", sa.Boolean(), nullable=False),
        sa.Column("answered_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_question_bank_attempts_item",
        "question_bank_attempts",
        ["bank_item_id", "answered_at", "id"],
    )
    op.create_index(
        "ix_question_bank_attempts_user",
        "question_bank_attempts",
        ["user_id", "answered_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_question_bank_attempts_user", table_name="question_bank_attempts")
    op.drop_index("ix_question_bank_attempts_item", table_name="question_bank_attempts")
    op.drop_table("question_bank_attempts")
    op.drop_index("ix_review_items_user_project", table_name="review_items")
    op.drop_index("ix_review_items_user_planned", table_name="review_items")
    op.drop_table("review_items")
    op.drop_index("ix_question_bank_items_user_project", table_name="question_bank_items")
    op.drop_table("question_bank_items")
