"""Source citation access rules shared by assessment results and the bank.

A citation only shows its text while the resource is still linked to the owning
account's project. Grades, attempts and explanations are unaffected.
"""

from __future__ import annotations

import hashlib
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ResourceNotFound
from app.models.resource import ResourceRow
from app.models.resource_project import ResourceProjectRow

__all__ = ["linked_resource_ids", "sanitize_source", "sanitize_source_verified"]


async def linked_resource_ids(session: AsyncSession, user_id: str, project_id: str) -> set[str]:
    """Resource ids currently linked to this owner's project."""
    return set(
        (
            await session.scalars(
                select(ResourceProjectRow.resource_id)
                .join(ResourceRow, ResourceRow.id == ResourceProjectRow.resource_id)
                .where(
                    ResourceRow.user_id == user_id,
                    ResourceProjectRow.project_id == project_id,
                )
            )
        ).all()
    )


def sanitize_source(source: dict[str, Any] | None, linked: set[str]) -> dict[str, Any] | None:
    """Hide quotes of citations whose resource left the project."""
    if not isinstance(source, dict):
        return source
    citations = source.get("citations")
    if not isinstance(citations, list):
        return source
    cleaned: list[dict[str, Any]] = []
    for citation in citations:
        if not isinstance(citation, dict):
            continue
        resource_id = str(citation.get("resourceId", ""))
        available = resource_id in linked
        cleaned.append(
            {
                **citation,
                "available": available,
                "quote": str(citation.get("quote", "")) if available else "",
                "sourceName": str(citation.get("sourceName", "")) if available else "",
            }
        )
    return {**source, "citations": cleaned}


def _paragraph_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


async def sanitize_source_verified(
    session: AsyncSession,
    user_id: str,
    project_id: str,
    source: dict[str, Any] | None,
    linked: set[str] | None = None,
) -> dict[str, Any] | None:
    """Hide citation text unless the current paragraph still matches its hash.

    Citations without ``textSha256`` keep the older link-only behavior so
    mentor/reading assessments remain compatible. Book-practice citations carry
    a hash and are re-read here: unlinked/deleted → unavailable, changed →
    changed; neither returns the old quote or source name.
    """
    if not isinstance(source, dict):
        return source
    citations = source.get("citations")
    if not isinstance(citations, list):
        return source
    if linked is None:
        linked = await linked_resource_ids(session, user_id, project_id)
    # Imported lazily: resource_text imports resources, which imports knowledge,
    # which imports assessments; a module-level import would close that cycle.
    from app.domain.resource_text import ResourceTextService, ResourceUnreadable

    service = ResourceTextService(session)
    cleaned: list[dict[str, Any]] = []
    for citation in citations:
        if not isinstance(citation, dict):
            continue
        resource_id = str(citation.get("resourceId", ""))
        expected = citation.get("textSha256")
        if not isinstance(expected, str) or not expected:
            available = resource_id in linked
            cleaned.append(
                {
                    **citation,
                    "available": available,
                    "quote": str(citation.get("quote", "")) if available else "",
                    "sourceName": str(citation.get("sourceName", "")) if available else "",
                }
            )
            continue
        paragraph_id = str(citation.get("paragraphId", ""))
        try:
            segment = await service.segment(user_id, resource_id, paragraph_id, project_id)
        except ResourceNotFound:
            cleaned.append(
                {
                    **citation,
                    "available": False,
                    "status": "unavailable",
                    "reason": "资料已删除或移出项目",
                    "quote": "",
                    "sourceName": "",
                }
            )
            continue
        except ResourceUnreadable as error:
            cleaned.append(
                {
                    **citation,
                    "available": False,
                    "status": "unavailable",
                    "reason": error.message,
                    "quote": "",
                    "sourceName": "",
                }
            )
            continue
        if _paragraph_hash(segment.text) != expected:
            cleaned.append(
                {
                    **citation,
                    "available": False,
                    "status": "changed",
                    "reason": "当前正文与生成时不同",
                    "quote": "",
                    "sourceName": "",
                }
            )
            continue
        cleaned.append(
            {
                **citation,
                "available": True,
                "status": "available",
                "reason": None,
                "quote": segment.text,
                "sourceName": segment.source_name,
                "page": segment.page,
            }
        )
    return {**source, "citations": cleaned}
