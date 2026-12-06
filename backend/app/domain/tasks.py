"""学习任务的业务规则。

对应 openspec/changes/task-domain/design.md D1–D3：

* 任务**必须**归属一个学习项目，且该项目必须属于当前账号（越权一律 404）；
* 状态只有三种；切到 `done` 写 `completed_at`，从 `done` 切回其它状态清空它；
* 所有读写都带 `user_id` 条件，跨账号不可见。

路由层只做 HTTP 形状，业务规则都在这里。
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime

from sqlalchemy import case, delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import InvalidInput, ResourceNotFound
from app.core.time import ensure_utc, next_updated_at, utc_now
from app.domain.activities import record_activity
from app.domain.plan import delete_plan_entries_for_tasks
from app.models.learning_project import LearningProjectRow
from app.models.task import TASK_PRIORITIES, TASK_STATUSES, TaskRow

__all__ = [
    "TASK_PRIORITIES",
    "TASK_STATUSES",
    "Task",
    "TaskDraft",
    "TaskPatch",
    "TaskService",
    "delete_tasks_for_project",
]

#: 状态的中文标签（活动描述用）。
_STATUS_LABELS = {"todo": "待开始", "in-progress": "进行中", "done": "已完成"}

TITLE_MAX_LENGTH = 200
DETAIL_MAX_LENGTH = 20_000
ESTIMATED_MINUTES_MAX = 100_000


@dataclass(frozen=True)
class Task:
    """一个学习任务。"""

    id: str
    user_id: str
    project_id: str
    title: str
    detail: str
    status: str
    priority: str
    due_date: date | None
    estimated_minutes: int
    created_at: datetime
    updated_at: datetime
    completed_at: datetime | None


@dataclass(frozen=True)
class TaskDraft:
    """创建任务的输入。项目与标题必填。"""

    project_id: str
    title: str
    detail: str = ""
    status: str = "todo"
    priority: str = "normal"
    due_date: date | None = None
    estimated_minutes: int = 0


@dataclass(frozen=True)
class TaskPatch:
    """更新任务的输入。`None` 表示不修改。

    `due_date` 特殊：日期本身可以是 `None`（表示没有截止日期），所以用
    `due_date_set` 区分「不提供」与「显式清空」。
    """

    title: str | None = None
    detail: str | None = None
    status: str | None = None
    priority: str | None = None
    due_date: date | None = None
    due_date_set: bool = False
    estimated_minutes: int | None = None


def _require_title(value: str) -> str:
    text = value.strip()
    if not text:
        raise InvalidInput("任务标题不能为空")
    if len(text) > TITLE_MAX_LENGTH:
        raise InvalidInput(f"任务标题不能超过 {TITLE_MAX_LENGTH} 个字符")
    return text


def _optional_detail(value: str, *, max_length: int = DETAIL_MAX_LENGTH) -> str:
    if len(value) > max_length:
        raise InvalidInput(f"任务描述不能超过 {max_length} 个字符")
    return value


def _require_status(value: str) -> str:
    normalized = value.strip().lower()
    if normalized not in TASK_STATUSES:
        raise InvalidInput(f"任务状态只能是 {' / '.join(TASK_STATUSES)}")
    return normalized


def _require_priority(value: str) -> str:
    normalized = value.strip().lower()
    if normalized not in TASK_PRIORITIES:
        raise InvalidInput(f"任务优先级只能是 {' / '.join(TASK_PRIORITIES)}")
    return normalized


def _require_estimated_minutes(value: int) -> int:
    if value < 0:
        raise InvalidInput("预计投入时长不能是负数")
    if value > ESTIMATED_MINUTES_MAX:
        raise InvalidInput(f"预计投入时长不能超过 {ESTIMATED_MINUTES_MAX} 分钟")
    return value


class TaskService:
    """任务 CRUD 与状态流转。"""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list(
        self,
        user_id: str,
        *,
        project_id: str | None = None,
        status: str | None = None,
    ) -> list[Task]:
        """列出当前账号的任务。

        顺序：未完成在前 → 截止日期升序（没有截止日期的排在有日期的后面）→ 创建时间倒序。
        """
        statement = select(TaskRow).where(TaskRow.user_id == user_id)
        if project_id:
            statement = statement.where(TaskRow.project_id == project_id)
        if status:
            statement = statement.where(TaskRow.status == _require_status(status))

        statement = statement.order_by(
            case((TaskRow.status == "done", 1), else_=0),
            TaskRow.due_date.is_(None),
            TaskRow.due_date,
            TaskRow.created_at.desc(),
        )
        rows = list((await self._session.scalars(statement)).all())
        return [self._to_task(row) for row in rows]

    async def get(self, user_id: str, task_id: str) -> Task:
        """取单个任务；不存在或不属于当前用户时抛 `ResourceNotFound`。"""
        return self._to_task(await self._find_row(user_id, task_id))

    async def create(self, user_id: str, draft: TaskDraft) -> Task:
        """创建任务并在公开入口提交一次。"""
        task = await self.create_without_commit(user_id, draft)
        await self._session.commit()
        return task

    async def create_without_commit(self, user_id: str, draft: TaskDraft) -> Task:
        """在调用方事务中创建任务；调用方负责 commit/rollback，本方法只 flush。"""
        title = _require_title(draft.title)
        await self._assert_project_owned(user_id, draft.project_id)

        now = utc_now()
        status = _require_status(draft.status)
        row = TaskRow(
            user_id=user_id,
            project_id=draft.project_id,
            title=title,
            detail=_optional_detail(draft.detail),
            status=status,
            priority=_require_priority(draft.priority),
            due_date=draft.due_date,
            estimated_minutes=_require_estimated_minutes(draft.estimated_minutes),
            created_at=now,
            updated_at=now,
            completed_at=now if status == "done" else None,
        )
        self._session.add(row)
        await record_activity(
            self._session,
            user_id=user_id,
            kind="task",
            title=f"创建了任务「{row.title}」",
            detail=f"状态：{_STATUS_LABELS.get(status, status)}",
            project_id=row.project_id,
            related_id=row.id,
        )
        await self._session.flush()
        return self._to_task(row)

    async def update(self, user_id: str, task_id: str, patch: TaskPatch) -> Task:
        """更新任务。

        `project_id` 不可修改：任务在项目之间搬家是另一个产品问题。
        """
        row = await self._find_row(user_id, task_id)
        before = (
            row.title,
            row.detail,
            row.priority,
            row.estimated_minutes,
            row.due_date,
            row.status,
        )

        if patch.title is not None:
            row.title = _require_title(patch.title)
        if patch.detail is not None:
            row.detail = _optional_detail(patch.detail)
        if patch.priority is not None:
            row.priority = _require_priority(patch.priority)
        if patch.estimated_minutes is not None:
            row.estimated_minutes = _require_estimated_minutes(patch.estimated_minutes)
        if patch.due_date_set:
            row.due_date = patch.due_date
        if patch.status is not None:
            row.status = _require_status(patch.status)
            row.completed_at = self._completed_at_for(row, row.status)

        row.updated_at = next_updated_at(row.updated_at)
        after = (
            row.title,
            row.detail,
            row.priority,
            row.estimated_minutes,
            row.due_date,
            row.status,
        )
        if before != after:
            await self._record_update(user_id, row, before[5], after[5])
        await self._session.commit()
        return self._to_task(row)

    async def delete(self, user_id: str, task_id: str) -> None:
        """硬删除任务。"""
        row = await self._find_row(user_id, task_id)
        await record_activity(
            self._session,
            user_id=user_id,
            kind="task",
            title=f"删除了任务「{row.title}」",
            detail="任务已从项目中移除",
            project_id=row.project_id,
            related_id=row.id,
        )
        # 计划条目只存任务引用：删任务时在同一事务里清理，避免悬空安排。
        await delete_plan_entries_for_tasks(self._session, [row.id])
        await self._session.delete(row)
        await self._session.commit()

    async def _record_update(
        self, user_id: str, row: TaskRow, previous_status: str, new_status: str
    ) -> None:
        """按变化的内容写一条活动：完成 / 重新打开 / 其它状态变更 / 普通编辑。"""
        if previous_status != new_status:
            if new_status == "done":
                title = f"完成了任务「{row.title}」"
                detail = "任务已标记为完成"
            elif previous_status == "done":
                title = f"重新打开了任务「{row.title}」"
                detail = "任务回到未完成状态"
            else:
                title = (
                    f"任务「{row.title}」状态改为「{_STATUS_LABELS.get(new_status, new_status)}」"
                )
                detail = (
                    f"从「{_STATUS_LABELS.get(previous_status, previous_status)}」"
                    f"改为「{_STATUS_LABELS.get(new_status, new_status)}」"
                )
        else:
            title = f"更新了任务「{row.title}」"
            detail = "任务信息已更新"
        await record_activity(
            self._session,
            user_id=user_id,
            kind="task",
            title=title,
            detail=detail,
            project_id=row.project_id,
            related_id=row.id,
        )

    # ------------------------------------------------------------------ 内部

    @staticmethod
    def _completed_at_for(row: TaskRow, new_status: str) -> datetime | None:
        """状态流转时的完成时间：完成写当前时间，重新打开清空，状态不变则保持原值。"""
        if new_status == "done":
            if row.completed_at is not None:
                return row.completed_at
            return utc_now()
        return None

    async def _find_row(self, user_id: str, task_id: str) -> TaskRow:
        result = await self._session.execute(
            select(TaskRow).where(TaskRow.id == task_id, TaskRow.user_id == user_id)
        )
        row = result.scalar_one_or_none()
        if row is None:
            raise ResourceNotFound("任务不存在")
        return row

    async def _assert_project_owned(self, user_id: str, project_id: str) -> None:
        found = await self._session.scalar(
            select(LearningProjectRow.id).where(
                LearningProjectRow.id == project_id,
                LearningProjectRow.user_id == user_id,
            )
        )
        if found is None:
            raise ResourceNotFound("学习项目不存在")

    @staticmethod
    def _to_task(row: TaskRow) -> Task:
        return Task(
            id=row.id,
            user_id=row.user_id,
            project_id=row.project_id,
            title=row.title,
            detail=row.detail,
            status=row.status,
            priority=row.priority,
            due_date=row.due_date,
            estimated_minutes=row.estimated_minutes,
            created_at=ensure_utc(row.created_at),
            updated_at=ensure_utc(row.updated_at),
            completed_at=ensure_utc(row.completed_at) if row.completed_at is not None else None,
        )


async def delete_tasks_for_project(session: AsyncSession, project_id: str) -> int:
    """删除某个项目下的全部任务，返回删除行数。

    供项目删除流程调用：SQLite 默认不启用外键约束，不能依赖 `ON DELETE CASCADE`。
    """
    task_ids = list(
        (await session.scalars(select(TaskRow.id).where(TaskRow.project_id == project_id))).all()
    )
    await delete_plan_entries_for_tasks(session, task_ids)
    result = await session.execute(delete(TaskRow).where(TaskRow.project_id == project_id))
    # DML 返回带 `rowcount` 的 CursorResult；基类 `Result` 类型上没有这个属性。
    return int(getattr(result, "rowcount", 0) or 0)
