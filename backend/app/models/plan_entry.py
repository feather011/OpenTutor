"""学习计划安排的持久化模型。

对应 openspec/changes/study-plan 的 design.md D1：

* 一条 `plan_entries` = 一个任务被安排到某一天；
* **只存任务引用与日期**：标题、状态、优先级、截止日期、预计时长都在任务表；
* `(user_id, task_id)` 唯一——一个任务最多安排一次；
* 关联负责账号隔离，删除任务时由业务层显式清理（SQLite 不启用外键级联）。
"""

from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import Date, DateTime, ForeignKey, Index, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

__all__ = ["PlanEntryRow"]


class PlanEntryRow(Base):
    """`plan_entries` 表的一行。"""

    __tablename__ = "plan_entries"
    __table_args__ = (
        UniqueConstraint("user_id", "task_id", name="uq_plan_entries_user_task"),
        Index("ix_plan_entries_user_id", "user_id"),
        Index("ix_plan_entries_planned_date", "planned_date"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id: Mapped[str] = mapped_column(String(100), nullable=False)
    task_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("tasks.id", name="fk_plan_entries_task_id", ondelete="CASCADE"),
        nullable=False,
    )
    #: 安排到哪一天（日期，不是时刻）。
    planned_date: Mapped[date] = mapped_column(Date, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
