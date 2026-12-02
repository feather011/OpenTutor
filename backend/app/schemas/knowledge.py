"""知识结构的 HTTP 契约。

字段名与前端 `KnowledgeChapter` / `KnowledgeNode` 一一对应（camelCase）。

两点约定：

1. **`mastery` 只在有评估证据时出现**：掌握度由已完成评估推导（见
   `app/domain/evidence.py`）。没有证据时**不返回该字段**，前端如实显示「未评估」，
   而不是补一个 `not-started`。
2. **两类关系在更新里"提供即全量替换"**：`resourceIds` / `prerequisiteIds`
   提供空数组表示解除全部关联，不提供表示不改（与资源的 `projectIds` 同一语义）。
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal

from pydantic import Field, PlainSerializer

from app.core.time import to_iso
from app.schemas.base import Schema

__all__ = [
    "ChapterCreateRequest",
    "ChapterResponse",
    "ChapterUpdateRequest",
    "KnowledgeNodeCreateRequest",
    "KnowledgeNodeResponse",
    "KnowledgeNodeUpdateRequest",
    "MasteryEvidenceResponse",
    "MasteryResponse",
]

IsoDatetime = Annotated[
    datetime,
    PlainSerializer(to_iso, return_type=str, when_used="json"),
]


class ChapterCreateRequest(Schema):
    """创建章节。`projectId` 与 `title` 必填；`position` 省略时排在末尾。"""

    project_id: str
    title: str
    description: str = ""
    position: int | None = None


class ChapterUpdateRequest(Schema):
    """更新章节。`projectId` 不可修改（显式提供会被拒绝）。"""

    project_id: str | None = None
    title: str | None = None
    description: str | None = None
    position: int | None = None


class ChapterResponse(Schema):
    """章节响应。`nodeIds` 是派生值。"""

    id: str
    project_id: str
    title: str
    description: str
    position: int
    node_ids: list[str]
    created_at: IsoDatetime
    updated_at: IsoDatetime


class KnowledgeNodeCreateRequest(Schema):
    """创建知识点。`chapterId` 与 `title` 必填。"""

    chapter_id: str
    title: str
    objective: str = ""
    position: int | None = None
    prerequisite_ids: list[str] = Field(default_factory=list)
    resource_ids: list[str] = Field(default_factory=list)


class KnowledgeNodeUpdateRequest(Schema):
    """更新知识点。

    两类关系提供即全量替换；`chapterId` 只允许在同一项目内移动；
    显式传 `projectId` 一律拒绝（归属由章节决定，不能单独改写）。
    """

    project_id: str | None = None
    chapter_id: str | None = None
    title: str | None = None
    objective: str | None = None
    position: int | None = None
    prerequisite_ids: list[str] | None = None
    resource_ids: list[str] | None = None


class MasteryEvidenceResponse(Schema):
    """一条可追溯的学习证据（来自某次已完成评估）。"""

    basis: Literal["recorded", "mock"]
    source: str
    note: str
    assessment_id: str
    occurred_at: IsoDatetime


class MasteryResponse(Schema):
    """由已完成评估推导的掌握状态。

    只有存在证据时才会出现在节点响应里；**没有证据就没有这个字段**，
    界面显示「未评估」，而不是 0% 或「未开始」。
    """

    level: Literal["learning", "familiar", "mastered"]
    percent: int
    basis: Literal["recorded", "mock"]
    evidence: list[MasteryEvidenceResponse]


class KnowledgeNodeResponse(Schema):
    """知识点响应。`mastery` 只在有评估证据时出现。"""

    id: str
    chapter_id: str
    project_id: str
    title: str
    objective: str
    position: int
    prerequisite_ids: list[str]
    resource_ids: list[str]
    created_at: IsoDatetime
    updated_at: IsoDatetime
    mastery: MasteryResponse | None = None
