"""Project-scoped learning-path draft routes.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/learning-path/drafts` | List the caller's drafts, optionally by project |
| POST | `/api/learning-path/drafts` | Create a review-only draft |
| GET | `/api/learning-path/drafts/{id}` | Read one draft |
| GET | `/api/learning-path/drafts/{id}/execution` | Read the applied path execution view |
| PATCH | `/api/learning-path/drafts/{id}` | Edit a draft with an expected version |
| POST | `/api/learning-path/drafts/{id}/candidates/links` | Save a selected external link |
| POST | `/api/learning-path/drafts/{id}/candidates/imports` | Fetch a public file |
| POST | `/api/learning-path/drafts/{id}/candidates/files` | Upload a supported file |
| DELETE | `/api/learning-path/drafts/{id}/candidates/{candidateId}` | Remove a candidate |

These routes only persist draft/candidate data. Uploaded bytes stay in the
candidate table and are never included in ordinary JSON responses. They never
create resources, knowledge, tasks or plan entries.
"""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError, InvalidInput
from app.core.identity import IdentityResolver
from app.db.session import get_session
from app.domain.learning_path import (
    LearningPathDraft,
    LearningPathDraftPatch,
    LearningPathDraftService,
)
from app.domain.learning_path_apply_coordinator import LearningPathApplyCoordinator
from app.domain.learning_path_execution import (
    ExecutionView,
    LearningPathExecutionService,
)
from app.domain.resources import MAX_RESOURCE_FILE_BYTES
from app.schemas.learning_path import (
    LearningPathApplyRequest,
    LearningPathApplyResponse,
    LearningPathCandidateCreateRequest,
    LearningPathCandidateImportRequest,
    LearningPathDraftCreateRequest,
    LearningPathDraftResponse,
    LearningPathDraftUpdateRequest,
    LearningPathExecutionAssessmentResponse,
    LearningPathExecutionEvidenceResponse,
    LearningPathExecutionMasteryResponse,
    LearningPathExecutionNodeResponse,
    LearningPathExecutionPlanResponse,
    LearningPathExecutionPracticeItemResponse,
    LearningPathExecutionPracticeResponse,
    LearningPathExecutionResourceResponse,
    LearningPathExecutionResponse,
    LearningPathExecutionStepResponse,
    LearningPathExecutionSuggestionResponse,
    LearningPathExecutionTaskResponse,
    LearningPathGenerationRequest,
    LearningPathSelectionRequest,
    LearningPathStepsUpdateRequest,
)

__all__ = ["create_learning_path_router"]

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def _to_response(draft: LearningPathDraft) -> LearningPathDraftResponse:
    return LearningPathDraftResponse(
        id=draft.id,
        project_id=draft.project_id,
        goal=draft.goal,
        timeframe=draft.timeframe,
        study_effort=draft.study_effort,
        query_suggestions=list(draft.query_suggestions),
        selected_resource_ids=list(draft.selected_resource_ids),
        selected_candidate_ids=list(draft.selected_candidate_ids),
        steps=list(draft.steps),
        steps_stale=draft.steps_stale,
        applied_version=draft.applied_version,
        applied_at=draft.applied_at,
        applied_result=draft.applied_result,
        candidates=list(draft.candidates),
        status=draft.status,
        version=draft.version,
        created_at=draft.created_at,
        updated_at=draft.updated_at,
    )


