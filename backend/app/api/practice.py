"""Start a two-question practice from one reading resource.

The mentor runtime supplies generation, but the draft is internal to this flow:
mentor draft preview/confirmation endpoints never expose it.
"""

from typing import Annotated, cast

from fastapi import APIRouter, Depends, Request, Response, status

from app.core.errors import ApiError
from app.core.identity import IdentityResolver
from app.domain.mentor import MentorService
from app.schemas.practice import QuickPracticeRequest, QuickPracticeResponse

__all__ = ["create_practice_router"]


def _service(request: Request) -> MentorService:
    service = getattr(request.app.state, "mentor_service", None)
    if service is None:
        raise ApiError(
            "导师功能尚未启用。",
            code="mentor_runtime_unavailable",
            status_code=503,
        )
    return cast(MentorService, service)


def create_practice_router(identity_resolver: IdentityResolver) -> APIRouter:
    router = APIRouter(prefix="/resources", tags=["practice"])
    UserIdDep = Annotated[str, Depends(identity_resolver)]

    @router.post(
        "/{resource_id}/quick-practice",
        response_model=QuickPracticeResponse,
        status_code=status.HTTP_201_CREATED,
    )
    async def quick_practice(
        resource_id: str,
        payload: QuickPracticeRequest,
        request: Request,
        response: Response,
        user_id: UserIdDep,
    ) -> QuickPracticeResponse:
        assessment_id, created = await _service(request).quick_practice(
            user_id,
            resource_id,
            payload.project_id,
            payload.client_request_id,
        )
        if not created:
            response.status_code = status.HTTP_200_OK
        return QuickPracticeResponse(assessment_id=assessment_id)

    return router
