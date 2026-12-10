"""Learning-book source snapshots and citation filtering."""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

import pytest
from sqlalchemy import select, update

from app.core.errors import ApiError, Conflict
from app.db.session import create_database
from app.domain.learning_book_sources import (
    LearningBookSourceService,
    SourceEntry,
    SourceSnapshot,
    build_source_snapshot,
    canonicalize_citations,
    filter_book_citations,
    paragraph_hash,
)
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.resources import ResourcePatch, ResourceService
from app.models.learning_book import LearningBookGenerationRunRow, LearningBookRow
from app.models.resource import ResourceFileRow, ResourceRow

TEXT_A = "\n\n".join(
    [
        "第 1 段：判别式 Δ = b² − 4ac。",
        "第 2 段：Δ < 0 时没有实数根。",
        "第 3 段：当 a = 0 时不能使用判别式。",
    ]
)
TEXT_B = "\n\n".join(["B1 段落。", "B2 段落。"])


async def _project(database, name: str) -> str:
    async with database.session_factory() as session:
        project = await ProjectService(session).create_project("user-a", ProjectDraft(name=name))
    return project.id


async def _resource(
    database, project_id: str, name: str, text: str, user_id: str = "user-a"
) -> str:
    async with database.session_factory() as session:
        resource = await ResourceService(session).import_file(
            user_id,
            filename=name,
            content=text.encode("utf-8"),
            project_id=project_id,
        )
    return resource.id


async def _book(
    database, project_id: str, resource_ids: list[str], *, status: str = "outline_draft"
) -> str:
    now = datetime.now(UTC)
    book_id = str(uuid4())
    async with database.session_factory() as session:
        session.add(
            LearningBookRow(
                id=book_id,
                user_id="user-a",
                project_id=project_id,
                goal="目标",
                status=status,
                outline_stale=False,
                selected_resource_ids=resource_ids,
                outline_version=1,
                generation_epoch=0,
                created_at=now,
                updated_at=now,
            )
        )
        await session.commit()
    return book_id


