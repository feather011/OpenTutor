"""业务表迁移：创建 `activities`。

对应 openspec/changes/activity-domain 的 design.md D1：

* 活动由业务写入在同一事务里产生；
* `project_id` **不加外键**——项目删除后历史活动仍要可读；
* 项目名快照用于删除后的展示。

本迁移**不改动**任何既有表。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011_activities"
down_revision: str | None = "0010_assessments"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE_NAME = "activities"
USER_INDEX = "ix_activities_user_id"
PROJECT_INDEX = "ix_activities_project_id"
OCCURRED_INDEX = "ix_activities_occurred_at"


def upgrade() -> None:
    """创建活动表与三条查询索引。"""
    op.create_table(
        TABLE_NAME,
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("user_id", sa.String(100), nullable=False),
        sa.Column("project_id", sa.String(36), nullable=True),
        sa.Column("project_name", sa.String(200), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("detail", sa.Text(), nullable=False),
        sa.Column("outcome", sa.String(200), nullable=True),
        sa.Column("related_id", sa.String(36), nullable=True),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_activities"),
    )
    op.create_index(USER_INDEX, TABLE_NAME, ["user_id"], unique=False)
    op.create_index(PROJECT_INDEX, TABLE_NAME, ["project_id"], unique=False)
    op.create_index(OCCURRED_INDEX, TABLE_NAME, ["occurred_at"], unique=False)


def downgrade() -> None:
    """删除活动表与索引。"""
    op.drop_index(OCCURRED_INDEX, table_name=TABLE_NAME)
    op.drop_index(PROJECT_INDEX, table_name=TABLE_NAME)
    op.drop_index(USER_INDEX, table_name=TABLE_NAME)
    op.drop_table(TABLE_NAME)
