"""资源 ↔ 学习项目的多对多关联。

对应 openspec/changes/resource-domain/design.md D1 / D3：

* 关系的**权威侧**在这张表，资源的 `projectIds` 与项目的 `resourceIds`
  都是从这里派生出来的镜像；
* 复合主键天然阻止重复关联；两侧外键级联删除，删资源或删项目都会清理关联行；
* SQLite 默认不开启外键约束，因此业务层删除时仍显式删除关联行（D3 的风险说明）。
"""

from __future__ import annotations

from sqlalchemy import ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

__all__ = ["ResourceProjectRow"]


class ResourceProjectRow(Base):
    """`resource_projects` 表的一行。"""

    __tablename__ = "resource_projects"
    __table_args__ = (
        Index("ix_resource_projects_project_id", "project_id"),
        Index("ix_resource_projects_resource_id", "resource_id"),
    )

    resource_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("resources.id", name="fk_resource_projects_resource_id", ondelete="CASCADE"),
        primary_key=True,
    )
    project_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "learning_projects.id", name="fk_resource_projects_project_id", ondelete="CASCADE"
        ),
        primary_key=True,
    )
