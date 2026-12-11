"""学习资源的业务路由。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/resources` | 列出当前账号的资源（可按项目/分类/类型/文本过滤） |
| `POST` | `/api/resources` | 创建资源（成功 201） |
| `GET` | `/api/resources/{id}` | 取单个资源 |
| `GET` | `/api/resources/{id}/text` | 取按顺序的全文段落与 PDF 物理页号（需 `projectId`） |
| `GET` | `/api/resources/{id}/segments/{paragraphId}` | 取可核验段落（需 `projectId`） |
| `PATCH` | `/api/resources/{id}` | 更新资源；`projectIds` 提供即全量替换关联 |
| `DELETE` | `/api/resources/{id}` | 硬删除资源（204） |

路由层只做解析身份、校验请求体与映射响应；归属校验、关联替换与来源字段规则都在
`app/domain/resources.py`。跨账号访问一律 404。

与项目路由同构：路由是**工厂**而不是模块级单例，身份解析器由根应用注入。
"""

from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import InvalidInput
from app.core.identity import IdentityResolver
from app.db.session import get_session
from app.domain.public_connection import ConnectionFactory, open_public_connection
from app.domain.resource_text import ResourceTextService
from app.domain.resources import (
    MAX_RESOURCE_FILE_BYTES,
    Resource,
    ResourceDraft,
    ResourcePatch,
    ResourceService,
)
from app.domain.web_import import WebImportService, WebPreview
from app.schemas.resources import (
    PdfCoverageResponse,
    ResourceCreateRequest,
    ResourceFileSchema,
    ResourceLocationSchema,
    ResourceParagraphResponse,
    ResourceResponse,
    ResourceSegmentResponse,
    ResourceTextResponse,
    ResourceUpdateRequest,
    WebCoverageResponse,
    WebPreviewCreateRequest,
    WebPreviewItemResponse,
    WebPreviewListResponse,
    WebSnapshotResponse,
)

__all__ = ["create_resources_router"]

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def _to_response(resource: Resource) -> ResourceResponse:
    """领域实体 → 响应体。

    `sourceLocation` 只在**确实有**章节或页码时出现：两项都为空时整体省略，
    让界面能区分"没有可靠来源"与"来源是第 0 页"。
    """
    location: ResourceLocationSchema | None = None
    if resource.source_chapter is not None or resource.source_page is not None:
        location = ResourceLocationSchema(
            chapter=resource.source_chapter,
            page=resource.source_page,
        )
    return ResourceResponse(
        id=resource.id,
        title=resource.title,
        type=resource.type,
        category=resource.category,
        source_name=resource.source_name,
        source_url=resource.source_url,
        updated_at=resource.updated_at,
        project_ids=list(resource.project_ids),
        source_location=location,
        model_summary=resource.model_summary,
        source_excerpt=resource.source_excerpt,
        summary_basis=resource.summary_basis,
        keywords=list(resource.keywords),
        file=ResourceFileSchema(name=resource.file.name, size_bytes=resource.file.size_bytes)
        if resource.file
        else None,
        web_snapshot=(
            WebSnapshotResponse(
                requested_url=resource.web_snapshot.requested_url,
                resolved_url=resource.web_snapshot.resolved_url,
                fetched_at=resource.web_snapshot.fetched_at,
                content_type=resource.web_snapshot.content_type,
                charset=resource.web_snapshot.charset,
                extractor_version=resource.web_snapshot.extractor_version,
                text_chars=resource.web_snapshot.text_chars,
                text_bytes=resource.web_snapshot.text_bytes,
                truncated=resource.web_snapshot.truncated,
                truncation_reason=resource.web_snapshot.truncation_reason,
            )
            if resource.web_snapshot is not None
            else None
        ),
    )


def _web_preview(value: WebPreview) -> WebPreviewItemResponse:
    return WebPreviewItemResponse(
        candidate_id=value.id,
        status=value.status,
        project_id=value.project_id,
        title=value.title,
        source_name=value.source_name,
        requested_url=value.requested_url,
        resolved_url=value.resolved_url,
        excerpt=value.excerpt,
        text=value.text,
        text_bytes=value.text_bytes,
        text_chars=value.text_chars,
        paragraph_count=value.paragraph_count,
        truncated=value.truncated,
        truncation_reason=value.truncation_reason,
        coverage=value.coverage,
        fetched_at=value.fetched_at,
        expires_at=value.expires_at,
        created_at=value.created_at,
        resource_id=value.resource_id,
    )


