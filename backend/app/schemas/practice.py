"""Quick-practice HTTP contracts started from a reading resource."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import Field

from app.schemas.base import Schema

__all__ = ["QuickPracticeRequest", "QuickPracticeResponse"]


class QuickPracticeRequest(Schema):
    project_id: str
    client_request_id: Annotated[str, Field(min_length=1, max_length=100)]


class QuickPracticeResponse(Schema):
    assessment_id: str
    status: Literal["ready"] = "ready"
