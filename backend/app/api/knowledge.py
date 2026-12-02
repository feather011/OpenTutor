"""知识结构的业务路由。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/knowledge/chapters` | 列出章节（可按 `projectId` 过滤） |
| `POST` | `/api/knowledge/chapters` | 创建章节（成功 201） |
| `GET` | `/api/knowledge/chapters/{id}` | 取单个章节 |
| `PATCH` | `/api/knowledge/chapters/{id}` | 更新章节 |
| `DELETE` | `/api/knowledge/chapters/{id}` | 删除章节及其知识点（204） |
| `GET` | `/api/knowledge/nodes` | 列出知识点（可按项目 / 章节 / 资源过滤） |
| `POST` | `/api/knowledge/nodes` | 创建知识点（成功 201） |
| `GET` | `/api/knowledge/nodes/{id}` | 取单个知识点 |
| `PATCH` | `/api/knowledge/nodes/{id}` | 更新知识点与两类关系 |
| `DELETE` | `/api/knowledge/nodes/{id}` | 删除知识点（204） |

章节必须归属自己的学习项目；跨账号与不存在一律 404。路由与项目、资源、任务同构：
工厂函数 + 注入的身份解析器。
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import InvalidInput
from app.core.identity import IdentityResolver
from app.db.session import get_session
from app.domain.knowledge import (
    Chapter,
    ChapterDraft,
    ChapterPatch,
    KnowledgeNode,
    KnowledgeNodeDraft,
    KnowledgeNodePatch,
    KnowledgeService,
)
from app.schemas.knowledge import (
    ChapterCreateRequest,
    ChapterResponse,
    ChapterUpdateRequest,
    KnowledgeNodeCreateRequest,
    KnowledgeNodeResponse,
    KnowledgeNodeUpdateRequest,
    MasteryEvidenceResponse,
    MasteryResponse,
)

__all__ = ["create_knowledge_router"]

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def _to_chapter_response(chapter: Chapter) -> ChapterResponse:
    """领域实体 → 响应体。"""
    return ChapterResponse(
        id=chapter.id,
        project_id=chapter.project_id,
        title=chapter.title,
        description=chapter.description,
        position=chapter.position,
        node_ids=list(chapter.node_ids),
        created_at=chapter.created_at,
        updated_at=chapter.updated_at,
    )


def _to_mastery_response(node: KnowledgeNode) -> MasteryResponse | None:
    """掌握度 → 响应体。没有证据时返回 `None`（字段整体缺省）。"""
    if node.mastery is None:
        return None
    return MasteryResponse(
        level=node.mastery.level,
        percent=node.mastery.percent,
        basis=node.mastery.basis,
        evidence=[
            MasteryEvidenceResponse(
                basis=entry.basis,
                source=entry.source,
                note=entry.note,
                assessment_id=entry.assessment_id,
                occurred_at=entry.occurred_at,
            )
            for entry in node.mastery.evidence
        ],
    )


def _to_node_response(node: KnowledgeNode) -> KnowledgeNodeResponse:
    """领域实体 → 响应体。掌握度只在有证据时出现。"""
    return KnowledgeNodeResponse(
        id=node.id,
        chapter_id=node.chapter_id,
        project_id=node.project_id,
        title=node.title,
        objective=node.objective,
        position=node.position,
        prerequisite_ids=list(node.prerequisite_ids),
        resource_ids=list(node.resource_ids),
        created_at=node.created_at,
        updated_at=node.updated_at,
        mastery=_to_mastery_response(node),
    )


def create_knowledge_router(identity_resolver: IdentityResolver) -> APIRouter:
    """按注入的身份解析器构造知识结构路由。"""
    router = APIRouter(prefix="/knowledge", tags=["knowledge"])
    UserIdDep = Annotated[str, Depends(identity_resolver)]

    # ---------------------------------------------------------------- 章节

    @router.get("/chapters", response_model=list[ChapterResponse])
    async def list_chapters(
        session: SessionDep,
        user_id: UserIdDep,
        project_id: Annotated[str | None, Query(alias="projectId")] = None,
    ) -> list[ChapterResponse]:
        """列出当前账号的章节。"""
        service = KnowledgeService(session)
        chapters = await service.list_chapters(user_id, project_id=project_id)
        return [_to_chapter_response(chapter) for chapter in chapters]

    @router.post("/chapters", response_model=ChapterResponse, status_code=status.HTTP_201_CREATED)
    async def create_chapter(
        payload: ChapterCreateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> ChapterResponse:
        """创建章节。项目归属由服务端校验。"""
        service = KnowledgeService(session)
        chapter = await service.create_chapter(
            user_id,
            ChapterDraft(
                project_id=payload.project_id,
                title=payload.title,
                description=payload.description,
                position=payload.position,
            ),
        )
        return _to_chapter_response(chapter)

    @router.get("/chapters/{chapter_id}", response_model=ChapterResponse)
    async def get_chapter(
        chapter_id: str,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> ChapterResponse:
        """取单个章节。不存在或属于别的账号都返回 404。"""
        service = KnowledgeService(session)
        return _to_chapter_response(await service.get_chapter(user_id, chapter_id))

    @router.patch("/chapters/{chapter_id}", response_model=ChapterResponse)
    async def update_chapter(
        chapter_id: str,
        payload: ChapterUpdateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> ChapterResponse:
        """更新章节。章节不能在项目之间搬家：显式传 `projectId` 一律 422。"""
        if payload.project_id is not None:
            raise InvalidInput("章节不能更换所属项目")
        service = KnowledgeService(session)
        chapter = await service.update_chapter(
            user_id,
            chapter_id,
            ChapterPatch(
                title=payload.title,
                description=payload.description,
                position=payload.position,
            ),
        )
        return _to_chapter_response(chapter)

    @router.delete("/chapters/{chapter_id}", status_code=status.HTTP_204_NO_CONTENT)
    async def delete_chapter(
        chapter_id: str,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> None:
        """删除章节及其知识点；资源本身保留。"""
        service = KnowledgeService(session)
        await service.delete_chapter(user_id, chapter_id)

    # -------------------------------------------------------------- 知识点

    @router.get("/nodes", response_model=list[KnowledgeNodeResponse])
    async def list_nodes(
        session: SessionDep,
        user_id: UserIdDep,
        project_id: Annotated[str | None, Query(alias="projectId")] = None,
        chapter_id: Annotated[str | None, Query(alias="chapterId")] = None,
        resource_id: Annotated[str | None, Query(alias="resourceId")] = None,
    ) -> list[KnowledgeNodeResponse]:
        """列出当前账号的知识点。"""
        service = KnowledgeService(session)
        nodes = await service.list_nodes(
            user_id,
            project_id=project_id,
            chapter_id=chapter_id,
            resource_id=resource_id,
        )
        return [_to_node_response(node) for node in nodes]

    @router.post(
        "/nodes", response_model=KnowledgeNodeResponse, status_code=status.HTTP_201_CREATED
    )
    async def create_node(
        payload: KnowledgeNodeCreateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> KnowledgeNodeResponse:
        """创建知识点。章节归属、资源与前置关系都由服务端校验。"""
        service = KnowledgeService(session)
        node = await service.create_node(
            user_id,
            KnowledgeNodeDraft(
                chapter_id=payload.chapter_id,
                title=payload.title,
                objective=payload.objective,
                position=payload.position,
                prerequisite_ids=tuple(payload.prerequisite_ids),
                resource_ids=tuple(payload.resource_ids),
            ),
        )
        return _to_node_response(node)

    @router.get("/nodes/{node_id}", response_model=KnowledgeNodeResponse)
    async def get_node(
        node_id: str,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> KnowledgeNodeResponse:
        """取单个知识点。不存在或属于别的账号都返回 404。"""
        service = KnowledgeService(session)
        return _to_node_response(await service.get_node(user_id, node_id))

    @router.patch("/nodes/{node_id}", response_model=KnowledgeNodeResponse)
    async def update_node(
        node_id: str,
        payload: KnowledgeNodeUpdateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> KnowledgeNodeResponse:
        """更新知识点。两类关系提供即全量替换。"""
        if payload.project_id is not None:
            raise InvalidInput("知识点不能更换所属项目")
        service = KnowledgeService(session)
        node = await service.update_node(
            user_id,
            node_id,
            KnowledgeNodePatch(
                title=payload.title,
                objective=payload.objective,
                position=payload.position,
                chapter_id=payload.chapter_id,
                prerequisite_ids=(
                    tuple(payload.prerequisite_ids)
                    if payload.prerequisite_ids is not None
                    else None
                ),
                resource_ids=(
                    tuple(payload.resource_ids) if payload.resource_ids is not None else None
                ),
            ),
        )
        return _to_node_response(node)

    @router.delete("/nodes/{node_id}", status_code=status.HTTP_204_NO_CONTENT)
    async def delete_node(
        node_id: str,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> None:
        """删除知识点；资源本身保留。"""
        service = KnowledgeService(session)
        await service.delete_node(user_id, node_id)

    return router
