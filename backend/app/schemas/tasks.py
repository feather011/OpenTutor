"""学习任务的 HTTP 契约。

字段名与前端 `LearningTask` 类型一一对应（camelCase）。

`dueDate` 是**日期**（`YYYY-MM-DD`），不是时刻；`completedAt` 由服务端维护，
请求体里不接受该字段。

更新请求不设枚举约束：`status` / `priority` 的合法取值由领域层校验并给出统一中文提示，
而不是让 pydantic 抛英文的 `Input should be ...`。
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import PlainSerializer

from app.core.time import to_iso
from app.schemas.base import Schema

__all__ = ["TaskCreateRequest", "TaskResponse", "TaskUpdateRequest"]

IsoDatetime = Annotated[
    datetime,
    PlainSerializer(to_iso, return_type=str, when_used="json"),
]

TaskStatusName = Literal["todo", "in-progress", "done"]
TaskPriorityName = Literal["low", "normal", "high"]


class TaskCreateRequest(Schema):
    """创建任务。项目与标题必填。"""

    project_id: str
    title: str
    detail: str = ""
    status: str = "todo"
    priority: str = "normal"
    due_date: date | None = None
    estimated_minutes: int = 0


class TaskUpdateRequest(Schema):
    """更新任务。

    未提供的字段保持原值。`dueDate` 特殊：可以显式传 `null` 表示清空截止日期，
    因此领域层用「字段是否被提供」来区分。

    `project_id` **不在可更新字段之列**：它在这里声明，是为了在客户端误传时
    明确拒绝（422），而不是静默忽略后返回一个什么都没改的 200。
    """

    project_id: str | None = None
    title: str | None = None
    detail: str | None = None
    status: str | None = None
    priority: str | None = None
    due_date: date | None = None
    estimated_minutes: int | None = None


class TaskResponse(Schema):
    """任务的响应体。"""

    id: str
    project_id: str
    title: str
    detail: str
    status: TaskStatusName
    priority: TaskPriorityName
    due_date: date | None = None
    estimated_minutes: int
    created_at: IsoDatetime
    updated_at: IsoDatetime
    completed_at: IsoDatetime | None = None
