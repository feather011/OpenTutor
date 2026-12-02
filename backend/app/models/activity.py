"""学习活动的持久化模型。

对应 openspec/changes/activity-domain 的 design.md D1：

* 活动由成功的业务写入在**同一事务**里产生，不是用户手动创建的数据；
* `project_id` **有意不加外键**：项目删除后历史活动仍要可读；
* `project_name` 是发生时的快照，展示不依赖已删除的项目行；
* `kind` 只做图标/标签分类，具体动作写在 `title` / `detail` 里。
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import DateTime, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

__all__ = ["ACTIVITY_KINDS", "ActivityRow"]

#: 活动分类。只用于图标与标签，枚举值不随具体动作膨胀。
ACTIVITY_KINDS: tuple[str, ...] = (
    "project",
    "resource",
    "task",
    "knowledge",
    "assessment",
)


class ActivityRow(Base):
    """`activities` 表的一行。"""

    __tablename__ = "activities"
    __table_args__ = (
        Index("ix_activities_user_id", "user_id"),
        Index("ix_activities_project_id", "project_id"),
        Index("ix_activities_occurred_at", "occurred_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    #: 归属用户，由服务端从身份解析填充。
    user_id: Mapped[str] = mapped_column(String(100), nullable=False)
    #: 所属项目。**不加外键**：项目删除后活动必须保留。
    project_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    #: 发生时的项目名快照；项目删除后用它展示。
    project_name: Mapped[str] = mapped_column(String(200), nullable=False, default="")

    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    detail: Mapped[str] = mapped_column(Text, nullable=False, default="")
    outcome: Mapped[str | None] = mapped_column(String(200), nullable=True)
    #: 被操作对象的 id；不参与展示解析，对象删除后也不影响。
    related_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
