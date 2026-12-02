"""学习计划的业务路由。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/plan` | 区间内的安排 + 摘要 + 未安排候选（`?from=&to=&today=`） |
| `POST` | `/api/plan/entries` | 安排任务（201） |
| `PATCH` | `/api/plan/entries/{id}` | 移动安排日期 |
| `DELETE` | `/api/plan/entries/{id}` | 取消安排（204；任务保留） |

月度查询跨度上限见 `MAX_PLAN_RANGE_DAYS`；跨账号与不存在一律 404。路由与其它业务模块同构：
工厂函数 + 注入的身份解析器。
"""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.identity import IdentityResolver
from app.db.session import get_session
from app.domain.plan import PlanEntry, PlanService, PlanTask
from app.schemas.plan import (
    PlanEntryCreateRequest,
    PlanEntryResponse,
    PlanEntryUpdateRequest,
    PlanResponse,
    PlanReviewEntryResponse,
    PlanSummaryResponse,
    PlanTaskResponse,
)

__all__ = ["create_plan_router"]

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def _to_task(task: PlanTask) -> PlanTaskResponse:
    return PlanTaskResponse(
        task_id=task.id,
        project_id=task.project_id,
        project_name=task.project_name,
        title=task.title,
        status=task.status,
        priority=task.priority,
        due_date=task.due_date,
        estimated_minutes=task.estimated_minutes,
    )


def _to_entry(entry: PlanEntry) -> PlanEntryResponse:
    return PlanEntryResponse(
        id=entry.id,
        task_id=entry.task_id,
        planned_date=entry.planned_date,
        project_id=entry.task.project_id,
        project_name=entry.task.project_name,
        title=entry.task.title,
        status=entry.task.status,
        priority=entry.task.priority,
        due_date=entry.task.due_date,
        estimated_minutes=entry.task.estimated_minutes,
        completed_at=entry.task.completed_at,
    )


def create_plan_router(identity_resolver: IdentityResolver) -> APIRouter:
    """按注入的身份解析器构造学习计划路由。"""
    router = APIRouter(prefix="/plan", tags=["plan"])
    UserIdDep = Annotated[str, Depends(identity_resolver)]

    @router.get("", response_model=PlanResponse)
    async def get_plan(
        session: SessionDep,
        user_id: UserIdDep,
        from_date: Annotated[date, Query(alias="from")],
        to_date: Annotated[date, Query(alias="to")],
        today: Annotated[date | None, Query()] = None,
    ) -> PlanResponse:
        """区间内的安排、摘要与未安排候选。"""
        service = PlanService(session)
        view = await service.view(user_id, from_date=from_date, to_date=to_date, today=today)
        return PlanResponse(
            entries=[_to_entry(entry) for entry in view.entries],
            summary=PlanSummaryResponse(
                as_of=view.summary.as_of,
                due_planned=view.summary.due_planned,
                due_completed=view.summary.due_completed,
                due_planned_minutes=view.summary.due_planned_minutes,
                due_completed_minutes=view.summary.due_completed_minutes,
                overdue=view.summary.overdue,
                future_planned=view.summary.future_planned,
                completion_rate=view.summary.completion_rate,
            ),
            unscheduled_tasks=[_to_task(task) for task in view.unscheduled_tasks],
            review_entries=[
                PlanReviewEntryResponse(
                    id=review.id,
                    bank_item_id=review.bank_item_id,
                    project_id=review.project_id,
                    title=review.prompt,
                    planned_date=review.planned_date,
                    attempt_count=review.attempt_count,
                    last_correct=review.last_correct,
                )
                for review in view.review_entries
            ],
        )

    @router.post("/entries", response_model=PlanEntryResponse, status_code=status.HTTP_201_CREATED)
    async def schedule_task(
        payload: PlanEntryCreateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> PlanEntryResponse:
        """把任务安排到某一天。"""
        service = PlanService(session)
        entry = await service.schedule(user_id, payload.task_id, payload.planned_date)
        return _to_entry(entry)

    @router.patch("/entries/{entry_id}", response_model=PlanEntryResponse)
    async def move_entry(
        entry_id: str,
        payload: PlanEntryUpdateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> PlanEntryResponse:
        """移动安排日期。"""
        service = PlanService(session)
        entry = await service.move(user_id, entry_id, payload.planned_date)
        return _to_entry(entry)

    @router.delete("/entries/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
    async def unschedule_entry(
        entry_id: str,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> None:
        """取消安排；任务保留。"""
        service = PlanService(session)
        await service.unschedule(user_id, entry_id)

    return router
