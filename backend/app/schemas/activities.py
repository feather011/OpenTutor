"""学习活动的 HTTP 契约。

活动是**只读视图 + 回收接口**：没有创建端点（活动只能由业务操作产生），
也没有编辑端点。`projectName` 是发生时的快照，项目删除后仍可展示。
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal

from pydantic import PlainSerializer

from app.core.time import to_iso
from app.schemas.base import Schema

__all__ = ["ActivityResponse"]

IsoDatetime = Annotated[
    datetime,
    PlainSerializer(to_iso, return_type=str, when_used="json"),
]

ActivityKindName = Literal["project", "resource", "task", "knowledge", "assessment"]


class ActivityResponse(Schema):
    """一条学习活动。"""

    id: str
    project_id: str | None = None
    project_name: str
    kind: ActivityKindName
    title: str
    detail: str
    outcome: str | None = None
    related_id: str | None = None
    occurred_at: IsoDatetime
