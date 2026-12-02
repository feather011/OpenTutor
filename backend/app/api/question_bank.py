"""Question-bank and review routes.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/question-bank/items` | collect a wrong question (201 new / 200 existing) |
| GET | `/api/question-bank/items` | list owned items, optional project/node filter |
| GET | `/api/question-bank/items/{id}` | item snapshot, sources and attempts |
| POST | `/api/question-bank/items/{id}/attempts` | grade and store one practice attempt |
| PUT | `/api/question-bank/items/{id}/nodes` | replace the item's knowledge-node links |
| POST | `/api/question-bank/imports/preview` | classify CSV rows without writing |
| POST | `/api/question-bank/imports` | save importable CSV rows |
| POST | `/api/review-items` | add to review (201 / 200 existing) |
| PATCH | `/api/review-items/{id}` | reschedule |
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.identity import IdentityResolver
from app.db.session import get_session
from app.domain.question_bank import (
    BankItemView,
    QuestionBankService,
    ReviewView,
)
from app.domain.question_import import ImportPreview, ImportResult, ImportRow
from app.schemas.question_bank import (
    AttemptCreateRequest,
    AttemptResponse,
    BankItemListResponse,
    BankItemResponse,
    BankReviewResponse,
    CollectQuestionRequest,
    ImportPreviewResponse,
    ImportResultResponse,
    ImportRowResponse,
    NodeUpdateRequest,
    ReviewCreateRequest,
    ReviewResponse,
    ReviewUpdateRequest,
)

__all__ = ["create_question_bank_router", "create_review_router"]

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def _item(value: BankItemView) -> BankItemResponse:
    return BankItemResponse(
        id=value.id,
        project_id=value.project_id,
        assessment_id=value.assessment_id,
        assessment_question_id=value.assessment_question_id,
        prompt=value.prompt,
        options=list(value.options),
        kind=value.kind,
        origin=value.origin,
        original_selected_index=value.original_selected_index,
        original_answered_at=value.original_answered_at,
        knowledge_node_ids=list(value.knowledge_node_ids),
        revealed=value.revealed,
        correct_index=value.correct_index,
        explanation=value.explanation,
        source=value.source,
        attempts=[
            AttemptResponse(
                id=attempt.id,
                selected_index=attempt.selected_index,
                is_correct=attempt.is_correct,
                answered_at=attempt.answered_at,
            )
            for attempt in value.attempts
        ],
        review=(
            BankReviewResponse(
                id=value.review.id,
                bank_item_id=value.review.bank_item_id,
                project_id=value.review.project_id,
                title=value.review.prompt,
                planned_date=value.review.planned_date,
                attempt_count=value.review.attempt_count,
                last_correct=value.review.last_correct,
            )
            if value.review is not None
            else None
        ),
        created_at=value.created_at,
        updated_at=value.updated_at,
    )


def _review(value: ReviewView) -> ReviewResponse:
    return ReviewResponse(
        id=value.id,
        bank_item_id=value.bank_item_id,
        project_id=value.project_id,
        planned_date=value.planned_date,
        attempt_count=value.attempt_count,
        last_correct=value.last_correct,
        created_at=value.created_at,
        updated_at=value.updated_at,
    )


def _row(value: ImportRow) -> ImportRowResponse:
    return ImportRowResponse(
        line=value.line,
        status=value.status,
        prompt=value.prompt,
        options=list(value.options),
        correct_index=value.correct_index,
        reason=value.reason,
        message=value.message,
    )


def _preview(value: ImportPreview) -> ImportPreviewResponse:
    counts = value.counts()
    return ImportPreviewResponse(
        total=counts["total"],
        importable=counts["importable"],
        duplicate=counts["duplicate"],
        invalid=counts["invalid"],
        rows=[_row(row) for row in value.rows],
    )


def _import_result(value: ImportResult) -> ImportResultResponse:
    counts = value.counts()
    return ImportResultResponse(
        total=counts["total"],
        imported=counts["imported"],
        duplicate=counts["duplicate"],
        invalid=counts["invalid"],
        rows=[_row(row) for row in value.rows],
    )


def create_question_bank_router(identity_resolver: IdentityResolver) -> APIRouter:
    router = APIRouter(prefix="/question-bank", tags=["question-bank"])
    UserIdDep = Annotated[str, Depends(identity_resolver)]

    @router.post("/items", response_model=BankItemResponse)
    async def collect_question(
        payload: CollectQuestionRequest,
        response: Response,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> BankItemResponse:
        item, created = await QuestionBankService(session).collect(
            user_id, payload.assessment_id, payload.question_id
        )
        response.status_code = status.HTTP_201_CREATED if created else status.HTTP_200_OK
        return _item(item)

    @router.get("/items", response_model=BankItemListResponse)
    async def list_items(
        session: SessionDep,
        user_id: UserIdDep,
        project_id: Annotated[str | None, Query(alias="projectId")] = None,
        node_id: Annotated[str | None, Query(alias="nodeId")] = None,
    ) -> BankItemListResponse:
        items = await QuestionBankService(session).list_items(
            user_id, project_id=project_id, node_id=node_id
        )
        return BankItemListResponse(items=[_item(item) for item in items])

    @router.get("/items/{item_id}", response_model=BankItemResponse)
    async def get_item(item_id: str, session: SessionDep, user_id: UserIdDep) -> BankItemResponse:
        return _item(await QuestionBankService(session).get_item(user_id, item_id))

    @router.put("/items/{item_id}/nodes", response_model=BankItemResponse)
    async def set_item_nodes(
        item_id: str,
        payload: NodeUpdateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> BankItemResponse:
        return _item(
            await QuestionBankService(session).set_nodes(
                user_id, item_id, tuple(payload.knowledge_node_ids)
            )
        )

    @router.post("/imports/preview", response_model=ImportPreviewResponse)
    async def preview_import(
        request: Request,
        session: SessionDep,
        user_id: UserIdDep,
        project_id: Annotated[str, Query(alias="projectId")],
    ) -> ImportPreviewResponse:
        data = await request.body()
        return _preview(
            await QuestionBankService(session).preview_import(user_id, project_id, data)
        )

    @router.post("/imports", response_model=ImportResultResponse)
    async def confirm_import(
        request: Request,
        response: Response,
        session: SessionDep,
        user_id: UserIdDep,
        project_id: Annotated[str, Query(alias="projectId")],
    ) -> ImportResultResponse:
        data = await request.body()
        result = await QuestionBankService(session).confirm_import(user_id, project_id, data)
        response.status_code = status.HTTP_201_CREATED if result.imported else status.HTTP_200_OK
        return _import_result(result)

    @router.post(
        "/items/{item_id}/attempts",
        response_model=AttemptResponse,
        status_code=status.HTTP_201_CREATED,
    )
    async def add_attempt(
        item_id: str,
        payload: AttemptCreateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> AttemptResponse:
        attempt = await QuestionBankService(session).add_attempt(
            user_id, item_id, payload.selected_index
        )
        return AttemptResponse(
            id=attempt.id,
            selected_index=attempt.selected_index,
            is_correct=attempt.is_correct,
            answered_at=attempt.answered_at,
        )

    return router


def create_review_router(identity_resolver: IdentityResolver) -> APIRouter:
    router = APIRouter(prefix="/review-items", tags=["review"])
    UserIdDep = Annotated[str, Depends(identity_resolver)]

    @router.post("", response_model=ReviewResponse)
    async def add_review(
        payload: ReviewCreateRequest,
        response: Response,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> ReviewResponse:
        review, created = await QuestionBankService(session).add_review(
            user_id, payload.bank_item_id, planned_date=payload.planned_date
        )
        response.status_code = status.HTTP_201_CREATED if created else status.HTTP_200_OK
        return _review(review)

    @router.patch("/{review_id}", response_model=ReviewResponse)
    async def reschedule_review(
        review_id: str,
        payload: ReviewUpdateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> ReviewResponse:
        return _review(
            await QuestionBankService(session).reschedule(user_id, review_id, payload.planned_date)
        )

    return router
