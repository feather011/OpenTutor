"""Mentor HTTP and SSE routes.

The router only talks to ``app.state.mentor_service``; it owns no AgentScope
import and no direct database access.
"""

from typing import Annotated, Literal, cast

from fastapi import APIRouter, Depends, Query, Request, status
from fastapi.responses import StreamingResponse

from app.core.identity import IdentityResolver
from app.domain.mentor import (
    MentorExerciseDraft,
    MentorMessage,
    MentorService,
    MentorSession,
)
from app.domain.mentor_credentials import CredentialMetadata
from app.schemas.mentor import (
    CredentialProvidersResponse,
    CredentialSaveRequest,
    CredentialTestResponse,
    MentorCitationResponse,
    MentorCredentialListResponse,
    MentorCredentialResponse,
    MentorExerciseCitationResponse,
    MentorExerciseDraftResponse,
    MentorExerciseQuestionResponse,
    MentorExerciseUnreadableResponse,
    MentorMessageCreateRequest,
    MentorMessageListResponse,
    MentorMessageResponse,
    MentorModelCardResponse,
    MentorModelsResponse,
    MentorRetryRequest,
    MentorSessionCreateRequest,
    MentorSessionListResponse,
    MentorSessionResourcesRequest,
    MentorSessionResponse,
    MentorSuggestionBlockResponse,
    MentorSuggestionItemResponse,
    ToolCallResponse,
)

__all__ = ["create_mentor_router"]

SSE_HEADERS = {
    "Cache-Control": "no-cache",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",
}


def _service(request: Request) -> MentorService:
    service = getattr(request.app.state, "mentor_service", None)
    if service is None:
        from app.core.errors import ApiError

        raise ApiError(
            "导师功能尚未启用。",
            code="mentor_runtime_unavailable",
            status_code=503,
        )
    return cast(MentorService, service)


def _session(value: MentorSession) -> MentorSessionResponse:
    return MentorSessionResponse(
        id=value.id,
        project_id=value.project_id,
        project_name=value.project_name,
        title=value.title,
        project_available=value.project_available,
        archived_at=value.archived_at,
        selected_resource_ids=list(value.selected_resource_ids),
        created_at=value.created_at,
        updated_at=value.updated_at,
    )


def _valid_page(value: object) -> int | None:
    """Only a real positive integer is a physical PDF page; drop legacy junk."""
    if isinstance(value, int) and not isinstance(value, bool) and value > 0:
        return value
    return None


def _message(value: MentorMessage) -> MentorMessageResponse:
    return MentorMessageResponse(
        id=value.id,
        role=value.role,
        content=value.content,
        status=value.status,
        error_code=value.error_code,
        tool_calls=[
            ToolCallResponse(
                id=str(call.get("id", "")),
                name=str(call.get("name", "")),
                status=str(call.get("status", "")),
                input_summary=str(call.get("inputSummary", "")),
                result_summary=str(call.get("resultSummary", "")),
                duration_ms=int(call.get("durationMs", 0) or 0),
            )
            for call in value.tool_calls
        ],
        citations=[
            MentorCitationResponse(
                resource_id=str(citation.get("resourceId", "")),
                paragraph_id=str(citation.get("paragraphId", "")),
                quote=str(citation.get("quote", "")),
                source_name=str(citation.get("sourceName", "")),
                page=_valid_page(citation.get("page")),
            )
            for citation in value.citations
        ],
        answer_scope=value.answer_scope,
        teaching_approach=value.teaching_mode,
        answer_resource_ids=list(value.answer_resource_ids),
        answer_focus_resource_id=value.answer_focus_resource_id,
        answer_focus_paragraph_id=value.answer_focus_paragraph_id,
        suggestions=(
            MentorSuggestionBlockResponse(
                as_of=value.suggestions["asOf"],
                date_basis=value.suggestions["dateBasis"],
                status=value.suggestions["status"],
                items=[
                    MentorSuggestionItemResponse(
                        code=item["code"],
                        target_type=item["targetType"],
                        target_id=item["targetId"],
                        title=item["title"],
                        reason=item["reason"],
                        facts=item.get("facts", {}),
                    )
                    for item in value.suggestions.get("items", [])
                ],
                truncated=bool(value.suggestions.get("truncated", False)),
                empty_reason=value.suggestions.get("emptyReason"),
            )
            if value.suggestions is not None
            else None
        ),
        retrieval=value.retrieval,
        created_at=value.created_at,
        completed_at=value.completed_at,
    )


