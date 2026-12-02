"""学习任务的持久化模型。

对应 openspec/changes/task-domain/design.md D1 / D2 / D3：

* 任务**必须**归属一个学习项目（`project_id` 非空 + 外键），这是与资源的刻意区别——
  资源可以独立存在，任务是一次学习行动，脱离项目就没有语境；
* 归属账号 `user_id` 与既有业务表同构，由服务端填充；
* `status` 只有三种；`completed_at` 由服务端在状态流转时维护，不接收客户端传入。
"""

from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import Date, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

__all__ = ["TASK_PRIORITIES", "TASK_STATUSES", "TaskRow"]

#: 任务状态。与前端 `TaskStatus` 一一对应。
TASK_STATUSES: tuple[str, ...] = ("todo", "in-progress", "done")

#: 优先级。与前端 `LearningTask['priority']` 一一对应。
TASK_PRIORITIES: tuple[str, ...] = ("low", "normal", "high")


class TaskRow(Base):
    """`tasks` 表的一行。"""

    __tablename__ = "tasks"
    __table_args__ = (
        Index("ix_tasks_user_id", "user_id"),
        Index("ix_tasks_project_id", "project_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    #: 归属账号，由服务端从身份解析填充。
    user_id: Mapped[str] = mapped_column(String(100), nullable=False)
    #: 所属学习项目。必填：任务脱离项目没有学习语境。
    project_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("learning_projects.id", name="fk_tasks_project_id", ondelete="CASCADE"),
        nullable=False,
    )

    title: Mapped[str] = mapped_column(String(200), nullable=False)
    detail: Mapped[str] = mapped_column(Text, nullable=False, default="")
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="todo")
    priority: Mapped[str] = mapped_column(String(10), nullable=False, default="normal")
    #: 截止日期（业务上是"日期"，不是时刻）。
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    estimated_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    #: 完成时间：切到 done 时写入，重新打开时清空。
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
