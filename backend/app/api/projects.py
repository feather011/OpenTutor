"""学习项目的业务路由。

路径由根应用统一加上业务前缀（默认 `/api`），即：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/projects` | 创建项目 |
| `GET` | `/api/projects` | 列出当前用户的项目（可用 `?status=` 过滤） |
| `GET` | `/api/projects/{project_id}` | 取单个项目 |
| `PATCH` | `/api/projects/{project_id}` | 更新项目 |

**没有 `DELETE`**：原 OpenSpec 规格（`learning-project-api`）只要求创建、列表、
取回、更新四条语义，删除不在其中，因此本阶段不实现，也不擅自扩张范围。

路由层只做三件事：解析身份、校验请求体、把领域实体映射成响应体。
业务规则在 `app/domain/projects.py`，隔离规则在数据层。
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.identity import get_current_user_id
from app.db.session import get_session
from app.domain.projects import Project, ProjectDraft, ProjectPatch, ProjectService, ProjectStatus
from app.schemas.projects import (
    ProjectCreateRequest,
    ProjectProgressSchema,
    ProjectResponse,
    ProjectUpdateRequest,
)

__all__ = ["router"]

router = APIRouter(prefix="/projects", tags=["projects"])

SessionDep = Annotated[AsyncSession, Depends(get_session)]
UserIdDep = Annotated[str, Depends(get_current_user_id)]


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


@router.post("", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
async def create_project(
    payload: ProjectCreateRequest,
    session: SessionDep,
    user_id: UserIdDep,
) -> ProjectResponse:
    """创建学习项目。

    归属用户取自身份请求头，请求体里的任何用户标识都不会被采信。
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
