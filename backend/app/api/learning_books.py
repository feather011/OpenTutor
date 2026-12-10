"""Learning-book routes.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/learning-books?projectId=` | list books in a project |
| `POST` | `/api/learning-books` | create the project's book |
| `GET` | `/api/learning-books/{id}?projectId=` | book with chapters and recovery state |
| `DELETE` | `/api/learning-books/{id}?projectId=` | delete the book, keep independent records |
| `PATCH` | `/api/learning-books/{id}/sources` | replace sources while drafting |
| `POST` | `/api/learning-books/{id}/outline/generate` | generate the outline |
| `POST` | `/api/learning-books/{id}/outline/chapters` | add an empty chapter |
| `PATCH` | `/api/learning-books/{id}/outline/chapters/{chapterId}` | rename a chapter |
| `PUT` | `/api/learning-books/{id}/outline/chapters/order` | reorder chapters |
| `DELETE` | `/api/learning-books/{id}/outline/chapters/{chapterId}` | delete an empty chapter |
| `POST` | `/api/learning-books/{id}/outline/confirm` | confirm the outline |
| `GET` | `/api/learning-books/{id}/chapters/{chapterId}` | read a chapter with filtered citations |
| `POST` | `/api/learning-books/{id}/chapters/{chapterId}/generate` | generate a pending preview |
| `PATCH` | `/api/learning-books/{id}/chapters/{chapterId}` | save title/body with version CAS |
| `POST` | `.../previews/{previewId}/confirm` | apply a preview |
| `POST` | `.../previews/{previewId}/discard` | discard a preview |

Identity comes from the shared resolver; every query is scoped by user and project.
"""

from typing import Annotated, cast

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError, Conflict
from app.core.identity import IdentityResolver
from app.db.session import get_session
from app.domain.learning_book_chapters import (
    ActiveRunSummary,
    BookReadView,
    ChapterPreviewService,
    ChapterReadView,
)
from app.domain.learning_book_deletion import LearningBookService
from app.domain.learning_book_outline import LearningBookOutlineService
from app.domain.learning_book_practice import LearningBookPracticeService
from app.domain.learning_book_sources import LearningBookSourceService
from app.models.learning_book import LearningBookRow
from app.schemas.learning_book import (
    BookActiveRunResponse,
    BookChapterSummaryResponse,
    BookPendingPreviewResponse,
    BookPracticeDraftResponse,
    BookPracticeGenerateRequest,
    ChapterGenerateRequest,
    ChapterReadResponse,
    ChapterUpdateRequest,
    LearningBookChapterViewResponse,
    LearningBookCreateRequest,
    LearningBookListResponse,
    LearningBookResponse,
    LearningBookSourcesRequest,
    OutlineAddChapterRequest,
    OutlineConfirmRequest,
    OutlineGenerateRequest,
    OutlineRenameChapterRequest,
    OutlineReorderRequest,
    PreviewConfirmRequest,
    PreviewConfirmResponse,
    PreviewViewResponse,
    citation_response,
    practice_response,
)

__all__ = ["create_learning_books_router"]

ProjectQuery = Annotated[str, Query(alias="projectId")]
ExpectedOutlineVersionQuery = Annotated[int, Query(alias="expectedOutlineVersion")]


def _run(value: ActiveRunSummary | None) -> BookActiveRunResponse | None:
    if value is None:
        return None
    return BookActiveRunResponse(
        id=value.id,
        kind=value.kind,
        status=value.status,
        chapter_id=value.chapter_id,
        lease_expires_at=value.lease_expires_at,
        started_at=value.started_at,
    )


def _book_response(book: LearningBookRow, view: BookReadView) -> LearningBookResponse:
    return LearningBookResponse(
        id=book.id,
        project_id=book.project_id,
        goal=book.goal,
        status=book.status,
        outline_stale=book.outline_stale,
        selected_resource_ids=list(book.selected_resource_ids or ()),
        outline_version=book.outline_version,
        generation_epoch=book.generation_epoch,
        chapters=[
            BookChapterSummaryResponse(
                id=chapter.id,
                position=chapter.position,
                title=chapter.title,
                status=chapter.status,
                version=chapter.version,
                has_content=chapter.has_content,
            )
            for chapter in view.chapters
        ],
        active_run=_run(view.active_run),
        pending_previews=[
            BookPendingPreviewResponse(
                id=preview.id,
                chapter_id=preview.chapter_id,
                base_chapter_version=preview.base_chapter_version,
                stale_based=preview.stale_based,
                created_at=preview.created_at,
            )
            for preview in view.pending_previews
        ],
        created_at=book.created_at,
        updated_at=book.updated_at,
    )


