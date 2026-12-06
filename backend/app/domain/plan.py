"""学习计划的业务规则。

对应 openspec/changes/study-plan 的 design.md D1–D5：

* 一个账号一份**隐式计划**：一张 `plan_entries`，一条记录 = 一条任务安排到某一天；
* 计划**不存**任务的标题、状态、优先级、截止日期、预计时长——这些都读任务侧；
* 一个任务最多安排一次（数据库唯一约束），重复安排映射为 409；
* 摘要只统计**已到日期**的安排，分母为 0 时完成率为 `None`（界面显示「—」）；
* 删除任务 / 项目时由业务层显式清理安排（SQLite 不启用外键级联）。

路由层只做 HTTP 形状，业务规则都在这里。
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from typing import Any

from sqlalchemy import Select, case, delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import Conflict, InvalidInput, ResourceNotFound
from app.core.time import ensure_utc, next_updated_at, utc_now
from app.domain.percentages import percent_half_up
from app.domain.question_bank import QuestionBankService, ReviewView
from app.models.learning_project import LearningProjectRow
from app.models.plan_entry import PlanEntryRow
from app.models.task import TaskRow

__all__ = [
    "MAX_PLAN_RANGE_DAYS",
    "PlanEntry",
    "PlanService",
    "PlanSummary",
    "PlanTask",
    "PlanView",
    "delete_plan_entries_for_tasks",
]

#: 一次查询最多覆盖 62 天（两个月），避免无界查询。
MAX_PLAN_RANGE_DAYS = 62


@dataclass(frozen=True)
class PlanTask:
    """计划里展示的任务快照（读取时从任务表派生，不落库）。"""

    id: str
    project_id: str
    project_name: str
    title: str
    status: str
    priority: str
    due_date: date | None
    estimated_minutes: int
    completed_at: datetime | None


@dataclass(frozen=True)
class PlanEntry:
    """一条安排。"""

    id: str
    task_id: str
    planned_date: date
    created_at: datetime
    updated_at: datetime
    task: PlanTask


@dataclass(frozen=True)
class PlanSummary:
    """执行摘要（口径见 design D5）。"""

    as_of: date
    due_planned: int
    due_completed: int
    due_planned_minutes: int
    due_completed_minutes: int
    overdue: int
    future_planned: int
    completion_rate: int | None


@dataclass(frozen=True)
class PlanView:
    """区间查询的完整结果。"""

    entries: tuple[PlanEntry, ...]
    summary: PlanSummary
    unscheduled_tasks: tuple[PlanTask, ...]
    #: Additive: question-bank review items dated inside the range.
    review_entries: tuple[ReviewView, ...] = ()


def _validate_range(from_date: date, to_date: date) -> None:
    if from_date > to_date:
        raise InvalidInput("开始日期不能晚于结束日期")
    if (to_date - from_date).days > MAX_PLAN_RANGE_DAYS:
        raise InvalidInput(f"一次最多查询 {MAX_PLAN_RANGE_DAYS} 天")


class PlanService:
    """任务的日期安排与执行摘要。"""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    # ------------------------------------------------------------------ 读取

    async def view(
        self,
        user_id: str,
        *,
        from_date: date,
        to_date: date,
        today: date | None = None,
    ) -> PlanView:
        """区间内的安排 + 摘要 + 未安排候选。"""
        _validate_range(from_date, to_date)
        as_of = min(today or date.today(), to_date)

        entries = await self._entries_between(user_id, from_date, to_date)
        summary = _summarize(entries, as_of)
        unscheduled = await self._unscheduled_tasks(user_id)
        reviews = await QuestionBankService(self._session).reviews_in_range(
            user_id, from_date, to_date
        )
        return PlanView(
            entries=tuple(entries),
            summary=summary,
            unscheduled_tasks=tuple(unscheduled),
            review_entries=tuple(reviews),
        )

    # ------------------------------------------------------------------ 写入

    async def schedule(self, user_id: str, task_id: str, planned_date: date) -> PlanEntry:
        """把任务安排到某一天；公开入口保留唯一冲突转换和提交边界。"""
        try:
            entry = await self.schedule_without_commit(user_id, task_id, planned_date)
            await self._session.commit()
            return entry
        except IntegrityError as error:
            # 并发下两个请求同时通过存在性检查：唯一约束兜底。
            await self._session.rollback()
            raise Conflict("任务已经安排过了") from error

    async def schedule_without_commit(
        self, user_id: str, task_id: str, planned_date: date
    ) -> PlanEntry:
        """创建计划安排但不提交；调用方负责 commit/rollback。

        本方法不捕获 IntegrityError，也不自行重试；外层事务决定回滚。
        """
        task = await self._find_task(user_id, task_id)
        if task.status == "done":
            raise InvalidInput("已完成的任务不需要再安排")

        existing = await self._session.scalar(
            select(PlanEntryRow.id).where(
                PlanEntryRow.user_id == user_id,
                PlanEntryRow.task_id == task_id,
            )
        )
        if existing is not None:
            raise Conflict("任务已经安排过了")

        now = utc_now()
        row = PlanEntryRow(
            user_id=user_id,
            task_id=task_id,
            planned_date=planned_date,
            created_at=now,
            updated_at=now,
        )
        self._session.add(row)
        await self._session.flush()
        return await self._entry(user_id, row.id)

    async def move(self, user_id: str, entry_id: str, planned_date: date) -> PlanEntry:
        """移动安排日期；任务本身不动。"""
        row = await self._find_entry(user_id, entry_id)
        row.planned_date = planned_date
        row.updated_at = next_updated_at(row.updated_at)
        await self._session.commit()
        return await self._entry(user_id, row.id)

    async def unschedule(self, user_id: str, entry_id: str) -> None:
        """取消安排；任务保留。"""
        row = await self._find_entry(user_id, entry_id)
        await self._session.delete(row)
        await self._session.commit()

    # ------------------------------------------------------------------ 内部

    async def _find_entry(self, user_id: str, entry_id: str) -> PlanEntryRow:
        row = await self._session.scalar(
            select(PlanEntryRow).where(
                PlanEntryRow.id == entry_id,
                PlanEntryRow.user_id == user_id,
            )
        )
        if row is None:
            raise ResourceNotFound("计划安排不存在")
        return row

    async def _find_task(self, user_id: str, task_id: str) -> TaskRow:
        task = await self._session.scalar(
            select(TaskRow).where(TaskRow.id == task_id, TaskRow.user_id == user_id)
        )
        if task is None:
            raise ResourceNotFound("任务不存在")
        return task

    async def _entry(self, user_id: str, entry_id: str) -> PlanEntry:
        statement = _entry_statement(user_id).where(PlanEntryRow.id == entry_id)
        result = (await self._session.execute(statement)).first()
        if result is None:
            raise ResourceNotFound("计划安排不存在")
        return _to_entry(result)

    async def _entries_between(
        self, user_id: str, from_date: date, to_date: date
    ) -> list[PlanEntry]:
        statement = (
            _entry_statement(user_id)
            .where(PlanEntryRow.planned_date.between(from_date, to_date))
            .order_by(
                PlanEntryRow.planned_date,
                case((TaskRow.status == "done", 1), else_=0),
                TaskRow.due_date.is_(None),
                TaskRow.due_date,
                PlanEntryRow.created_at,
                PlanEntryRow.id,
            )
        )
        rows = (await self._session.execute(statement)).all()
        return [_to_entry(row) for row in rows]

    async def _unscheduled_tasks(self, user_id: str) -> list[PlanTask]:
        scheduled = select(PlanEntryRow.task_id).where(PlanEntryRow.user_id == user_id)
        statement = (
            select(TaskRow, LearningProjectRow.name)
            .join(LearningProjectRow, LearningProjectRow.id == TaskRow.project_id)
            .where(
                TaskRow.user_id == user_id,
                TaskRow.status != "done",
                TaskRow.id.not_in(scheduled),
            )
            .order_by(LearningProjectRow.name, TaskRow.created_at, TaskRow.id)
        )
        rows = (await self._session.execute(statement)).all()
        return [_to_task(task, project_name) for task, project_name in rows]


def _entry_statement(user_id: str) -> Select[PlanEntryRow, TaskRow, str]:
    """安排 + 任务 + 项目名的只读查询。用户条件落在计划行上。"""
    return (
        select(PlanEntryRow, TaskRow, LearningProjectRow.name)
        .join(TaskRow, TaskRow.id == PlanEntryRow.task_id)
        .join(LearningProjectRow, LearningProjectRow.id == TaskRow.project_id)
        .where(PlanEntryRow.user_id == user_id)
    )


def _to_entry(row: Any) -> PlanEntry:
    entry_row, task_row, project_name = row
    return PlanEntry(
        id=entry_row.id,
        task_id=entry_row.task_id,
        planned_date=entry_row.planned_date,
        created_at=ensure_utc(entry_row.created_at),
        updated_at=ensure_utc(entry_row.updated_at),
        task=_to_task(task_row, project_name),
    )


def _to_task(task_row: TaskRow, project_name: str) -> PlanTask:
    return PlanTask(
        id=task_row.id,
        project_id=task_row.project_id,
        project_name=project_name,
        title=task_row.title,
        status=task_row.status,
        priority=task_row.priority,
        due_date=task_row.due_date,
        estimated_minutes=task_row.estimated_minutes,
        completed_at=ensure_utc(task_row.completed_at) if task_row.completed_at else None,
    )


def _summarize(entries: list[PlanEntry], as_of: date) -> PlanSummary:
    """按 D5 的当前日期口径计算摘要。"""
    due_planned = 0
    due_completed = 0
    due_planned_minutes = 0
    due_completed_minutes = 0
    overdue = 0
    future_planned = 0

    for entry in entries:
        if entry.planned_date > as_of:
            future_planned += 1
            continue
        due_planned += 1
        due_planned_minutes += entry.task.estimated_minutes
        if entry.task.status == "done":
            due_completed += 1
            due_completed_minutes += entry.task.estimated_minutes
        elif entry.planned_date < as_of:
            overdue += 1

    completion_rate = percent_half_up(due_completed, due_planned) if due_planned > 0 else None
    return PlanSummary(
        as_of=as_of,
        due_planned=due_planned,
        due_completed=due_completed,
        due_planned_minutes=due_planned_minutes,
        due_completed_minutes=due_completed_minutes,
        overdue=overdue,
        future_planned=future_planned,
        completion_rate=completion_rate,
    )


async def delete_plan_entries_for_tasks(session: AsyncSession, task_ids: list[str]) -> None:
    """删除一批任务的安排（删除任务 / 删除项目时调用，不 commit）。"""
    if not task_ids:
        return
    await session.execute(delete(PlanEntryRow).where(PlanEntryRow.task_id.in_(task_ids)))
