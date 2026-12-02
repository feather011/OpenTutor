"""业务表迁移：创建评估四张表。

对应 openspec/changes/assessment-domain 的 design.md D1：

* `assessments`：评估必须归属学习项目（`project_id` 非空 + 外键）；
* `assessment_questions` / `assessment_answers`：题目与实际作答；
* `assessment_nodes`：评估覆盖的知识点（多对多）。

本迁移**不改动**既有表（项目 / 资源 / 任务 / 知识结构）的任何列、类型或索引。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010_assessments"
down_revision: str | None = "0009_knowledge"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ASSESSMENTS = "assessments"
QUESTIONS = "assessment_questions"
ANSWERS = "assessment_answers"
NODES = "assessment_nodes"

ASSESSMENT_USER_INDEX = "ix_assessments_user_id"
ASSESSMENT_PROJECT_INDEX = "ix_assessments_project_id"
QUESTION_ASSESSMENT_INDEX = "ix_assessment_questions_assessment_id"
ANSWER_ASSESSMENT_INDEX = "ix_assessment_answers_assessment_id"
ANSWER_QUESTION_UNIQUE = "uq_assessment_answers_question"
NODE_ASSESSMENT_INDEX = "ix_assessment_nodes_assessment_id"
NODE_NODE_INDEX = "ix_assessment_nodes_node_id"


def upgrade() -> None:
    """按依赖顺序创建评估、题目、作答与知识点关联表。"""
    op.create_table(
        ASSESSMENTS,
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("user_id", sa.String(100), nullable=False),
        sa.Column("project_id", sa.String(36), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("score", sa.Integer(), nullable=True),
        sa.Column("max_score", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_assessments"),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["learning_projects.id"],
            name="fk_assessments_project_id",
            ondelete="CASCADE",
        ),
    )
    op.create_index(ASSESSMENT_USER_INDEX, ASSESSMENTS, ["user_id"], unique=False)
    op.create_index(ASSESSMENT_PROJECT_INDEX, ASSESSMENTS, ["project_id"], unique=False)

    op.create_table(
        QUESTIONS,
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("assessment_id", sa.String(36), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("prompt", sa.String(500), nullable=False),
        sa.Column("options", sa.JSON(), nullable=False),
        sa.Column("correct_index", sa.Integer(), nullable=False),
        sa.Column("points", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_assessment_questions"),
        sa.ForeignKeyConstraint(
            ["assessment_id"],
            ["assessments.id"],
            name="fk_assessment_questions_assessment_id",
            ondelete="CASCADE",
        ),
    )
    op.create_index(QUESTION_ASSESSMENT_INDEX, QUESTIONS, ["assessment_id"], unique=False)

    op.create_table(
        ANSWERS,
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("assessment_id", sa.String(36), nullable=False),
        sa.Column("question_id", sa.String(36), nullable=False),
        sa.Column("selected_index", sa.Integer(), nullable=False),
        sa.Column("is_correct", sa.Boolean(), nullable=False),
        sa.Column("points_awarded", sa.Integer(), nullable=False),
        sa.Column("answered_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_assessment_answers"),
        sa.ForeignKeyConstraint(
            ["assessment_id"],
            ["assessments.id"],
            name="fk_assessment_answers_assessment_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["question_id"],
            ["assessment_questions.id"],
            name="fk_assessment_answers_question_id",
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint("assessment_id", "question_id", name=ANSWER_QUESTION_UNIQUE),
    )
    op.create_index(ANSWER_ASSESSMENT_INDEX, ANSWERS, ["assessment_id"], unique=False)

    op.create_table(
        NODES,
        sa.Column("assessment_id", sa.String(36), nullable=False),
        sa.Column("node_id", sa.String(36), nullable=False),
        sa.PrimaryKeyConstraint("assessment_id", "node_id", name="pk_assessment_nodes"),
        sa.ForeignKeyConstraint(
            ["assessment_id"],
            ["assessments.id"],
            name="fk_assessment_nodes_assessment_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["node_id"],
            ["knowledge_nodes.id"],
            name="fk_assessment_nodes_node_id",
            ondelete="CASCADE",
        ),
    )
    op.create_index(NODE_ASSESSMENT_INDEX, NODES, ["assessment_id"], unique=False)
    op.create_index(NODE_NODE_INDEX, NODES, ["node_id"], unique=False)


def downgrade() -> None:
    """按依赖逆序删除关联、作答、题目与评估表。"""
    op.drop_index(NODE_NODE_INDEX, table_name=NODES)
    op.drop_index(NODE_ASSESSMENT_INDEX, table_name=NODES)
    op.drop_table(NODES)
    op.drop_index(ANSWER_ASSESSMENT_INDEX, table_name=ANSWERS)
    op.drop_table(ANSWERS)
    op.drop_index(QUESTION_ASSESSMENT_INDEX, table_name=QUESTIONS)
    op.drop_table(QUESTIONS)
    op.drop_index(ASSESSMENT_PROJECT_INDEX, table_name=ASSESSMENTS)
    op.drop_index(ASSESSMENT_USER_INDEX, table_name=ASSESSMENTS)
    op.drop_table(ASSESSMENTS)
