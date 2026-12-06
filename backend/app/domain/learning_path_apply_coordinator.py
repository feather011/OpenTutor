"""Version-bound, idempotent application coordinator for learning paths.

The coordinator owns the caller's transaction. It claims a draft version with a
conditional update, runs the no-commit writer, and commits the applied result in
one transaction. The public API only supplies the draft id and expected version.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError, Conflict, ResourceNotFound
from app.core.time import next_updated_at, utc_now
from app.domain.learning_path_apply import AppliedLearningPath, LearningPathApplicationService
from app.models.learning_path import LearningPathDraftRow
from app.models.learning_project import LearningProjectRow

__all__ = ["LearningPathApplyCoordinator", "LearningPathApplyResult"]


@dataclass(frozen=True)
class LearningPathApplyResult:
    draft_id: str
    version: int
    chapter_id: str
    resource_ids: tuple[str, ...]
    node_ids: dict[str, str]
    task_ids: dict[str, str]
    plan_entry_ids: dict[str, str]
    artifact_ids: tuple[str, ...]

    def as_dict(self) -> dict[str, Any]:
        return {
            "draftId": self.draft_id,
            "version": self.version,
            "chapterId": self.chapter_id,
            "resourceIds": list(self.resource_ids),
            "nodeIds": dict(self.node_ids),
            "taskIds": dict(self.task_ids),
            "planEntryIds": dict(self.plan_entry_ids),
            "artifactIds": list(self.artifact_ids),
        }

    @classmethod
    def from_dict(cls, value: dict[str, Any]) -> LearningPathApplyResult:
        return cls(
            draft_id=str(value["draftId"]),
            version=int(value["version"]),
            chapter_id=str(value["chapterId"]),
            resource_ids=tuple(str(item) for item in value.get("resourceIds", ())),
            node_ids={str(key): str(item) for key, item in value.get("nodeIds", {}).items()},
            task_ids={str(key): str(item) for key, item in value.get("taskIds", {}).items()},
            plan_entry_ids={
                str(key): str(item) for key, item in value.get("planEntryIds", {}).items()
            },
            artifact_ids=tuple(str(item) for item in value.get("artifactIds", ())),
        )


class LearningPathApplyCoordinator:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def apply(
        self, user_id: str, draft_id: str, *, expected_version: int
    ) -> LearningPathApplyResult:
        row = await self._find(user_id, draft_id)
        await self._lock_project(user_id, row.project_id)
        row = await self._find(user_id, draft_id)
        already = self._already_applied(row, expected_version)
        if already is not None:
            return already
        if row.status != "draft":
            raise Conflict(
                "学习路径正在应用，请稍后重试",
                code="learning_path_apply_in_progress",
                status_code=409,
            )
        if row.steps_stale:
            raise Conflict(
                "学习路径步骤需要重新生成后再应用",
                code="learning_path_steps_stale",
                status_code=409,
            )
        if row.version != expected_version:
            raise self._version_conflict(row.version)

        claimed = await self._claim(user_id, draft_id, expected_version)
        if claimed is None:
            await self._session.rollback()
            current = await self._find(user_id, draft_id)
            already = self._already_applied(current, expected_version)
            if already is not None:
                return already
            if current.steps_stale:
                raise Conflict(
                    "学习路径步骤需要重新生成后再应用",
                    code="learning_path_steps_stale",
                    status_code=409,
                )
            if current.version != expected_version:
                raise self._version_conflict(current.version)
            raise Conflict(
                "学习路径正在应用，请稍后重试",
                code="learning_path_apply_in_progress",
                status_code=409,
            )

        try:
            applied = await LearningPathApplicationService(self._session).apply_without_commit(
                user_id, draft_id
            )
            result = self._result(draft_id, expected_version, applied)
            await self._session.execute(
                update(LearningPathDraftRow)
                .where(
                    LearningPathDraftRow.id == draft_id,
                    LearningPathDraftRow.user_id == user_id,
                    LearningPathDraftRow.status == "applying",
                )
                .values(
                    status="applied",
                    applied_version=expected_version,
                    applied_at=utc_now(),
                    applied_result=result.as_dict(),
                    updated_at=next_updated_at(claimed.updated_at),
                )
            )
            await self._session.commit()
            return result
        except Exception:
            await self._session.rollback()
            raise

    async def _lock_project(self, user_id: str, project_id: str) -> None:
        """Acquire the project row before draft work (project → draft lock order)."""
        found = await self._session.scalar(
            select(LearningProjectRow.id)
            .where(
                LearningProjectRow.id == project_id,
                LearningProjectRow.user_id == user_id,
            )
            .with_for_update()
        )
        if found is None:
            raise ResourceNotFound("学习项目不存在")

    async def _find(self, user_id: str, draft_id: str) -> LearningPathDraftRow:
        row = await self._session.scalar(
            select(LearningPathDraftRow).where(
                LearningPathDraftRow.id == draft_id,
                LearningPathDraftRow.user_id == user_id,
            )
        )
        if row is None:
            raise ResourceNotFound("学习路径草稿不存在")
        return row

    def _already_applied(
        self, row: LearningPathDraftRow, expected_version: int
    ) -> LearningPathApplyResult | None:
        if row.status != "applied":
            return None
        if row.applied_version != expected_version:
            raise Conflict(
                "学习路径已由另一个版本应用，不能重复应用旧版本",
                code="learning_path_draft_already_applied",
                status_code=409,
                details={"appliedVersion": row.applied_version},
            )
        if not isinstance(row.applied_result, dict):
            raise Conflict(
                "已应用结果不可读取，请新建学习路径",
                code="learning_path_apply_result_missing",
                status_code=409,
            )
        return LearningPathApplyResult.from_dict(row.applied_result)

    async def _claim(
        self, user_id: str, draft_id: str, expected_version: int
    ) -> LearningPathDraftRow | None:
        """Atomically claim the draft; SQLite busy is retried only here."""
        for _ in range(40):
            try:
                result = await self._session.execute(
                    update(LearningPathDraftRow)
                    .where(
                        LearningPathDraftRow.id == draft_id,
                        LearningPathDraftRow.user_id == user_id,
                        LearningPathDraftRow.status == "draft",
                        LearningPathDraftRow.version == expected_version,
                        LearningPathDraftRow.steps_stale.is_(False),
                    )
                    .values(status="applying")
                    .returning(LearningPathDraftRow)
                )
                return result.scalar_one_or_none()
            except OperationalError as exc:
                if "locked" not in str(exc).lower():
                    raise
                await self._session.rollback()
                await asyncio.sleep(0.05)
        raise ApiError(
            "学习路径正在应用，请稍后重试",
            code="learning_path_apply_busy",
            status_code=409,
        )

    @staticmethod
    def _version_conflict(current_version: int) -> Conflict:
        return Conflict(
            "草稿版本已变化，请刷新后再确认",
            code="learning_path_draft_conflict",
            status_code=409,
            details={"version": current_version},
        )

    @staticmethod
    def _result(
        draft_id: str, version: int, applied: AppliedLearningPath
    ) -> LearningPathApplyResult:
        return LearningPathApplyResult(
            draft_id=draft_id,
            version=version,
            chapter_id=applied.chapter_id,
            resource_ids=applied.resource_ids,
            node_ids=applied.node_ids,
            task_ids=applied.task_ids,
            plan_entry_ids=applied.plan_entry_ids,
            artifact_ids=applied.artifact_ids,
        )
