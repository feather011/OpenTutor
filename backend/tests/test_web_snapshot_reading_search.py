"""Reading and project retrieval use the same stored web snapshot text."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.projects import ProjectDraft, ProjectService
from app.domain.resource_search import ResourceSearchService
from app.domain.resource_text import ResourceTextService
from app.models.resource import ResourceRow
from app.models.resource_project import ResourceProjectRow
from app.models.web_import import ResourceWebSnapshotRow

USER = "user-a"
TEXT = "第一段：特征值描述线性变换。\n\n第二段：特征向量方向保持不变。"


async def _setup(session: AsyncSession) -> tuple[str, str]:
    project = await ProjectService(session).create_project(USER, ProjectDraft(name="网页阅读项目"))
    now = datetime.now(UTC)
    resource = ResourceRow(
        id="r-web-read",
        user_id=USER,
        title="快照文章",
        type="web",
        source_name="example.org",
        source_url="https://example.org/article",
        summary_basis="none",
        keywords=[],
        created_at=now,
        updated_at=now,
    )
    resource.snapshot = ResourceWebSnapshotRow(
        resource_id="r-web-read",
        requested_url="https://example.org/article",
        resolved_url="https://example.org/article",
        content_type="text/html; charset=utf-8",
        charset="utf-8",
        text=TEXT,
        text_bytes=len(TEXT.encode()),
        html_sha256="h" * 64,
        text_sha256="t" * 64,
        extractor_version="trafilatura-2.4.0",
        coverage={
            "htmlBytes": 1000,
            "textChars": len(TEXT),
            "paragraphCount": 2,
            "characterLimit": 400_000,
            "paragraphLimit": 5_000,
            "truncated": False,
            "truncationReason": None,
        },
        fetched_at=now,
        created_at=now,
    )
    session.add_all(
        [
            resource,
            ResourceProjectRow(resource_id="r-web-read", project_id=project.id),
        ]
    )
    await session.commit()
    return project.id, resource.id


@pytest.mark.asyncio
async def test_web_snapshot_full_text_and_segment_share_paragraph_ids(
    migrated_session: AsyncSession,
) -> None:
    project_id, resource_id = await _setup(migrated_session)
    text = await ResourceTextService(migrated_session).load(USER, resource_id, project_id)

    assert text.kind == "web"
    assert text.paragraphs == tuple(TEXT.split("\n\n"))
    assert text.web_coverage is not None
    assert text.web_coverage.text_chars == len(TEXT)
    assert text.web_coverage.paragraph_count == 2

    segment = await ResourceTextService(migrated_session).segment(
        USER, resource_id, "p1", project_id
    )
    assert segment.text == text.paragraphs[1]
    assert segment.page is None


@pytest.mark.asyncio
async def test_project_search_finds_web_snapshot_paragraph_and_counts_text_bytes(
    migrated_session: AsyncSession,
) -> None:
    project_id, resource_id = await _setup(migrated_session)
    outcome = await ResourceSearchService(migrated_session).search(USER, project_id, "特征向量方向")

    assert outcome.coverage.searched_resources == 1
    assert len(outcome.hits) == 1
    assert outcome.hits[0].resource_id == resource_id
    assert outcome.hits[0].paragraph_id == "p1"
    assert outcome.hits[0].quote == TEXT.split("\n\n")[1]


@pytest.mark.asyncio
async def test_missing_snapshot_is_unreadable_and_not_searchable(
    migrated_session: AsyncSession,
) -> None:
    project_id, resource_id = await _setup(migrated_session)
    snapshot = await migrated_session.get(ResourceWebSnapshotRow, resource_id)
    assert snapshot is not None
    await migrated_session.delete(snapshot)
    await migrated_session.commit()

    with pytest.raises(Exception) as unreadable:
        await ResourceTextService(migrated_session).load(USER, resource_id, project_id)
    assert getattr(unreadable.value, "reason", None) == "no_file"

    outcome = await ResourceSearchService(migrated_session).search(USER, project_id, "特征向量方向")
    assert outcome.hits == ()
    assert any(item["reason"] == "no_file" for item in outcome.coverage.unreadable)


@pytest.mark.asyncio
async def test_snapshot_uses_saved_text_bytes_for_the_turn_budget(
    migrated_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.domain import resource_search

    project_id, _resource_id = await _setup(migrated_session)
    monkeypatch.setattr(resource_search, "MAX_SOURCE_BYTES", len(TEXT.encode()) - 1)
    outcome = await ResourceSearchService(migrated_session).search(USER, project_id, "特征向量方向")
    assert outcome.hits == ()
    assert outcome.coverage.searched_resources == 0
    assert "byte_limit" in outcome.coverage.reasons