@pytest.mark.asyncio
async def test_snapshot_uses_project_scoped_paragraphs_and_hashes(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    project_id = await _project(database, "项目 A")
    other_project = await _project(database, "项目 B")
    resource_id = await _resource(database, project_id, "a.md", TEXT_A)
    other_id = await _resource(database, other_project, "b.md", TEXT_B)
    try:
        async with database.session_factory() as session:
            snapshot = await build_source_snapshot(
                session, "user-a", project_id, [resource_id, other_id]
            )
        assert len(snapshot.entries) == 3
        assert {entry.resource_id for entry in snapshot.entries} == {resource_id}
        assert [entry.paragraph_id for entry in snapshot.entries] == ["p0", "p1", "p2"]
        assert all(entry.text_sha256 == paragraph_hash(entry.text) for entry in snapshot.entries)
        assert not snapshot.truncated
        assert snapshot.char_count == sum(len(entry.text) for entry in snapshot.entries)
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_snapshot_records_unreadable_and_budget(migrated_database_url: str) -> None:
    database = create_database(migrated_database_url)
    project_id = await _project(database, "项目 A")
    resource_id = await _resource(
        database,
        project_id,
        "long.md",
        "\n\n".join(f"第 {index} 段。" for index in range(20)),
    )
    try:
        async with database.session_factory() as session:
            snapshot = await build_source_snapshot(
                session, "user-a", project_id, [resource_id, "missing-resource"]
            )
        assert len(snapshot.entries) == 12  # SOURCE_EXCERPT_PARAGRAPHS
        assert snapshot.truncated
        assert any(item["resourceId"] == "missing-resource" for item in snapshot.unreadable)
        assert snapshot.as_dict()["resources"][0]["textSha256"]
        assert "text" not in snapshot.as_dict()["resources"][0]
    finally:
        await database.dispose()


def test_citations_use_snapshot_hashes_and_reject_unknown_refs() -> None:
    snapshot = SourceSnapshot(
        entries=(
            SourceEntry(
                resource_id="r-1",
                resource_title="资料",
                source_name="a.md",
                paragraph_id="p0",
                text="原文",
                text_sha256=paragraph_hash("原文"),
                page=None,
            ),
        ),
        unreadable=(),
        truncated=False,
        char_count=2,
    )
    canonical = canonicalize_citations(
        [{"resourceId": "r-1", "paragraphId": "p0", "quote": "模型伪造"}], snapshot
    )
    assert canonical == [
        {
            "resourceId": "r-1",
            "paragraphId": "p0",
            "textSha256": paragraph_hash("原文"),
            "sourceName": "a.md",
            "page": None,
        }
    ]
    with pytest.raises(ApiError) as raised:
        canonicalize_citations([{"resourceId": "r-1", "paragraphId": "p9"}], snapshot)
    assert raised.value.code == "learning_book_citation_invalid"


@pytest.mark.asyncio
async def test_filter_hides_unlinked_deleted_and_changed_sources(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    project_id = await _project(database, "项目 A")
    resource_id = await _resource(database, project_id, "a.md", TEXT_A)
    try:
        async with database.session_factory() as session:
            snapshot = await build_source_snapshot(session, "user-a", project_id, [resource_id])
        canonical = canonicalize_citations(
            [{"resourceId": resource_id, "paragraphId": "p0"}], snapshot
        )
        async with database.session_factory() as session:
            available = await filter_book_citations(session, "user-a", project_id, canonical)
        assert available[0]["status"] == "available"
        assert available[0]["quote"] == "第 1 段：判别式 Δ = b² − 4ac。"

        async with database.session_factory() as session:
            await ResourceService(session).update(
                "user-a", resource_id, ResourcePatch(project_ids=())
            )
        async with database.session_factory() as session:
            unlinked = await filter_book_citations(session, "user-a", project_id, canonical)
        assert unlinked[0]["status"] == "unavailable"
        assert unlinked[0]["quote"] == ""
        assert unlinked[0]["sourceName"] == ""

        async with database.session_factory() as session:
            await ResourceService(session).update(
                "user-a", resource_id, ResourcePatch(project_ids=(project_id,))
            )
        async with database.session_factory() as session:
            await session.execute(
                update(ResourceFileRow)
                .where(ResourceFileRow.resource_id == resource_id)
                .values(content="完全不同的正文".encode())
            )
            await session.commit()
        async with database.session_factory() as session:
            changed = await filter_book_citations(session, "user-a", project_id, canonical)
        assert changed[0]["status"] == "changed"
        assert changed[0]["quote"] == ""

        async with database.session_factory() as session:
            await ResourceService(session).delete("user-a", resource_id)
        async with database.session_factory() as session:
            deleted = await filter_book_citations(session, "user-a", project_id, canonical)
        assert deleted[0]["status"] == "unavailable"
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_selection_change_marks_outline_stale_and_post_confirm_is_locked(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    project_id = await _project(database, "项目 A")
    first = await _resource(database, project_id, "a.md", TEXT_A)
    second = await _resource(database, project_id, "b.md", TEXT_B)
    book_id = await _book(database, project_id, [first])
    try:
        async with database.session_factory() as session:
            row = await LearningBookSourceService(session).select_resources(
                "user-a", book_id, project_id, [first, second]
            )
        assert tuple(row.selected_resource_ids) == (first, second)
        assert row.outline_stale is True
        assert row.outline_version == 2

        async with database.session_factory() as session:
            unchanged = await LearningBookSourceService(session).select_resources(
                "user-a", book_id, project_id, [first, second]
            )
        assert unchanged.outline_version == 2

        async with database.session_factory() as session:
            stored = await session.scalar(
                select(LearningBookRow).where(LearningBookRow.id == book_id)
            )
            assert stored is not None
            stored.status = "confirmed"
            await session.commit()
        async with database.session_factory() as session:
            with pytest.raises(Conflict):
                await LearningBookSourceService(session).select_resources(
                    "user-a", book_id, project_id, [second]
                )
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_selection_rejects_while_outline_run_is_active(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    project_id = await _project(database, "项目 A")
    resource_id = await _resource(database, project_id, "a.md", TEXT_A)
    book_id = await _book(database, project_id, [resource_id])
    now = datetime.now(UTC)
    try:
        async with database.session_factory() as session:
            session.add(
                LearningBookGenerationRunRow(
                    id=str(uuid4()),
                    user_id="user-a",
                    book_id=book_id,
                    chapter_id=None,
                    kind="outline",
                    status="running",
                    claim_token="token",
                    lease_expires_at=now.replace(year=now.year + 1),
                    request_fingerprint="fingerprint",
                    client_request_id="request-1",
                    base_outline_version=1,
                    base_chapter_version=None,
                    sources_snapshot={},
                    result=None,
                    error_code=None,
                    active_outline_book_id=book_id,
                    active_chapter_id=None,
                    created_at=now,
                    updated_at=now,
                )
            )
            await session.commit()
        async with database.session_factory() as session:
            with pytest.raises(Conflict) as raised:
                await LearningBookSourceService(session).select_resources(
                    "user-a", book_id, project_id, [resource_id]
                )
        assert raised.value.code == "learning_book_run_running"
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_selection_rejects_foreign_unlinked_or_unreadable(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    project_id = await _project(database, "项目 A")
    other_project = await _project(database, "项目 B")
    foreign = await _resource(database, other_project, "b.md", TEXT_B)
    resource_id = await _resource(database, project_id, "a.md", TEXT_A)
    book_id = await _book(database, project_id, [resource_id])
    try:
        async with database.session_factory() as session:
            with pytest.raises(ApiError) as raised:
                await LearningBookSourceService(session).select_resources(
                    "user-a", book_id, project_id, [foreign]
                )
            assert raised.value.code == "learning_book_sources_unreadable"

        async with database.session_factory() as session:
            await session.execute(
                update(ResourceRow).where(ResourceRow.id == resource_id).values(user_id="user-b")
            )
            await session.commit()
        async with database.session_factory() as session:
            with pytest.raises(ApiError):
                await LearningBookSourceService(session).select_resources(
                    "user-a", book_id, project_id, [resource_id]
                )
    finally:
        await database.dispose()
