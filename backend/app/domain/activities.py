"""学习活动的写入与查询。

对应 openspec/changes/activity-domain 的 design.md D2–D5：

* **写入点**：由业务服务在成功写入之后、提交之前调用 `record_activity()`，
  因此活动与业务变更在同一个事务里——业务失败则活动一起回滚；
* **不记录只读、失败与无变化的请求**：是否"真的发生变化"由业务服务判断，
  这里只负责写一条格式正确的记录；
* **项目被删除后活动保留**：`project_id` 没有外键，`project_name` 是快照；
* **用户隔离**：所有查询都带 `user_id`。

本模块只写活动表；唯一的跨领域读取是项目名快照（项目行还在时查一次名字），
不依赖其它业务服务的状态。
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import InvalidInput, ResourceNotFound
from app.core.time import ensure_utc, utc_now
from app.models.activity import ACTIVITY_KINDS, ActivityRow
from app.models.learning_project import LearningProjectRow

__all__ = [
    "ACTIVITY_KINDS",
    "DEFAULT_ACTIVITY_LIMIT",
    "MAX_ACTIVITY_LIMIT",
    "Activity",
    "ActivityService",
    "record_activity",
]

DEFAULT_ACTIVITY_LIMIT = 20
MAX_ACTIVITY_LIMIT = 100
TITLE_MAX_LENGTH = 200
DETAIL_MAX_LENGTH = 2_000


@dataclass(frozen=True)
class Activity:
    """一条学习活动。"""

    id: str
    user_id: str
    project_id: str | None
    project_name: str
    kind: str
    title: str
    detail: str
    outcome: str | None
    related_id: str | None
    occurred_at: datetime


def _require_text(value: str, field_name: str, max_length: int) -> str:
    text = value.strip()
    if not text:
        raise InvalidInput(f"{field_name}不能为空")
    if len(text) > max_length:
        raise InvalidInput(f"{field_name}不能超过 {max_length} 个字符")
    return text


async def record_activity(
    session: AsyncSession,
    *,
    user_id: str,
    kind: str,
    title: str,
    project_id: str | None = None,
    project_name: str | None = None,
    detail: str = "",
    outcome: str | None = None,
    related_id: str | None = None,
    occurred_at: datetime | None = None,
) -> None:
    """在**当前事务**里写入一条活动（不 commit）。

    参数:
        session: 业务服务正在使用的会话——活动必须与业务写入同生共死。
        project_id: 所属项目；项目删除事件也要传，用于历史归属。
        project_name: 项目名快照。省略时从项目表查；查不到就用空串
            （调用方通常已经知道名字，删除项目时应显式传入）。
    """
    if kind not in ACTIVITY_KINDS:
        raise InvalidInput(f"活动类型只能是 {' / '.join(ACTIVITY_KINDS)}")
    # 标题/说明只**截断**，不拒绝：它们由服务端拼接，不能让一条过长的事件标题
    # 反向把一次成功的业务写入回滚掉（活动与业务同一个事务）。
    title_text = title.strip()
    if not title_text:
        raise InvalidInput("活动标题不能为空")
    normalized_title = title_text[:TITLE_MAX_LENGTH]
    normalized_detail = detail.strip()[:DETAIL_MAX_LENGTH]

    snapshot = (project_name or "").strip()
    if project_id and not snapshot:
        found = await session.scalar(
            select(LearningProjectRow.name).where(
                LearningProjectRow.id == project_id,
                LearningProjectRow.user_id == user_id,
            )
        )
        snapshot = found or ""

    session.add(
        ActivityRow(
            user_id=user_id,
            project_id=project_id,
            project_name=snapshot[:TITLE_MAX_LENGTH],
            kind=kind,
            title=normalized_title,
            detail=normalized_detail,
            outcome=(outcome.strip()[:TITLE_MAX_LENGTH] if outcome else None),
            related_id=related_id,
            occurred_at=occurred_at or utc_now(),
        )
    )


class ActivityService:
    """活动的读取与回收。"""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list(
        self,
        user_id: str,
        *,
        project_id: str | None = None,
        limit: int | None = None,
    ) -> list[Activity]:
        """列出当前账号的活动，按发生时间倒序。"""
        resolved_limit = DEFAULT_ACTIVITY_LIMIT if limit is None else limit
        if resolved_limit < 1 or resolved_limit > MAX_ACTIVITY_LIMIT:
            raise InvalidInput(f"limit 必须在 1–{MAX_ACTIVITY_LIMIT} 之间")

        statement = select(ActivityRow).where(ActivityRow.user_id == user_id)
        if project_id:
            statement = statement.where(ActivityRow.project_id == project_id)
        statement = statement.order_by(ActivityRow.occurred_at.desc(), ActivityRow.id.desc()).limit(
            resolved_limit
        )

        rows = list((await self._session.scalars(statement)).all())
        return [self._to_activity(row) for row in rows]

    async def delete(self, user_id: str, activity_id: str) -> None:
        """删除自己的一条历史活动。

        只用于回收误记 / 测试数据：活动本身没有编辑入口，也不该被业务删除过程连带删除。
        """
        row = await self._session.scalar(
            select(ActivityRow).where(
                ActivityRow.id == activity_id,
                ActivityRow.user_id == user_id,
            )
        )
        if row is None:
            raise ResourceNotFound("活动不存在")
        await self._session.delete(row)
        await self._session.commit()

    @staticmethod
    def _to_activity(row: ActivityRow) -> Activity:
        return Activity(
            id=row.id,
            user_id=row.user_id,
            project_id=row.project_id,
            project_name=row.project_name,
            kind=row.kind,
            title=row.title,
            detail=row.detail,
            outcome=row.outcome,
            related_id=row.related_id,
            occurred_at=ensure_utc(row.occurred_at),
        )
