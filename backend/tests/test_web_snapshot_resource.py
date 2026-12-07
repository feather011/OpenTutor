"""Web snapshot metadata is loaded with its resource and deleted with it."""

from __future__ import annotations

import re
from datetime import UTC, datetime

import pytest
from sqlalchemy import event, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ResourceNotFound
from app.domain.resources import ResourceService
from app.models.resource import ResourceRow
from app.models.web_import import ResourceWebSnapshotRow

USER = "user-a"


def _snapshot(resource_id: str, now: datetime) -> ResourceWebSnapshotRow:
    return ResourceWebSnapshotRow(
        resource_id=resource_id,
        requested_url="https://example.org/article",
        resolved_url="https://example.org/article",
        content_type="text/html; charset=utf-8",
        charset="utf-8",
        text="第一段\n\n第二段",
        text_bytes=len("第一段\n\n第二段".encode()),
        html_sha256="h" * 64,
        text_sha256="t" * 64,
        extractor_version="trafilatura-2.4.0",
        coverage={
            "textChars": 7,
            "truncated": False,
            "truncationReason": None,
        },
        fetched_at=now,
        created_at=now,
    )


@pytest.mark.asyncio
async def test_resource_list_reads_snapshot_metadata_without_the_body(
    migrated_session: AsyncSession,
) -> None:
    now = datetime.now(UTC)
    row = ResourceRow(
        id="r-list",
        user_id=USER,
        title="列表文章",
        type="web",
        source_name="example.org",
        source_url="https://example.org/article",
        summary_basis="none",
        keywords=[],
        created_at=now,
        updated_at=now,
    )
    row.snapshot = _snapshot("r-list", now)
    migrated_session.add(row)
    await migrated_session.commit()

    bind = migrated_session.get_bind()
    engine = getattr(bind, "sync_engine", bind)
    statements: list[str] = []

    def capture(_conn: object, _cursor: object, statement: str, *_args: object) -> None:
        statements.append(statement)

    event.listen(engine, "before_cursor_execute", capture)
    try:
        resources = await ResourceService(migrated_session).list(USER)
    finally:
        event.remove(engine, "before_cursor_execute", capture)

    assert len(resources) == 1
    assert resources[0].web_snapshot is not None
    joined = "\n".join(statements)
    assert "resource_web_snapshots" in joined
    assert re.search(r"resource_web_snapshots\.text(?!_)", joined) is None
    assert "text_bytes" in joined


@pytest.mark.asyncio
async def test_web_snapshot_metadata_is_loaded_and_deleted_with_resource(
    migrated_session: AsyncSession,
) -> None:
    now = datetime.now(UTC)
    row = ResourceRow(
        id="r-web",
        user_id=USER,
        title="示例文章",
        type="web",
        source_name="example.org",
        source_url="https://example.org/article",
        summary_basis="none",
        keywords=[],
        created_at=now,
        updated_at=now,
    )
    row.snapshot = _snapshot("r-web", now)
    migrated_session.add(row)
    await migrated_session.commit()

    service = ResourceService(migrated_session)
    resource = await service.get(USER, "r-web")
    assert resource.file is None
    assert resource.web_snapshot is not None
    assert resource.web_snapshot.resolved_url == "https://example.org/article"
    assert resource.web_snapshot.text_bytes == len("第一段\n\n第二段".encode())
    assert resource.web_snapshot.truncated is False
    assert resource.web_snapshot.text_chars == 7

    listed = await service.list(USER)
    assert [item.id for item in listed] == ["r-web"]
    assert listed[0].web_snapshot is not None

    with pytest.raises(ResourceNotFound):
        await service.get("user-b", "r-web")

    await service.delete(USER, "r-web")
    remaining = await migrated_session.scalar(
        select(func.count()).select_from(ResourceWebSnapshotRow)
    )
    assert remaining == 0
    assert await migrated_session.scalar(select(func.count()).select_from(ResourceRow)) == 0