def create_resources_router(
    identity_resolver: IdentityResolver,
    *,
    web_connection_factory: ConnectionFactory = open_public_connection,
) -> APIRouter:
    """按注入的身份解析器构造资源路由。"""
    router = APIRouter(prefix="/resources", tags=["resources"])
    UserIdDep = Annotated[str, Depends(identity_resolver)]

    @router.get("", response_model=list[ResourceResponse])
    async def list_resources(
        session: SessionDep,
        user_id: UserIdDep,
        project_id: Annotated[str | None, Query(alias="projectId")] = None,
        category: str | None = None,
        resource_type: Annotated[str | None, Query(alias="type")] = None,
        q: str | None = None,
    ) -> list[ResourceResponse]:
        """列出当前账号的资源。`q` 匹配标题或来源名称。"""
        service = ResourceService(session)
        resources = await service.list(
            user_id,
            project_id=project_id,
            category=category,
            resource_type=resource_type,
            query=q,
        )
        return [_to_response(resource) for resource in resources]

    @router.post("", response_model=ResourceResponse, status_code=status.HTTP_201_CREATED)
    async def create_resource(
        payload: ResourceCreateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> ResourceResponse:
        """创建资源。归属用户取自身份，请求体里的任何用户标识都不会被采信。"""
        service = ResourceService(session)
        resource = await service.create(
            user_id,
            ResourceDraft(
                title=payload.title,
                type=payload.type,
                category=payload.category,
                source_name=payload.source_name,
                source_url=payload.source_url,
                source_chapter=payload.source_chapter,
                source_page=payload.source_page,
                model_summary=payload.model_summary,
                source_excerpt=payload.source_excerpt,
                summary_basis=payload.summary_basis,
                keywords=tuple(payload.keywords),
                project_ids=tuple(payload.project_ids),
            ),
        )
        return _to_response(resource)

    @router.post(
        "/import",
        response_model=ResourceResponse,
        status_code=status.HTTP_201_CREATED,
        openapi_extra={
            "requestBody": {
                "required": True,
                "content": {
                    "application/octet-stream": {
                        "schema": {"type": "string", "format": "binary"},
                    },
                },
            },
        },
    )
    async def import_resource(
        request: Request,
        session: SessionDep,
        user_id: UserIdDep,
        filename: Annotated[str, Query(min_length=1, max_length=255)],
        project_id: Annotated[str | None, Query(alias="projectId", min_length=1)] = None,
    ) -> ResourceResponse:
        """Create a resource and keep its original file."""
        media_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
        if media_type != "application/octet-stream":
            raise InvalidInput("请通过资料导入上传文件", status_code=415)
        content = bytearray()
        async for chunk in request.stream():
            if len(content) + len(chunk) > MAX_RESOURCE_FILE_BYTES:
                raise InvalidInput("文件不能超过 10 MB", status_code=413)
            content.extend(chunk)
        resource = await ResourceService(session).import_file(
            user_id,
            filename=filename,
            content=bytes(content),
            project_id=project_id,
        )
        return _to_response(resource)

    @router.post(
        "/web/previews",
        response_model=WebPreviewItemResponse,
        status_code=status.HTTP_201_CREATED,
    )
    async def create_web_preview(
        payload: WebPreviewCreateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> WebPreviewItemResponse:
        """Fetch and extract one public page without creating a resource."""
        value = await WebImportService(session, connection_factory=web_connection_factory).preview(
            user_id, payload.url, project_id=payload.project_id
        )
        return _web_preview(value)

    @router.get("/web/previews", response_model=WebPreviewListResponse)
    async def list_web_previews(
        session: SessionDep,
        user_id: UserIdDep,
        project_id: Annotated[str | None, Query(alias="projectId", min_length=1)] = None,
    ) -> WebPreviewListResponse:
        values = await WebImportService(
            session, connection_factory=web_connection_factory
        ).list_previews(user_id, project_id=project_id)
        return WebPreviewListResponse(items=[_web_preview(value) for value in values])

    @router.get("/web/previews/{candidate_id}", response_model=WebPreviewItemResponse)
    async def get_web_preview(
        candidate_id: str,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> WebPreviewItemResponse:
        value = await WebImportService(
            session, connection_factory=web_connection_factory
        ).get_preview(user_id, candidate_id)
        return _web_preview(value)

    @router.delete("/web/previews/{candidate_id}", status_code=status.HTTP_204_NO_CONTENT)
    async def cancel_web_preview(
        candidate_id: str,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> None:
        await WebImportService(session, connection_factory=web_connection_factory).cancel_preview(
            user_id, candidate_id
        )

    @router.post(
        "/web/previews/{candidate_id}/confirm",
        response_model=ResourceResponse,
        status_code=status.HTTP_201_CREATED,
    )
    async def confirm_web_preview(
        candidate_id: str,
        response: Response,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> ResourceResponse:
        result = await WebImportService(
            session, connection_factory=web_connection_factory
        ).confirm_candidate(user_id, candidate_id)
        if not result.created:
            response.status_code = status.HTTP_200_OK
        return _to_response(result.resource)

    @router.get("/{resource_id}/file")
    async def download_resource_file(
        resource_id: str,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> Response:
        """Download the original on behalf of the authenticated owner."""
        file = await ResourceService(session).get_file(user_id, resource_id)
        return Response(
            file.content,
            media_type="application/octet-stream",
            headers={
                "Content-Disposition": f"attachment; filename*=UTF-8''{quote(file.name, safe='')}",
                "Cache-Control": "private, no-store",
                "X-Content-Type-Options": "nosniff",
            },
        )

    @router.get("/{resource_id}/segments/{paragraph_id}", response_model=ResourceSegmentResponse)
    async def get_resource_segment(
        resource_id: str,
        paragraph_id: str,
        session: SessionDep,
        user_id: UserIdDep,
        project_id: Annotated[str, Query(alias="projectId", min_length=1, max_length=36)],
    ) -> ResourceSegmentResponse:
        """Read one deterministic paragraph for citation expansion.

        The project is required: a citation belongs to a mentor session, and a
        resource unlinked from that project must stop expanding even though it
        still exists in the account. Ownership, project association and
        readability are enforced by the service; a PDF, binary or non-UTF-8
        resource raises its stable unreadable reason and the original file stays
        downloadable.
        """
        segment = await ResourceTextService(session).segment(
            user_id, resource_id, paragraph_id, project_id
        )
        return ResourceSegmentResponse(
            resource_id=segment.resource_id,
            resource_title=segment.resource_title,
            paragraph_id=segment.paragraph_id,
            text=segment.text,
            source_name=segment.source_name,
            page=segment.page,
        )

    @router.get("/{resource_id}/text", response_model=ResourceTextResponse)
    async def get_resource_text(
        resource_id: str,
        session: SessionDep,
        user_id: UserIdDep,
        project_id: Annotated[str, Query(alias="projectId", min_length=1, max_length=36)],
    ) -> ResourceTextResponse:
        """Read the whole original in deterministic order.

        TXT/Markdown paragraphs have no page; text PDFs carry the physical
        1-based page. The endpoint uses the same extractor as segment expansion,
        so the same paragraph id returns identical text/page on both routes.
        """
        text = await ResourceTextService(session).load(user_id, resource_id, project_id)
        coverage = text.coverage
        return ResourceTextResponse(
            resource_id=text.resource_id,
            resource_title=text.title,
            source_name=text.source_name,
            kind=text.kind,
            paragraphs=[
                ResourceParagraphResponse(
                    paragraph_id=f"p{index}",
                    text=paragraph,
                    page=(
                        text.paragraph_pages[index] if index < len(text.paragraph_pages) else None
                    ),
                    continues=(
                        text.paragraph_continues[index]
                        if index < len(text.paragraph_continues)
                        else False
                    ),
                )
                for index, paragraph in enumerate(text.paragraphs)
            ],
            page_count=text.page_count,
            truncated=text.truncated,
            coverage=(
                PdfCoverageResponse(
                    page_count=coverage.page_count,
                    pages_processed=coverage.pages_processed,
                    text_chars=coverage.text_chars,
                    truncated=coverage.truncated,
                    truncation_reason=coverage.truncation_reason,
                )
                if coverage is not None
                else None
            ),
            web_coverage=(
                WebCoverageResponse(
                    html_bytes=text.web_coverage.html_bytes,
                    text_chars=text.web_coverage.text_chars,
                    paragraph_count=text.web_coverage.paragraph_count,
                    character_limit=text.web_coverage.character_limit,
                    paragraph_limit=text.web_coverage.paragraph_limit,
                    truncated=text.web_coverage.truncated,
                    truncation_reason=text.web_coverage.truncation_reason,
                )
                if text.web_coverage is not None
                else None
            ),
        )

    @router.get("/{resource_id}", response_model=ResourceResponse)
    async def get_resource(
        resource_id: str,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> ResourceResponse:
        """取单个资源。不存在或属于别的账号都返回 404。"""
        service = ResourceService(session)
        resource = await service.get(user_id, resource_id)
        return _to_response(resource)

    @router.patch("/{resource_id}", response_model=ResourceResponse)
    async def update_resource(
        resource_id: str,
        payload: ResourceUpdateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> ResourceResponse:
        """更新资源。

        未提供的字段保持原值；`projectIds` 提供即**全量替换**关联，
        空数组表示解除全部关联。
        """
        service = ResourceService(session)
        resource = await service.update(
            user_id,
            resource_id,
            ResourcePatch(
                title=payload.title,
                type=payload.type,
                category=payload.category,
                source_name=payload.source_name,
                source_url=payload.source_url,
                source_chapter=payload.source_chapter,
                source_page=payload.source_page,
                model_summary=payload.model_summary,
                source_excerpt=payload.source_excerpt,
                summary_basis=payload.summary_basis,
                keywords=None if payload.keywords is None else tuple(payload.keywords),
                project_ids=None if payload.project_ids is None else tuple(payload.project_ids),
            ),
        )
        return _to_response(resource)

    @router.delete("/{resource_id}", status_code=status.HTTP_204_NO_CONTENT)
    async def delete_resource(
        resource_id: str,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> None:
        """硬删除资源及其项目关联。"""
        service = ResourceService(session)
        await service.delete(user_id, resource_id)

    return router