def _chapter_view(value: ChapterReadView) -> LearningBookChapterViewResponse:
    chapter = value.chapter
    pending = value.pending_preview
    return LearningBookChapterViewResponse(
        id=chapter.id,
        book_id=chapter.book_id,
        position=chapter.position,
        title=chapter.title,
        content=chapter.content,
        status=chapter.status,
        version=chapter.version,
        citations=[citation_response(item) for item in value.citations],
        pending_preview=(
            PreviewViewResponse(
                id=pending.preview.id,
                content=pending.preview.content,
                base_chapter_version=pending.preview.base_chapter_version,
                stale_based=pending.stale_based,
                status=pending.preview.status,
                citations=[citation_response(item) for item in pending.citations],
            )
            if pending is not None
            else None
        ),
        active_run=(
            BookActiveRunResponse(
                id=value.active_run.id,
                kind=value.active_run.kind,
                status=value.active_run.status,
                chapter_id=value.active_run.chapter_id,
                lease_expires_at=value.active_run.lease_expires_at,
                started_at=value.active_run.created_at,
            )
            if value.active_run is not None
            else None
        ),
    )


def create_learning_books_router(identity_resolver: IdentityResolver) -> APIRouter:
    router = APIRouter(prefix="/learning-books", tags=["learning-books"])
    SessionDep = Annotated[AsyncSession, Depends(get_session)]
    UserIdDep = Annotated[str, Depends(identity_resolver)]

    def _outline(request: Request) -> LearningBookOutlineService:
        service = getattr(request.app.state, "learning_book_outline", None)
        if service is None:
            raise ApiError("学习书功能未启用", code="learning_book_disabled", status_code=503)
        return cast(LearningBookOutlineService, service)

    def _chapters(request: Request) -> ChapterPreviewService:
        service = getattr(request.app.state, "learning_book_chapters", None)
        if service is None:
            raise ApiError("学习书功能未启用", code="learning_book_disabled", status_code=503)
        return cast(ChapterPreviewService, service)

    def _practice(request: Request) -> LearningBookPracticeService:
        service = getattr(request.app.state, "learning_book_practice", None)
        if service is None:
            raise ApiError("学习书功能未启用", code="learning_book_disabled", status_code=503)
        return cast(LearningBookPracticeService, service)

    async def _book_payload(
        session: AsyncSession, user_id: str, book_id: str, project_id: str, request: Request
    ) -> LearningBookResponse:
        book = await LearningBookService(session).get_book(user_id, book_id, project_id)
        view = await _chapters(request).read_book(user_id, book_id, project_id)
        return _book_response(book, view)

    @router.get("", response_model=LearningBookListResponse)
    async def list_books(
        request: Request,
        project_id: ProjectQuery,
        user_id: UserIdDep,
        session: SessionDep,
    ) -> LearningBookListResponse:
        books = await LearningBookService(session).list_books(user_id, project_id)
        items = [
            _book_response(
                book,
                await _chapters(request).read_book(user_id, book.id, project_id),
            )
            for book in books
        ]
        return LearningBookListResponse(items=items)

    @router.post(
        "",
        response_model=LearningBookResponse,
        status_code=status.HTTP_201_CREATED,
    )
    async def create_book(
        request: Request,
        body: LearningBookCreateRequest,
        user_id: UserIdDep,
        session: SessionDep,
    ) -> LearningBookResponse:
        book = await LearningBookService(session).create_book(
            user_id,
            body.project_id,
            goal=body.goal,
            resource_ids=body.selected_resource_ids,
        )
        return await _book_payload(session, user_id, book.id, body.project_id, request)

    @router.get("/{book_id}", response_model=LearningBookResponse)
    async def get_book(
        request: Request,
        book_id: str,
        project_id: ProjectQuery,
        user_id: UserIdDep,
        session: SessionDep,
    ) -> LearningBookResponse:
        return await _book_payload(session, user_id, book_id, project_id, request)

    @router.delete("/{book_id}", status_code=status.HTTP_204_NO_CONTENT)
    async def delete_book(
        book_id: str,
        project_id: ProjectQuery,
        user_id: UserIdDep,
        session: SessionDep,
    ) -> Response:
        await LearningBookService(session).delete_book(user_id, book_id, project_id)
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    @router.patch("/{book_id}/sources", response_model=LearningBookResponse)
    async def select_sources(
        request: Request,
        book_id: str,
        project_id: ProjectQuery,
        body: LearningBookSourcesRequest,
        user_id: UserIdDep,
        session: SessionDep,
    ) -> LearningBookResponse:
        await LearningBookSourceService(session).select_resources(
            user_id, book_id, project_id, body.resource_ids
        )
        return await _book_payload(session, user_id, book_id, project_id, request)

    @router.post("/{book_id}/outline/generate", response_model=LearningBookResponse)
    async def generate_outline(
        request: Request,
        book_id: str,
        project_id: ProjectQuery,
        body: OutlineGenerateRequest,
        user_id: UserIdDep,
        session: SessionDep,
    ) -> LearningBookResponse:
        await _outline(request).generate_outline(
            user_id,
            book_id,
            project_id,
            client_request_id=body.client_request_id,
            expected_outline_version=body.expected_outline_version,
        )
        return await _book_payload(session, user_id, book_id, project_id, request)

    @router.post("/{book_id}/outline/chapters", response_model=LearningBookResponse)
    async def add_chapter(
        request: Request,
        book_id: str,
        project_id: ProjectQuery,
        body: OutlineAddChapterRequest,
        user_id: UserIdDep,
        session: SessionDep,
    ) -> LearningBookResponse:
        await _outline(request).add_chapter(
            user_id,
            book_id,
            project_id,
            title=body.title,
            position=body.position,
            expected_outline_version=body.expected_outline_version,
        )
        return await _book_payload(session, user_id, book_id, project_id, request)

    @router.patch(
        "/{book_id}/outline/chapters/{chapter_id}",
        response_model=LearningBookResponse,
    )
    async def rename_chapter(
        request: Request,
        book_id: str,
        chapter_id: str,
        project_id: ProjectQuery,
        body: OutlineRenameChapterRequest,
        user_id: UserIdDep,
        session: SessionDep,
    ) -> LearningBookResponse:
        await _outline(request).rename_chapter(
            user_id,
            book_id,
            project_id,
            chapter_id,
            title=body.title,
            expected_outline_version=body.expected_outline_version,
        )
        return await _book_payload(session, user_id, book_id, project_id, request)

    @router.put(
        "/{book_id}/outline/chapters/order",
        response_model=LearningBookResponse,
    )
    async def reorder_chapters(
        request: Request,
        book_id: str,
        project_id: ProjectQuery,
        body: OutlineReorderRequest,
        user_id: UserIdDep,
        session: SessionDep,
    ) -> LearningBookResponse:
        await _outline(request).reorder_chapters(
            user_id,
            book_id,
            project_id,
            chapter_ids=body.chapter_ids,
            expected_outline_version=body.expected_outline_version,
        )
        return await _book_payload(session, user_id, book_id, project_id, request)

    @router.delete(
        "/{book_id}/outline/chapters/{chapter_id}",
        response_model=LearningBookResponse,
    )
    async def delete_chapter(
        request: Request,
        book_id: str,
        chapter_id: str,
        project_id: ProjectQuery,
        expected_outline_version: ExpectedOutlineVersionQuery,
        user_id: UserIdDep,
        session: SessionDep,
    ) -> LearningBookResponse:
        await _outline(request).delete_chapter(
            user_id,
            book_id,
            project_id,
            chapter_id,
            expected_outline_version=expected_outline_version,
        )
        return await _book_payload(session, user_id, book_id, project_id, request)

    @router.post("/{book_id}/outline/confirm", response_model=LearningBookResponse)
    async def confirm_outline(
        request: Request,
        book_id: str,
        project_id: ProjectQuery,
        body: OutlineConfirmRequest,
        user_id: UserIdDep,
        session: SessionDep,
    ) -> LearningBookResponse:
        await _outline(request).confirm_outline(
            user_id,
            book_id,
            project_id,
            expected_outline_version=body.expected_outline_version,
        )
        return await _book_payload(session, user_id, book_id, project_id, request)

    @router.get(
        "/{book_id}/chapters/{chapter_id}",
        response_model=ChapterReadResponse,
    )
    async def read_chapter(
        request: Request,
        book_id: str,
        chapter_id: str,
        project_id: ProjectQuery,
        user_id: UserIdDep,
    ) -> ChapterReadResponse:
        view = await _chapters(request).read_chapter(user_id, book_id, project_id, chapter_id)
        return ChapterReadResponse(chapter=_chapter_view(view))

    @router.post(
        "/{book_id}/chapters/{chapter_id}/generate",
        response_model=ChapterReadResponse,
    )
    async def generate_chapter(
        request: Request,
        book_id: str,
        chapter_id: str,
        project_id: ProjectQuery,
        body: ChapterGenerateRequest,
        user_id: UserIdDep,
    ) -> ChapterReadResponse:
        outcome = await _chapters(request).generate_chapter(
            user_id,
            book_id,
            project_id,
            chapter_id,
            client_request_id=body.client_request_id,
            expected_chapter_version=body.expected_chapter_version,
        )
        if outcome.run.status == "failed":
            raise ApiError(
                "生成章节失败，请重新发起生成。",
                code=outcome.run.error_code or "learning_book_chapter_failed",
                status_code=502,
                details={"runId": outcome.run.id, "errorCode": outcome.run.error_code},
            )
        if outcome.run.status in ("stale", "superseded"):
            raise Conflict(
                "上次生成已失效，请重新发起生成。",
                code="learning_book_run_stale",
                details={"runId": outcome.run.id, "status": outcome.run.status},
            )
        if outcome.run.status == "running":
            raise Conflict(
                "章节正在生成，请稍后刷新。",
                code="learning_book_run_running",
                details={"runId": outcome.run.id},
            )
        view = await _chapters(request).read_chapter(user_id, book_id, project_id, chapter_id)
        return ChapterReadResponse(chapter=_chapter_view(view))

    @router.patch(
        "/{book_id}/chapters/{chapter_id}",
        response_model=ChapterReadResponse,
    )
    async def update_chapter(
        request: Request,
        book_id: str,
        chapter_id: str,
        project_id: ProjectQuery,
        body: ChapterUpdateRequest,
        user_id: UserIdDep,
    ) -> ChapterReadResponse:
        await _chapters(request).update_chapter(
            user_id,
            book_id,
            project_id,
            chapter_id,
            title=body.title,
            content=body.content,
            expected_chapter_version=body.expected_chapter_version,
        )
        view = await _chapters(request).read_chapter(user_id, book_id, project_id, chapter_id)
        return ChapterReadResponse(chapter=_chapter_view(view))

    @router.post(
        "/{book_id}/chapters/{chapter_id}/previews/{preview_id}/confirm",
        response_model=PreviewConfirmResponse,
    )
    async def confirm_preview(
        request: Request,
        book_id: str,
        chapter_id: str,
        preview_id: str,
        project_id: ProjectQuery,
        body: PreviewConfirmRequest,
        user_id: UserIdDep,
    ) -> PreviewConfirmResponse:
        result = await _chapters(request).confirm_preview(
            user_id,
            book_id,
            project_id,
            chapter_id,
            preview_id,
            expected_chapter_version=body.expected_chapter_version,
        )
        return PreviewConfirmResponse(
            preview_id=result.preview.id,
            chapter_version=result.chapter_version,
            result_digest=result.result_digest,
            replayed=result.replayed,
        )

    @router.post(
        "/{book_id}/chapters/{chapter_id}/previews/{preview_id}/discard",
        status_code=status.HTTP_204_NO_CONTENT,
    )
    async def discard_preview(
        request: Request,
        book_id: str,
        chapter_id: str,
        preview_id: str,
        project_id: ProjectQuery,
        user_id: UserIdDep,
    ) -> Response:
        await _chapters(request).discard_preview(
            user_id, book_id, project_id, chapter_id, preview_id
        )
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    @router.post(
        "/{book_id}/chapters/{chapter_id}/practice-drafts",
        response_model=BookPracticeDraftResponse,
        status_code=status.HTTP_201_CREATED,
    )
    async def create_practice_draft(
        request: Request,
        book_id: str,
        chapter_id: str,
        project_id: ProjectQuery,
        body: BookPracticeGenerateRequest,
        user_id: UserIdDep,
    ) -> BookPracticeDraftResponse:
        draft = await _practice(request).generate(
            user_id,
            book_id,
            project_id,
            chapter_id,
            client_request_id=body.client_request_id,
        )
        return practice_response(draft)

    @router.get(
        "/exercise-drafts/{draft_id}",
        response_model=BookPracticeDraftResponse,
    )
    async def get_practice_draft(
        request: Request,
        draft_id: str,
        user_id: UserIdDep,
    ) -> BookPracticeDraftResponse:
        draft = await _practice(request).get(user_id, draft_id)
        return practice_response(draft)

    @router.post(
        "/exercise-drafts/{draft_id}/confirm",
        response_model=BookPracticeDraftResponse,
    )
    async def confirm_practice_draft(
        request: Request,
        draft_id: str,
        user_id: UserIdDep,
    ) -> BookPracticeDraftResponse:
        draft = await _practice(request).confirm(user_id, draft_id)
        return practice_response(draft)

    return router
