"""学习任务的业务路由。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/tasks` | 列出当前账号的任务（可按 `projectId` / `status` 过滤） |
| `POST` | `/api/tasks` | 创建任务（成功 201） |
| `GET` | `/api/tasks/{id}` | 取单个任务 |
| `PATCH` | `/api/tasks/{id}` | 更新任务（含状态流转） |
| `DELETE` | `/api/tasks/{id}` | 硬删除任务（204） |

任务**必须**归属一个学习项目，且该项目必须属于当前账号；越权与不存在一律 404。
路由与项目、资源同构：工厂函数 + 注入的身份解析器。
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import InvalidInput
from app.core.identity import IdentityResolver
from app.db.session import get_session
from app.domain.tasks import Task, TaskDraft, TaskPatch, TaskService
from app.schemas.tasks import TaskCreateRequest, TaskResponse, TaskUpdateRequest

__all__ = ["create_tasks_router"]

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def _to_response(task: Task) -> TaskResponse:
    """领域实体 → 响应体。"""
    return TaskResponse(
        id=task.id,
        project_id=task.project_id,
        title=task.title,
        detail=task.detail,
        status=task.status,
        priority=task.priority,
        due_date=task.due_date,
        estimated_minutes=task.estimated_minutes,
        created_at=task.created_at,
        updated_at=task.updated_at,
        completed_at=task.completed_at,
    )


def create_tasks_router(identity_resolver: IdentityResolver) -> APIRouter:
    """按注入的身份解析器构造任务路由。"""
    router = APIRouter(prefix="/tasks", tags=["tasks"])
    UserIdDep = Annotated[str, Depends(identity_resolver)]

    @router.get("", response_model=list[TaskResponse])
    async def list_tasks(
        session: SessionDep,
        user_id: UserIdDep,
        project_id: Annotated[str | None, Query(alias="projectId")] = None,
        status_filter: Annotated[str | None, Query(alias="status")] = None,
    ) -> list[TaskResponse]:
        """列出当前账号的任务。"""
        service = TaskService(session)
        tasks = await service.list(user_id, project_id=project_id, status=status_filter)
        return [_to_response(task) for task in tasks]

    @router.post("", response_model=TaskResponse, status_code=status.HTTP_201_CREATED)
    async def create_task(
        payload: TaskCreateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> TaskResponse:
        """创建任务。归属账号与项目归属都由服务端校验。"""
        service = TaskService(session)
        task = await service.create(
            user_id,
            TaskDraft(
                project_id=payload.project_id,
                title=payload.title,
                detail=payload.detail,
                status=payload.status,
                priority=payload.priority,
                due_date=payload.due_date,
                estimated_minutes=payload.estimated_minutes,
            ),
        )
        return _to_response(task)

    @router.get("/{task_id}", response_model=TaskResponse)
    async def get_task(
        task_id: str,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> TaskResponse:
        """取单个任务。不存在或属于别的账号都返回 404。"""
        service = TaskService(session)
        return _to_response(await service.get(user_id, task_id))

    @router.patch("/{task_id}", response_model=TaskResponse)
    async def update_task(
        task_id: str,
        payload: TaskUpdateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> TaskResponse:
        """更新任务。

        未提供的字段保持原值；`dueDate` 显式传 `null` 表示清空截止日期。
        切到 `done` 会记录完成时间，切回其它状态会清空它。

        任务不能在项目之间搬家：显式传 `projectId` 一律 422，而不是静默忽略。
        """
        if payload.project_id is not None:
            raise InvalidInput("任务不能更换所属项目")
        service = TaskService(session)
        task = await service.update(
            user_id,
            task_id,
            TaskPatch(
                title=payload.title,
                detail=payload.detail,
                status=payload.status,
                priority=payload.priority,
                due_date=payload.due_date,
                due_date_set="due_date" in payload.model_fields_set,
                estimated_minutes=payload.estimated_minutes,
            ),
        )
        return _to_response(task)

    @router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
    async def delete_task(
        task_id: str,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> None:
        """硬删除任务。"""
        service = TaskService(session)
        await service.delete(user_id, task_id)

    return router
