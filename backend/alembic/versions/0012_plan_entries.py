"""业务表迁移：创建 `plan_entries`。

对应 openspec/changes/study-plan 的 design.md D1：

* 一条记录 = 一个任务安排到某一天；
* `(user_id, task_id)` 唯一，重复安排由数据库兜底；
* `task_id` 外键指向 `tasks.id`，SQLite 不启用级联，业务层显式清理。

本迁移**不改动**任何既有表。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012_plan_entries"
down_revision: str | None = "0011_activities"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE_NAME = "plan_entries"
USER_INDEX = "ix_plan_entries_user_id"
DATE_INDEX = "ix_plan_entries_planned_date"
UNIQUE_TASK = "uq_plan_entries_user_task"


def upgrade() -> None:
    """创建安排表、唯一约束与两条索引。"""
    op.create_table(
        TABLE_NAME,
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("user_id", sa.String(100), nullable=False),
        sa.Column("task_id", sa.String(36), nullable=False),
        sa.Column("planned_date", sa.Date(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_plan_entries"),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["tasks.id"],
            name="fk_plan_entries_task_id",
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint("user_id", "task_id", name=UNIQUE_TASK),
    )
    op.create_index(USER_INDEX, TABLE_NAME, ["user_id"], unique=False)
    op.create_index(DATE_INDEX, TABLE_NAME, ["planned_date"], unique=False)


def downgrade() -> None:
    """删除安排表与索引。"""
    op.drop_index(DATE_INDEX, table_name=TABLE_NAME)
    op.drop_index(USER_INDEX, table_name=TABLE_NAME)
    op.drop_table(TABLE_NAME)
