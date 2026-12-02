"""学习项目的业务路由。

路径由根应用统一加上业务前缀（默认 `/api`），即：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/projects` | 创建项目 |
| `GET` | `/api/projects` | 列出当前用户的项目（可用 `?status=` 过滤） |
| `GET` | `/api/projects/{project_id}` | 取单个项目 |
| `PATCH` | `/api/projects/{project_id}` | 更新项目 |

**删除**：`DELETE /api/projects/{id}` 删除项目自身与它的项目关联；**资源本身不受影响**
（资源与项目是多对多，资料可以独立存在）。

路由层只做三件事：解析身份、校验请求体、把领域实体映射成响应体。
业务规则在 `app/domain/projects.py`，隔离规则在数据层。

**路由是工厂而不是模块级单例**：FastAPI 的路由依赖在**装饰期**就被固定，所以"只给
`create_app` 加一个身份解析器参数"不足以改变路由实际使用的依赖。只有让 router 按解析器
构造，"换一个认证机制"才真的是装配层的一次传参。
"""

from collections.abc import Awaitable, Callable
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.identity import IdentityResolver
from app.db.session import get_session
from app.domain.projects import Project, ProjectDraft, ProjectPatch, ProjectService, ProjectStatus
from app.schemas.projects import (
    ProjectCreateRequest,
    ProjectProgressSchema,
    ProjectResponse,
    ProjectUpdateRequest,
)

__all__ = ["create_projects_router"]

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def _to_response(project: Project) -> ProjectResponse:
    """领域实体 → 响应体。"""
    relations = project.relations
    return ProjectResponse(
        id=project.id,
        name=project.name,
        goal=project.goal,
        description=project.description,
        subject=project.subject,
        status=project.status,
        created_at=project.created_at,
        updated_at=project.updated_at,
        progress=ProjectProgressSchema(
            percent=project.progress.percent,
            basis=project.progress.basis,
            updated_at=project.progress.updated_at,
            evidence_count=project.progress.evidence_count,
            summary=project.progress.summary,
        ),
        resource_ids=list(relations.resource_ids),
        knowledge_node_ids=list(relations.knowledge_node_ids),
        task_ids=list(relations.task_ids),
        assessment_ids=list(relations.assessment_ids),
        mentor_session_ids=list(relations.mentor_session_ids),
        relations_availability=dict(relations.availability),
    )


def create_projects_router(
    identity_resolver: IdentityResolver,
    *,
    before_delete: Callable[[str, str], Awaitable[None]] | None = None,
    after_delete: Callable[[str, str, bool], Awaitable[None]] | None = None,
) -> APIRouter:
    """按注入的身份解析器构造项目路由。

    参数:
        identity_resolver: FastAPI 依赖函数，解析并校验当前请求的用户标识。
            由根应用在装配时传入，测试可以注入替身。

    返回:
        尚未挂载的路由；路径前缀由根应用统一添加。
    """
    router = APIRouter(prefix="/projects", tags=["projects"])
    UserIdDep = Annotated[str, Depends(identity_resolver)]

    @router.post("", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
    async def create_project(
        payload: ProjectCreateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> ProjectResponse:
        """创建学习项目。

        归属用户取自解析出的身份，请求体里的任何用户标识都不会被采信。
        """
        service = ProjectService(session)
        project = await service.create_project(
            user_id,
            ProjectDraft(
                name=payload.name,
                goal=payload.goal,
                description=payload.description,
                subject=payload.subject,
                status=payload.status,
            ),
        )
        return _to_response(project)

    @router.get("", response_model=list[ProjectResponse])
    async def list_projects(
        session: SessionDep,
        user_id: UserIdDep,
        project_status: Annotated[
            ProjectStatus | None,
            Query(alias="status"),
        ] = None,
    ) -> list[ProjectResponse]:
        """列出当前用户的项目，可按状态过滤。"""
        service = ProjectService(session)
        projects = await service.list_projects(user_id, project_status)
        return [_to_response(project) for project in projects]

    @router.get("/{project_id}", response_model=ProjectResponse)
    async def get_project(
        project_id: str,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> ProjectResponse:
        """取单个学习项目。

        项目不存在、或属于别的用户，都返回 404（不返回 403）。
        """
        service = ProjectService(session)
        project = await service.get_project(user_id, project_id)
        return _to_response(project)

    @router.patch("/{project_id}", response_model=ProjectResponse)
    async def update_project(
        project_id: str,
        payload: ProjectUpdateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> ProjectResponse:
        """更新学习项目。

        请求体没有提供的字段保持原值；`updatedAt` 严格大于上一次的值。
        归属用户不可修改。
        """
        service = ProjectService(session)
        project = await service.update_project(
            user_id,
            project_id,
            ProjectPatch(
                name=payload.name,
                goal=payload.goal,
                description=payload.description,
                subject=payload.subject,
                status=payload.status,
            ),
        )
        return _to_response(project)

    @router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
    async def delete_project(
        project_id: str,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> None:
        """删除学习项目。

        只删除项目自身与它的项目关联；**关联的资源本身保留**（资源可以独立存在）。
        项目不存在、或属于别的账号，一律 404。
        """
        if before_delete is not None:
            await before_delete(user_id, project_id)
        success = False
        try:
            service = ProjectService(session)
            await service.delete_project(user_id, project_id)
            success = True
        finally:
            if after_delete is not None:
                await after_delete(user_id, project_id, success)

    return router
