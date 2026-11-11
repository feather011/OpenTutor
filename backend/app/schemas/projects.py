"""学习项目的 HTTP 契约。

字段名与前端领域类型 `frontend/src/domain/learning.ts` 的 `LearningProject`
一一对应（camelCase），响应体可以直接当成 `LearningProject` 使用。

两处与前端类型的关系需要说明：

1. **多一个 `relationsAvailability` 对象**。前端的 `LearningProject` 目前只有
   五类关系 id 列表，没有说明这些列表"是不是可信"。本阶段关系表尚未建立，
   列表恒为空——如果不额外区分，调用方会把"暂时查不到"读成"确实没有关系"。
   `relationsAvailability` 逐类给出 `available` / `unavailable`，
   让"确实为空"与"尚未持久化"可以被区分。第 4 组接入前端时，
   需要在前端领域类型上补上这个字段。
2. **时间格式**统一为 `2026-11-10T08:30:00.000Z`，与前端 Mock 用的
   `Date#toISOString()` 完全一致。

请求体：只有 `name` 必填，其余字段使用默认值（决策 C1）。
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, PlainSerializer

from app.core.time import to_iso
from app.domain.project_relations import RelationAvailability
from app.domain.projects import ProgressBasis, ProjectStatus

__all__ = [
    "ProjectCreateRequest",
    "ProjectProgressSchema",
    "ProjectResponse",
    "ProjectUpdateRequest",
]

#: 时间字段统一序列化成 ISO 8601 字符串。
IsoDatetime = Annotated[
    datetime,
    PlainSerializer(to_iso, return_type=str, when_used="json"),
]


def _to_camel(name: str) -> str:
    """snake_case → camelCase。"""
    head, *rest = name.split("_")
    return head + "".join(part.capitalize() for part in rest)


class _Schema(BaseModel):
    """camelCase 契约基类。"""

    model_config = ConfigDict(alias_generator=_to_camel, populate_by_name=True)


class ProjectProgressSchema(_Schema):
    """进度摘要，对应前端的 `ProgressSummary`。"""

    percent: int
    basis: ProgressBasis
    updated_at: IsoDatetime
    evidence_count: int
    summary: str


class ProjectResponse(_Schema):
    """学习项目，对应前端的 `LearningProject`。

    五个关系 id 列表是派生值（不是项目表上的存储列）。
    """

    id: str
    name: str
    goal: str
    description: str
    subject: str
    status: ProjectStatus
    created_at: IsoDatetime
    updated_at: IsoDatetime
    progress: ProjectProgressSchema
    resource_ids: list[str]
    knowledge_node_ids: list[str]
    task_ids: list[str]
    assessment_ids: list[str]
    mentor_session_ids: list[str]
    #: 逐类关系的可查询状态：`available` 表示空列表就是确实没有关系，
    #: `unavailable` 表示关系尚未持久化、空列表不代表没有关系。
    relations_availability: dict[str, RelationAvailability]


class ProjectCreateRequest(_Schema):
    """创建请求。

    只有 `name` 必填；其余字段使用默认值（决策 C1）。
    """

    name: str = Field(min_length=1, max_length=200)
    goal: str = ""
    description: str = ""
    subject: str = Field(default="", max_length=200)
    status: ProjectStatus = ProjectStatus.ACTIVE


class ProjectUpdateRequest(_Schema):
    """更新请求。

    所有字段可选：不提供的字段保持原值。显式传 `null` 等同于"不提供"。
    """

    name: str | None = Field(default=None, max_length=200)
    goal: str | None = None
    description: str | None = None
    subject: str | None = Field(default=None, max_length=200)
    status: ProjectStatus | None = None