def _exercise_draft(value: MentorExerciseDraft) -> MentorExerciseDraftResponse:
    return MentorExerciseDraftResponse(
        id=value.id,
        session_id=value.session_id,
        project_id=value.project_id,
        status=value.status,
        title=value.title,
        resource_ids=list(value.resource_ids),
        questions=[
            MentorExerciseQuestionResponse(
                prompt=str(question.get("prompt", "")),
                options=[str(option) for option in question.get("options", [])],
                correct_index=int(question.get("correctIndex", 0)),
                explanation=str(question.get("explanation", "")),
                citations=[
                    MentorExerciseCitationResponse(
                        resource_id=str(citation.get("resourceId", "")),
                        paragraph_id=str(citation.get("paragraphId", "")),
                        quote=str(citation.get("quote", "")),
                        source_name=str(citation.get("sourceName", "")),
                        available=citation.get("available", True) is not False,
                    )
                    for citation in question.get("citations", [])
                    if isinstance(citation, dict)
                ],
            )
            for question in value.questions
        ],
        unreadable=[
            MentorExerciseUnreadableResponse(
                resource_id=str(item.get("resourceId", "")),
                reason=str(item.get("reason", "")),
                message=str(item.get("message", "")),
            )
            for item in value.unreadable
        ],
        unavailable_resource_ids=list(value.unavailable_resource_ids),
        assessment_id=value.assessment_id,
        created_at=value.created_at,
        updated_at=value.updated_at,
    )


def _credential(value: CredentialMetadata) -> MentorCredentialResponse:
    return MentorCredentialResponse(
        id=value.id,
        name=value.name,
        provider=value.provider,
        model=value.model,
        parameters=value.parameters,
        is_active=value.is_active,
        format_version=value.format_version,
        key_version=value.key_version,
        updated_at=value.updated_at,
    )


