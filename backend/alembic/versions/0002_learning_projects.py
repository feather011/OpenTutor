"""业务表迁移：创建 `learning_projects`。

设计依据（design.md D7 / D8）：

* 第一阶段只有这一张业务表；资源、知识节点、任务、评估、证据的表不在这里创建；
* 表上没有关系 id 列表列——关系是派生值，不是存储列；
* `user_id` 非空，并建索引：所有查询都带用户过滤，这条索引是列表与详情的主路径。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002_learning_projects"
down_revision: str | None = "0001_baseline"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE_NAME = "learning_projects"
USER_ID_INDEX = "ix_learning_projects_user_id"


def upgrade() -> None:
    """创建 `learning_projects` 表与归属用户索引。"""
    op.create_table(
        TABLE_NAME,
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("goal", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("subject", sa.String(200), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("user_id", sa.String(100), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_learning_projects"),
    )
    op.create_index(USER_ID_INDEX, TABLE_NAME, ["user_id"], unique=False)


def downgrade() -> None:
    """删除 `learning_projects` 表与索引。"""
    op.drop_index(USER_ID_INDEX, table_name=TABLE_NAME)
    op.drop_table(TABLE_NAME)
