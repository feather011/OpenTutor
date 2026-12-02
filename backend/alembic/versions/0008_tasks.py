"""业务表迁移：创建 `tasks`。

对应 openspec/changes/task-domain 的 design.md D1 / D2：

* 任务必须归属学习项目（`project_id` 非空 + 外键）；
* 归属账号与既有业务表同构；
* `completed_at` 由服务端维护，列可为空。

本迁移**不改动** `learning_projects` 与 `resources` 的任何列、类型或索引。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0008_tasks"
down_revision: str | None = "0007_resource_projects"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE_NAME = "tasks"
USER_ID_INDEX = "ix_tasks_user_id"
PROJECT_ID_INDEX = "ix_tasks_project_id"


def upgrade() -> None:
    """创建 `tasks` 表、两条查询索引与外键。"""
    op.create_table(
        TABLE_NAME,
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("user_id", sa.String(100), nullable=False),
        sa.Column("project_id", sa.String(36), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("detail", sa.Text(), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("priority", sa.String(10), nullable=False),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column("estimated_minutes", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_tasks"),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["learning_projects.id"],
            name="fk_tasks_project_id",
            ondelete="CASCADE",
        ),
    )
    op.create_index(USER_ID_INDEX, TABLE_NAME, ["user_id"], unique=False)
    op.create_index(PROJECT_ID_INDEX, TABLE_NAME, ["project_id"], unique=False)


def downgrade() -> None:
    """删除 `tasks` 表与索引。"""
    op.drop_index(PROJECT_ID_INDEX, table_name=TABLE_NAME)
    op.drop_index(USER_ID_INDEX, table_name=TABLE_NAME)
    op.drop_table(TABLE_NAME)
