"""业务表迁移：创建知识结构四张表。

对应 openspec/changes/knowledge-domain 的 design.md D1 / D3：

* `knowledge_chapters`：章节必须归属学习项目（`project_id` 非空 + 外键）；
* `knowledge_nodes`：节点归属章节（`chapter_id` 非空 + 外键），不重复存项目与账号；
* `knowledge_node_resources` / `knowledge_node_prerequisites`：两张关联表，
  权威侧都在节点。

本迁移**不改动** `learning_projects` / `resources` / `tasks` 的任何列、类型或索引。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0009_knowledge"
down_revision: str | None = "0008_tasks"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CHAPTERS = "knowledge_chapters"
NODES = "knowledge_nodes"
NODE_RESOURCES = "knowledge_node_resources"
NODE_PREREQUISITES = "knowledge_node_prerequisites"

CHAPTER_USER_INDEX = "ix_knowledge_chapters_user_id"
CHAPTER_PROJECT_INDEX = "ix_knowledge_chapters_project_id"
NODE_CHAPTER_INDEX = "ix_knowledge_nodes_chapter_id"
NODE_RESOURCE_NODE_INDEX = "ix_knowledge_node_resources_node_id"
NODE_RESOURCE_RESOURCE_INDEX = "ix_knowledge_node_resources_resource_id"
PREREQUISITE_NODE_INDEX = "ix_knowledge_node_prerequisites_node_id"
PREREQUISITE_SOURCE_INDEX = "ix_knowledge_node_prerequisites_prerequisite_id"


def upgrade() -> None:
    """按依赖顺序创建章节、节点与两张关系表。"""
    op.create_table(
        CHAPTERS,
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("user_id", sa.String(100), nullable=False),
        sa.Column("project_id", sa.String(36), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_knowledge_chapters"),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["learning_projects.id"],
            name="fk_knowledge_chapters_project_id",
            ondelete="CASCADE",
        ),
    )
    op.create_index(CHAPTER_USER_INDEX, CHAPTERS, ["user_id"], unique=False)
    op.create_index(CHAPTER_PROJECT_INDEX, CHAPTERS, ["project_id"], unique=False)

    op.create_table(
        NODES,
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("chapter_id", sa.String(36), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("objective", sa.Text(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_knowledge_nodes"),
        sa.ForeignKeyConstraint(
            ["chapter_id"],
            ["knowledge_chapters.id"],
            name="fk_knowledge_nodes_chapter_id",
            ondelete="CASCADE",
        ),
    )
    op.create_index(NODE_CHAPTER_INDEX, NODES, ["chapter_id"], unique=False)

    op.create_table(
        NODE_RESOURCES,
        sa.Column("node_id", sa.String(36), nullable=False),
        sa.Column("resource_id", sa.String(36), nullable=False),
        sa.PrimaryKeyConstraint("node_id", "resource_id", name="pk_knowledge_node_resources"),
        sa.ForeignKeyConstraint(
            ["node_id"],
            ["knowledge_nodes.id"],
            name="fk_knowledge_node_resources_node_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["resource_id"],
            ["resources.id"],
            name="fk_knowledge_node_resources_resource_id",
            ondelete="CASCADE",
        ),
    )
    op.create_index(NODE_RESOURCE_NODE_INDEX, NODE_RESOURCES, ["node_id"], unique=False)
    op.create_index(NODE_RESOURCE_RESOURCE_INDEX, NODE_RESOURCES, ["resource_id"], unique=False)

    op.create_table(
        NODE_PREREQUISITES,
        sa.Column("node_id", sa.String(36), nullable=False),
        sa.Column("prerequisite_id", sa.String(36), nullable=False),
        sa.PrimaryKeyConstraint(
            "node_id", "prerequisite_id", name="pk_knowledge_node_prerequisites"
        ),
        sa.ForeignKeyConstraint(
            ["node_id"],
            ["knowledge_nodes.id"],
            name="fk_knowledge_node_prerequisites_node_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["prerequisite_id"],
            ["knowledge_nodes.id"],
            name="fk_knowledge_node_prerequisites_prerequisite_id",
            ondelete="CASCADE",
        ),
    )
    op.create_index(PREREQUISITE_NODE_INDEX, NODE_PREREQUISITES, ["node_id"], unique=False)
    op.create_index(
        PREREQUISITE_SOURCE_INDEX, NODE_PREREQUISITES, ["prerequisite_id"], unique=False
    )


def downgrade() -> None:
    """按依赖逆序删除关系表、节点与章节。"""
    op.drop_index(PREREQUISITE_SOURCE_INDEX, table_name=NODE_PREREQUISITES)
    op.drop_index(PREREQUISITE_NODE_INDEX, table_name=NODE_PREREQUISITES)
    op.drop_table(NODE_PREREQUISITES)
    op.drop_index(NODE_RESOURCE_RESOURCE_INDEX, table_name=NODE_RESOURCES)
    op.drop_index(NODE_RESOURCE_NODE_INDEX, table_name=NODE_RESOURCES)
    op.drop_table(NODE_RESOURCES)
    op.drop_index(NODE_CHAPTER_INDEX, table_name=NODES)
    op.drop_table(NODES)
    op.drop_index(CHAPTER_PROJECT_INDEX, table_name=CHAPTERS)
    op.drop_index(CHAPTER_USER_INDEX, table_name=CHAPTERS)
    op.drop_table(CHAPTERS)