def create_mentor_router(identity_resolver: IdentityResolver) -> APIRouter:
    router = APIRouter(prefix="/mentor", tags=["mentor"])
    UserIdDep = Annotated[str, Depends(identity_resolver)]

    @router.get("/sessions", response_model=MentorSessionListResponse)
    async def list_sessions(
        request: Request,
        user_id: UserIdDep,
        project_id: Annotated[str | None, Query(alias="projectId")] = None,
        limit: Annotated[int, Query(ge=1, le=100)] = 20,
        status_filter: Annotated[Literal["active", "archived"], Query(alias="status")] = "active",
    ) -> MentorSessionListResponse:
        items = await _service(request).list_sessions(
            user_id,
            project_id=project_id,
            limit=limit,
            status=status_filter,
        )
        return MentorSessionListResponse(items=[_session(item) for item in items])

    @router.post(
        "/sessions",
        response_model=MentorSessionResponse,
        status_code=status.HTTP_201_CREATED,
    )
    async def create_session(
        payload: MentorSessionCreateRequest,
        request: Request,
        user_id: UserIdDep,
    ) -> MentorSessionResponse:
        value = await _service(request).create_session(user_id, payload.project_id, payload.title)
        return _session(value)

    @router.get("/sessions/{session_id}", response_model=MentorSessionResponse)
    async def get_session(
        session_id: str, request: Request, user_id: UserIdDep
    ) -> MentorSessionResponse:
        return _session(await _service(request).get_session(user_id, session_id))

    @router.post(
        "/sessions/{session_id}/archive",
        response_model=MentorSessionResponse,
    )
    async def archive_session(
        session_id: str, request: Request, user_id: UserIdDep
    ) -> MentorSessionResponse:
        return _session(await _service(request).archive_session(user_id, session_id))

    @router.post(
        "/sessions/{session_id}/restore",
        response_model=MentorSessionResponse,
    )
    async def restore_session(
        session_id: str, request: Request, user_id: UserIdDep
    ) -> MentorSessionResponse:
        return _session(await _service(request).restore_session(user_id, session_id))

    @router.put("/sessions/{session_id}/resources", response_model=MentorSessionResponse)
    async def set_session_resources(
        session_id: str,
        payload: MentorSessionResourcesRequest,
        request: Request,
        user_id: UserIdDep,
    ) -> MentorSessionResponse:
        """Replace the resources this session's mentor may read."""
        value = await _service(request).set_resources(user_id, session_id, payload.resource_ids)
        return _session(value)

    @router.post(
        "/sessions/{session_id}/exercise-drafts",
        response_model=MentorExerciseDraftResponse,
        status_code=status.HTTP_201_CREATED,
    )
    async def create_exercise_draft(
        session_id: str,
        request: Request,
        user_id: UserIdDep,
    ) -> MentorExerciseDraftResponse:
        """Generate a two-question draft from the session's selected resources.

        Only a validated draft is stored; no assessment exists before the
        learner confirms it.
        """
        value = await _service(request).generate_exercise_draft(user_id, session_id)
        return _exercise_draft(value)

    @router.post(
        "/exercise-drafts/{draft_id}/confirm",
        response_model=MentorExerciseDraftResponse,
    )
    async def confirm_exercise_draft(
        draft_id: str,
        request: Request,
        user_id: UserIdDep,
    ) -> MentorExerciseDraftResponse:
        """Create the assessment once; repeat calls return the same one."""
        value = await _service(request).confirm_exercise_draft(user_id, draft_id)
        return _exercise_draft(value)

    @router.get(
        "/exercise-drafts/{draft_id}",
        response_model=MentorExerciseDraftResponse,
    )
    async def get_exercise_draft(
        draft_id: str,
        request: Request,
        user_id: UserIdDep,
    ) -> MentorExerciseDraftResponse:
        value = await _service(request).get_exercise_draft(user_id, draft_id)
        return _exercise_draft(value)

    @router.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
    async def delete_session(session_id: str, request: Request, user_id: UserIdDep) -> None:
        await _service(request).delete_session(user_id, session_id)

    @router.get(
        "/sessions/{session_id}/messages",
        response_model=MentorMessageListResponse,
    )
    async def list_messages(
        session_id: str,
        request: Request,
        user_id: UserIdDep,
        before: Annotated[str | None, Query()] = None,
        limit: Annotated[int, Query(ge=1, le=100)] = 50,
    ) -> MentorMessageListResponse:
        items, has_more, next_before, running = await _service(request).list_messages(
            user_id, session_id, before=before, limit=limit
        )
        return MentorMessageListResponse(
            items=[_message(item) for item in items],
            has_more=has_more,
            next_before=next_before,
            running=running,
        )

    @router.post("/sessions/{session_id}/messages")
    async def send_message(
        session_id: str,
        payload: MentorMessageCreateRequest,
        request: Request,
        user_id: UserIdDep,
    ) -> StreamingResponse:
        handle = await _service(request).start_message(
            user_id,
            session_id,
            payload.content,
            client_message_id=payload.client_message_id,
            answer_scope=payload.answer_scope,
            teaching_approach=payload.teaching_approach,
            focus_resource_id=payload.focus.resource_id if payload.focus else None,
            focus_paragraph_id=payload.focus.paragraph_id if payload.focus else None,
            client_timezone=payload.client_timezone,
        )
        return StreamingResponse(
            _service(request).stream_run(handle),
            media_type="text/event-stream",
            headers=SSE_HEADERS,
        )

    @router.post("/sessions/{session_id}/messages/{message_id}/retry")
    async def retry_message(
        session_id: str,
        message_id: str,
        request: Request,
        user_id: UserIdDep,
        payload: MentorRetryRequest | None = None,
    ) -> StreamingResponse:
        handle = await _service(request).retry_message(
            user_id,
            session_id,
            message_id,
            client_timezone=payload.client_timezone if payload else None,
        )
        return StreamingResponse(
            _service(request).stream_run(handle),
            media_type="text/event-stream",
            headers=SSE_HEADERS,
        )

    @router.post(
        "/sessions/{session_id}/interrupt",
        status_code=status.HTTP_202_ACCEPTED,
    )
    async def interrupt_session(
        session_id: str, request: Request, user_id: UserIdDep
    ) -> dict[str, str]:
        await _service(request).interrupt(user_id, session_id)
        return {"sessionId": session_id, "status": "accepted"}

    @router.get("/credentials", response_model=MentorCredentialListResponse)
    async def list_credentials(
        request: Request, user_id: UserIdDep
    ) -> MentorCredentialListResponse:
        items = await _service(request).credentials(user_id)
        active = next((item for item in items if item.is_active), None)
        return MentorCredentialListResponse(
            items=[_credential(item) for item in items],
            active_id=active.id if active else None,
        )

    @router.post(
        "/credentials",
        response_model=MentorCredentialResponse,
        status_code=status.HTTP_201_CREATED,
    )
    async def create_credential(
        payload: CredentialSaveRequest,
        request: Request,
        user_id: UserIdDep,
    ) -> MentorCredentialResponse:
        value = await _service(request).create_credential(
            user_id,
            payload.credential,
            payload.model,
            payload.parameters,
            payload.name,
        )
        return _credential(value)

    @router.post("/credentials/test", response_model=CredentialTestResponse)
    async def test_credential(
        payload: CredentialSaveRequest,
        request: Request,
        user_id: UserIdDep,
    ) -> CredentialTestResponse:
        del user_id
        latency_ms = await _service(request).test_credential(
            payload.credential, payload.model, payload.parameters
        )
        return CredentialTestResponse(ok=True, latency_ms=latency_ms)

    @router.get("/credentials/providers", response_model=CredentialProvidersResponse)
    async def list_providers(request: Request, user_id: UserIdDep) -> CredentialProvidersResponse:
        del user_id
        return CredentialProvidersResponse(providers=_service(request).provider_schemas())

    @router.get("/credentials/models", response_model=MentorModelsResponse)
    async def list_models(
        provider: Annotated[str, Query(min_length=1, max_length=50)],
        request: Request,
        user_id: UserIdDep,
    ) -> MentorModelsResponse:
        del user_id
        cards = _service(request).model_cards(provider)
        return MentorModelsResponse(models=[MentorModelCardResponse(**card) for card in cards])

    @router.patch(
        "/credentials/{credential_id}",
        response_model=MentorCredentialResponse,
    )
    async def update_credential(
        credential_id: str,
        payload: CredentialSaveRequest,
        request: Request,
        user_id: UserIdDep,
    ) -> MentorCredentialResponse:
        value = await _service(request).update_credential(
            user_id,
            credential_id,
            payload.credential,
            payload.model,
            payload.parameters,
            payload.name,
        )
        return _credential(value)

    @router.post(
        "/credentials/{credential_id}/activate",
        response_model=MentorCredentialResponse,
    )
    async def activate_credential(
        credential_id: str, request: Request, user_id: UserIdDep
    ) -> MentorCredentialResponse:
        value = await _service(request).activate_credential(user_id, credential_id)
        return _credential(value)

    @router.delete(
        "/credentials/{credential_id}",
        status_code=status.HTTP_204_NO_CONTENT,
    )
    async def delete_credential(credential_id: str, request: Request, user_id: UserIdDep) -> None:
        await _service(request).delete_credential(user_id, credential_id)

    return router
