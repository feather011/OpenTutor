"""One-shot generation of a structured learning-path draft.

Network/model work happens outside any database transaction. The draft is
re-read and CAS-checked before saving, so a model response cannot overwrite a
newer learner edit.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.errors import ApiError
from app.domain.learning_path import LearningPathDraft, LearningPathDraftService
from app.domain.learning_path_generation import (
    build_generation_prompt,
    parse_generation_output,
)

__all__ = ["LearningPathGenerationService"]


class LearningPathGenerationService:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        runtime: Any,
        credentials: Any,
    ) -> None:
        self._session_factory = session_factory
        self._runtime = runtime
        self._credentials = credentials

    async def generate(self, user_id: str, draft_id: str, *, version: int) -> LearningPathDraft:
        async with self._session_factory() as session:
            context = await LearningPathDraftService(session).prepare_generation(
                user_id, draft_id, version=version
            )

        try:
            credential = await self._credentials.load(user_id)
            self._runtime.validate_credential(credential.credential)
            system, user = build_generation_prompt(context)
            raw = await self._runtime.complete(
                system,
                user,
                credential.credential,
                credential.model,
                credential.parameters,
                max_tokens=3_000,
                timeout_seconds=90.0,
            )
        except ApiError as error:
            if error.code in {"mentor_credential_required", "mentor_credential_unavailable"}:
                raise
            raise ApiError(
                "生成学习路径失败，请稍后重试。",
                code="learning_path_generation_failed",
                status_code=502,
                details={"cause": error.code},
            ) from error
        except Exception as exc:
            raise ApiError(
                "生成学习路径失败，请稍后重试。",
                code="learning_path_generation_failed",
                status_code=502,
            ) from exc

        steps = parse_generation_output(raw, context)
        async with self._session_factory() as session:
            service = LearningPathDraftService(session)
            fresh = await service.prepare_generation(user_id, draft_id, version=version)
            allowed = {item.key for item in fresh.evidence}
            return await service.save_generated_steps(
                user_id,
                draft_id,
                version=version,
                steps=steps,
                allowed_source_keys=allowed,
            )
