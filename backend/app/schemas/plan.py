"""学习计划的 HTTP 契约。

字段名与前端 `PlanEntry` / `PlanSummary` / `PlanTaskCandidate` 一一对应（camelCase）。

三点约定：

1. **安排只带任务引用与日期**：标题、状态、优先级、截止日期、预计时长由服务端
   联表派生，客户端不提交这些字段；
2. `completionRate` 为 `null` 表示"没有到期安排"，界面显示「—」，不是 0%；
3. 日期是 `YYYY-MM-DD`（不是时刻）。
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated

from pydantic import Field, PlainSerializer

from app.core.time import to_iso
from app.schemas.base import Schema

__all__ = [
    "PlanEntryCreateRequest",
    "PlanEntryResponse",
    "PlanEntryUpdateRequest",
    "PlanResponse",
    "PlanSummaryResponse",
    "PlanTaskResponse",
]

IsoDatetime = Annotated[
    datetime,
    PlainSerializer(to_iso, return_type=str, when_used="json"),
]


class PlanEntryCreateRequest(Schema):
    """安排任务。"""

    task_id: str
    planned_date: date


class PlanEntryUpdateRequest(Schema):
    """移动安排。只允许改日期，任务不可更换。"""

    planned_date: date


class PlanTaskResponse(Schema):
    """未安排候选任务。"""

    task_id: str
    project_id: str
    project_name: str
    title: str
    status: str
    priority: str
    due_date: date | None = None
    estimated_minutes: int


class PlanEntryResponse(Schema):
    """一条安排（含任务侧派生字段）。"""

    id: str
    task_id: str
    planned_date: date
    project_id: str
    project_name: str
    title: str
    status: str
    priority: str
    due_date: date | None = None
    estimated_minutes: int
    completed_at: IsoDatetime | None = None


class PlanReviewEntryResponse(Schema):
    """一条复习入口（题库条目 + 计划日期）。"""

    id: str
    bank_item_id: str
    project_id: str
    title: str
    planned_date: date
    attempt_count: int
    last_correct: bool | None = None


class PlanSummaryResponse(Schema):
    """执行摘要；`completionRate` 为 `null` 表示没有到期安排。"""

    as_of: date
    due_planned: int
    due_completed: int
    due_planned_minutes: int
    due_completed_minutes: int
    overdue: int
    future_planned: int
    completion_rate: int | None = None


class PlanResponse(Schema):
    """区间查询结果。"""

    entries: list[PlanEntryResponse]
    summary: PlanSummaryResponse
    unscheduled_tasks: list[PlanTaskResponse]
    review_entries: list[PlanReviewEntryResponse] = Field(default_factory=list)
