"""业务表迁移：创建 `resource_projects`。

对应 openspec/changes/resource-domain 的 design.md D1 / D3：

* 资源与项目是多对多；关系的权威侧在这张表；
* 复合主键阻止重复关联；
* 两侧外键级联删除，但 SQLite 默认不开启外键约束，业务层删除时仍会显式清理关联行。

本迁移**不改动** `learning_projects` 与 `resources` 的列、类型或索引。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007_resource_projects"
down_revision: str | None = "0006_resources"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE_NAME = "resource_projects"
PROJECT_ID_INDEX = "ix_resource_projects_project_id"
RESOURCE_ID_INDEX = "ix_resource_projects_resource_id"


def upgrade() -> None:
    """创建关联表、复合主键、两侧外键与查询索引。"""
    op.create_table(
        TABLE_NAME,
        sa.Column("resource_id", sa.String(36), nullable=False),
        sa.Column("project_id", sa.String(36), nullable=False),
        sa.PrimaryKeyConstraint("resource_id", "project_id", name="pk_resource_projects"),
        sa.ForeignKeyConstraint(
            ["resource_id"],
            ["resources.id"],
            name="fk_resource_projects_resource_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["learning_projects.id"],
            name="fk_resource_projects_project_id",
            ondelete="CASCADE",
        ),
    )
    op.create_index(RESOURCE_ID_INDEX, TABLE_NAME, ["resource_id"], unique=False)
    op.create_index(PROJECT_ID_INDEX, TABLE_NAME, ["project_id"], unique=False)


def downgrade() -> None:
    """删除关联表与索引。"""
    op.drop_index(PROJECT_ID_INDEX, table_name=TABLE_NAME)
    op.drop_index(RESOURCE_ID_INDEX, table_name=TABLE_NAME)
    op.drop_table(TABLE_NAME)