def _to_execution_response(view: ExecutionView) -> LearningPathExecutionResponse:
    steps: list[LearningPathExecutionStepResponse] = []
    for step in view.steps:
        evidence = step.evidence
        steps.append(
            LearningPathExecutionStepResponse(
                step_id=step.step_id,
                position=step.position,
                title=step.title,
                objective=step.objective,
                estimated_minutes=step.estimated_minutes,
                original_planned_date=step.original_planned_date,
                current_planned_date=step.current_planned_date,
                node=(
                    LearningPathExecutionNodeResponse(
                        id=step.node.id,
                        state=step.node.state,
                        title=step.node.title,
                        objective=step.node.objective,
                        chapter_id=step.node.chapter_id,
                        chapter_title=step.node.chapter_title,
                    )
                    if step.node is not None
                    else None
                ),
                task=(
                    LearningPathExecutionTaskResponse(
                        id=step.task.id,
                        state=step.task.state,
                        title=step.task.title,
                        status=step.task.status,
                        completed_at=step.task.completed_at,
                    )
                    if step.task is not None
                    else None
                ),
                plan_entry=(
                    LearningPathExecutionPlanResponse(
                        id=step.plan_entry.id,
                        state=step.plan_entry.state,
                        planned_date=step.plan_entry.planned_date,
                    )
                    if step.plan_entry is not None
                    else None
                ),
                resources=[
                    LearningPathExecutionResourceResponse(
                        id=resource.id,
                        state=resource.state,
                        title=resource.title,
                    )
                    for resource in step.resources
                ],
                evidence=LearningPathExecutionEvidenceResponse(
                    state=evidence.state,
                    mastery=(
                        LearningPathExecutionMasteryResponse(
                            level=evidence.mastery.level,
                            percent=evidence.mastery.percent,
                            basis=evidence.mastery.basis,
                            display=evidence.display or "node",
                        )
                        if evidence.mastery is not None
                        else None
                    ),
                    assessments=[
                        LearningPathExecutionAssessmentResponse(
                            id=assessment.id,
                            title=assessment.title,
                            score=assessment.score,
                            max_score=assessment.max_score,
                            percent=assessment.percent,
                            completed_at=assessment.completed_at,
                            covered_node_count=assessment.covered_node_count,
                            shared=assessment.shared,
                        )
                        for assessment in evidence.assessments
                    ],
                    practice=LearningPathExecutionPracticeResponse(
                        item_count=evidence.practice.item_count,
                        attempt_count=evidence.practice.attempt_count,
                        correct_attempt_count=evidence.practice.correct_attempt_count,
                        last_answered_at=evidence.practice.last_answered_at,
                        last_correct=evidence.practice.last_correct,
                        items=[
                            LearningPathExecutionPracticeItemResponse(
                                id=item.id,
                                prompt=item.prompt,
                                attempt_count=item.attempt_count,
                                correct_attempt_count=item.correct_attempt_count,
                                last_answered_at=item.last_answered_at,
                                last_correct=item.last_correct,
                            )
                            for item in evidence.practice.items
                        ],
                    ),
                ),
            )
        )
    return LearningPathExecutionResponse(
        draft_id=view.draft_id,
        project_id=view.project_id,
        goal=view.goal,
        applied_version=view.applied_version,
        applied_at=view.applied_at,
        steps=steps,
        suggestions=[
            LearningPathExecutionSuggestionResponse(
                code=suggestion.code,
                step_id=suggestion.step_id,
                reason=suggestion.reason,
            )
            for suggestion in view.suggestions
        ],
    )


