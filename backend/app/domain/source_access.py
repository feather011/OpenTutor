"""Source citation access rules shared by assessment results and the bank.

A citation only shows its text while the resource is still linked to the owning
account's project. Grades, attempts and explanations are unaffected.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.resource import ResourceRow
from app.models.resource_project import ResourceProjectRow

__all__ = ["linked_resource_ids", "sanitize_source"]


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