def create_learning_path_router(identity_resolver: IdentityResolver) -> APIRouter:
    router = APIRouter(prefix="/learning-path", tags=["learning-path"])
    UserIdDep = Annotated[str, Depends(identity_resolver)]

    @router.get("/drafts", response_model=list[LearningPathDraftResponse])
    async def list_drafts(
        session: SessionDep,
        user_id: UserIdDep,
        project_id: Annotated[str | None, Query(alias="projectId")] = None,
    ) -> list[LearningPathDraftResponse]:
        service = LearningPathDraftService(session)
        drafts = await service.list(user_id, project_id=project_id)
        return [_to_response(draft) for draft in drafts]

    @router.post(
        "/drafts",
        response_model=LearningPathDraftResponse,
        status_code=status.HTTP_201_CREATED,
    )
    async def create_draft(
        payload: LearningPathDraftCreateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> LearningPathDraftResponse:
        service = LearningPathDraftService(session)
        draft = await service.create(
            user_id,
            project_id=payload.project_id,
            goal=payload.goal,
            timeframe=payload.timeframe,
            study_effort=payload.study_effort,
        )
        return _to_response(draft)

    @router.get("/drafts/{draft_id}", response_model=LearningPathDraftResponse)
    async def get_draft(
        draft_id: str,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> LearningPathDraftResponse:
        service = LearningPathDraftService(session)
        return _to_response(await service.get(user_id, draft_id))

    @router.get(
        "/drafts/{draft_id}/execution",
        response_model=LearningPathExecutionResponse,
    )
    async def get_execution(
        draft_id: str,
        session: SessionDep,
        user_id: UserIdDep,
        today: str | None = Query(default=None),
    ) -> LearningPathExecutionResponse:
        if today is None:
            day = date.today()
        else:
            try:
                day = date.fromisoformat(today)
            except ValueError:
                raise InvalidInput("today 必须是 YYYY-MM-DD 日期") from None
        view = await LearningPathExecutionService(session).load(user_id, draft_id, today=day)
        return _to_execution_response(view)

    @router.patch("/drafts/{draft_id}", response_model=LearningPathDraftResponse)
    async def update_draft(
        draft_id: str,
        payload: LearningPathDraftUpdateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> LearningPathDraftResponse:
        service = LearningPathDraftService(session)
        draft = await service.update(
            user_id,
            draft_id,
            LearningPathDraftPatch(
                goal=payload.goal,
                timeframe=payload.timeframe,
                study_effort=payload.study_effort,
                expected_version=payload.version,
            ),
        )
        return _to_response(draft)

    @router.post("/drafts/{draft_id}/apply", response_model=LearningPathApplyResponse)
    async def apply_draft(
        draft_id: str,
        payload: LearningPathApplyRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> LearningPathApplyResponse:
        result = await LearningPathApplyCoordinator(session).apply(
            user_id, draft_id, expected_version=payload.version
        )
        return LearningPathApplyResponse(
            draft_id=result.draft_id,
            version=result.version,
            chapter_id=result.chapter_id,
            resource_ids=list(result.resource_ids),
            node_ids=dict(result.node_ids),
            task_ids=dict(result.task_ids),
            plan_entry_ids=dict(result.plan_entry_ids),
            artifact_ids=list(result.artifact_ids),
        )

    @router.put("/drafts/{draft_id}/sources", response_model=LearningPathDraftResponse)
    async def set_sources(
        draft_id: str,
        payload: LearningPathSelectionRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> LearningPathDraftResponse:
        draft = await LearningPathDraftService(session).set_sources(
            user_id,
            draft_id,
            resource_ids=payload.resource_ids,
            candidate_ids=payload.candidate_ids,
            version=payload.version,
        )
        return _to_response(draft)

    @router.post("/drafts/{draft_id}/generate", response_model=LearningPathDraftResponse)
    async def generate_steps(
        draft_id: str,
        payload: LearningPathGenerationRequest,
        request: Request,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> LearningPathDraftResponse:
        generator = getattr(request.app.state, "learning_path_generator", None)
        if generator is None:
            raise ApiError(
                "导师模型暂不可用，无法生成学习路径。",
                code="learning_path_generation_unavailable",
                status_code=503,
            )
        # Persistence validation happens inside the generator with its own
        # sessions so network/model work never holds this request's session.
        draft = await generator.generate(user_id, draft_id, version=payload.version)
        return _to_response(draft)

    @router.put("/drafts/{draft_id}/steps", response_model=LearningPathDraftResponse)
    async def update_steps(
        draft_id: str,
        payload: LearningPathStepsUpdateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> LearningPathDraftResponse:
        steps = [
            {
                "id": item.id,
                "title": item.title,
                "objective": item.objective,
                "estimatedMinutes": item.estimated_minutes,
                "plannedDate": item.planned_date.isoformat() if item.planned_date else None,
                "prerequisiteIds": item.prerequisite_ids,
            }
            for item in payload.steps
        ]
        draft = await LearningPathDraftService(session).save_edited_steps(
            user_id, draft_id, version=payload.version, steps=steps
        )
        return _to_response(draft)

    @router.post("/drafts/{draft_id}/candidates/links", response_model=LearningPathDraftResponse)
    async def add_link_candidate(
        draft_id: str,
        payload: LearningPathCandidateCreateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> LearningPathDraftResponse:
        draft = await LearningPathDraftService(session).add_link(
            user_id,
            draft_id,
            url=payload.url,
            title=payload.title,
            version=payload.version,
        )
        return _to_response(draft)

    @router.post("/drafts/{draft_id}/candidates/imports", response_model=LearningPathDraftResponse)
    async def import_url_candidate(
        draft_id: str,
        payload: LearningPathCandidateImportRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> LearningPathDraftResponse:
        draft = await LearningPathDraftService(session).import_url(
            user_id, draft_id, url=payload.url, version=payload.version
        )
        return _to_response(draft)

    @router.post(
        "/drafts/{draft_id}/candidates/files",
        response_model=LearningPathDraftResponse,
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
    async def upload_candidate_file(
        draft_id: str,
        request: Request,
        session: SessionDep,
        user_id: UserIdDep,
        filename: Annotated[str, Query(min_length=1, max_length=255)],
        version: Annotated[int, Query(ge=1)],
    ) -> LearningPathDraftResponse:
        media_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
        if media_type != "application/octet-stream":
            raise InvalidInput(
                "请以 application/octet-stream 上传 PDF、TXT 或 Markdown 文件", status_code=415
            )
        content = bytearray()
        async for chunk in request.stream():
            if len(content) + len(chunk) > MAX_RESOURCE_FILE_BYTES:
                raise InvalidInput("文件不能超过 10 MB", status_code=413)
            content.extend(chunk)
        draft = await LearningPathDraftService(session).upload_file(
            user_id,
            draft_id,
            filename=filename,
            content_type=request.headers.get("x-file-content-type", "application/octet-stream"),
            content=bytes(content),
            version=version,
        )
        return _to_response(draft)

    @router.delete(
        "/drafts/{draft_id}/candidates/{candidate_id}",
        response_model=LearningPathDraftResponse,
    )
    async def remove_candidate(
        draft_id: str,
        candidate_id: str,
        session: SessionDep,
        user_id: UserIdDep,
        version: Annotated[int, Query(ge=1)],
    ) -> LearningPathDraftResponse:
        draft = await LearningPathDraftService(session).remove_candidate(
            user_id, draft_id, candidate_id, version=version
        )
        return _to_response(draft)

    return router
