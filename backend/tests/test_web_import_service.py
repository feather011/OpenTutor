"""Web preview service concurrency and expiry boundaries."""

from __future__ import annotations

import asyncio
from datetime import timedelta
from typing import Any, cast

import pytest
from sqlalchemy import CursorResult, delete, func, select, update

from app.core.errors import ApiError, Conflict, ResourceNotFound
from app.core.time import ensure_utc, utc_now
from app.db.session import Database, create_database
from app.domain import web_import
from app.domain.resources import ResourceService
from app.domain.web_import import ConfirmResult, WebImportService, WebPreview
from app.models.learning_project import LearningProjectRow
from app.models.resource import ResourceRow
from app.models.web_import import ResourceWebSnapshotRow, WebImportCandidateRow
from tests.public_dns_double import public_web_dns


class FakeWriter:
    def __init__(self, peer: tuple[str, int]) -> None:
        self._peer = peer

    def get_extra_info(self, name: str) -> object:
        return self._peer if name == "peername" else None

    def write(self, _value: bytes) -> None:
        return None

    async def drain(self) -> None:
        return None

    def close(self) -> None:
        return None

    async def wait_closed(self) -> None:
        return None


def make_connection(
    body: bytes = (
        "<html><head><title>并发文章</title></head><body><article>"
        "<h1>并发文章</h1><p>这是一段足够长的中文正文，用来验证并发预览创建不会超过上限。</p>"
        "<p>第二段继续提供正文，避免提取器把页面当成空内容。</p>"
        "</article></body></html>"
    ).encode(),
    content_type: str = "text/html; charset=utf-8",
) -> object:
    response = (
        f"HTTP/1.1 200 OK\r\nContent-Length: {len(body)}\r\nContent-Type: {content_type}\r\n\r\n"
    ).encode("ascii") + body

    async def factory(
        host: str, port: int, **_kwargs: object
    ) -> tuple[asyncio.StreamReader, FakeWriter]:
        reader = asyncio.StreamReader()
        reader.feed_data(response)
        reader.feed_eof()
        return reader, FakeWriter((host, port))

    return factory


@pytest.mark.asyncio
async def test_capacity_is_atomic_across_connections(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(web_import, "MAX_PENDING_PREVIEWS", 1)
    database = create_database(migrated_database_url)

    async def one() -> WebPreview:
        async with database.session_factory() as session:
            return await WebImportService(
                session,
                connection_factory=make_connection(),  # type: ignore[arg-type]
            ).preview("user-a", "https://example.org/article")

    with public_web_dns(monkeypatch):
        results = await asyncio.gather(one(), one(), return_exceptions=True)

    successes = [item for item in results if not isinstance(item, BaseException)]
    failures = [item for item in results if isinstance(item, BaseException)]
    assert len(successes) == 1
    assert len(failures) == 1
    assert isinstance(failures[0], Conflict)
    assert failures[0].code == "web_preview_capacity_reached"

    async with database.session_factory() as session:
        count = await session.scalar(select(func.count()).select_from(WebImportCandidateRow))
        assert count == 1
    await database.dispose()


@pytest.mark.asyncio
async def test_expired_candidate_is_hidden_and_cannot_be_reopened(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    now = utc_now()
    try:
        async with database.session_factory() as session:
            session.add(
                WebImportCandidateRow(
                    id="c-expired",
                    user_id="user-a",
                    project_id=None,
                    requested_url="https://example.org/a",
                    resolved_url="https://example.org/a",
                    title="过期",
                    source_name="example.org",
                    content_type="text/html",
                    charset="utf-8",
                    text="正文",
                    excerpt="正文",
                    text_bytes=6,
                    html_sha256="h" * 64,
                    text_sha256="t" * 64,
                    extractor_version="trafilatura-2.4.0",
                    coverage={"textChars": 2, "paragraphCount": 1, "truncated": False},
                    status="pending",
                    fetched_at=now - timedelta(hours=1),
                    expires_at=now - timedelta(minutes=1),
                    created_at=now - timedelta(hours=1),
                )
            )
            await session.commit()

        async with database.session_factory() as session:
            service = WebImportService(session)
            assert await service.list_previews("user-a") == []
            with pytest.raises(ApiError) as expired:
                await service.get_preview("user-a", "c-expired")
            assert expired.value.code == "web_preview_expired"
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_fetch_failures_map_to_stable_preview_codes(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(migrated_database_url)

    try:
        async with database.session_factory() as session:
            service = WebImportService(
                session,
                connection_factory=make_connection(  # type: ignore[arg-type]
                    b"<html><body><div id='app'></div></body></html>"
                ),
            )
            with public_web_dns(monkeypatch), pytest.raises(ApiError) as no_content:
                await service.preview("user-a", "https://example.org/article")
            assert no_content.value.code == "web_preview_no_content"

        async with database.session_factory() as session:
            service = WebImportService(
                session,
                connection_factory=make_connection(  # type: ignore[arg-type]
                    b"%PDF-1.7", "application/pdf"
                ),
            )
            with public_web_dns(monkeypatch), pytest.raises(ApiError) as unsupported:
                await service.preview("user-a", "https://example.org/article")
            assert unsupported.value.code == "web_preview_unsupported_content"
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_cancel_uses_a_conditional_update_and_does_not_overwrite_confirmed(
    migrated_database_url: str,
) -> None:
    from sqlalchemy import update

    database = create_database(migrated_database_url)
    now = utc_now()
    try:
        async with database.session_factory() as session:
            session.add(
                WebImportCandidateRow(
                    id="c-race",
                    user_id="user-a",
                    project_id=None,
                    requested_url="https://example.org/a",
                    resolved_url="https://example.org/a",
                    title="竞态",
                    source_name="example.org",
                    content_type="text/html",
                    charset="utf-8",
                    text="正文",
                    excerpt="正文",
                    text_bytes=6,
                    html_sha256="h" * 64,
                    text_sha256="t" * 64,
                    extractor_version="trafilatura-2.4.0",
                    coverage={"textChars": 2, "paragraphCount": 1, "truncated": False},
                    status="pending",
                    fetched_at=now,
                    expires_at=now + timedelta(minutes=30),
                    created_at=now,
                )
            )
            await session.commit()

        # Confirmation wins first: cancel must observe it and refuse.
        async with database.session_factory() as session:
            result = await session.execute(
                update(WebImportCandidateRow)
                .where(
                    WebImportCandidateRow.id == "c-race",
                    WebImportCandidateRow.status == "pending",
                )
                .values(status="confirmed", confirmed_resource_id="r-1")
            )
            assert cast(CursorResult[Any], result).rowcount == 1
            await session.commit()

        async with database.session_factory() as session:
            with pytest.raises(Conflict) as already:
                await WebImportService(session).cancel_preview("user-a", "c-race")
            assert already.value.code == "web_preview_already_confirmed"
        async with database.session_factory() as session:
            status = await session.scalar(
                select(WebImportCandidateRow.status).where(WebImportCandidateRow.id == "c-race")
            )
            assert status == "confirmed"

        # Cancellation wins first: a later conditional confirm cannot overwrite it.
        async with database.session_factory() as session:
            session.add(
                WebImportCandidateRow(
                    id="c-cancel-first",
                    user_id="user-a",
                    project_id=None,
                    requested_url="https://example.org/b",
                    resolved_url="https://example.org/b",
                    title="取消先行",
                    source_name="example.org",
                    content_type="text/html",
                    charset="utf-8",
                    text="正文",
                    excerpt="正文",
                    text_bytes=6,
                    html_sha256="h" * 64,
                    text_sha256="t" * 64,
                    extractor_version="trafilatura-2.4.0",
                    coverage={"textChars": 2, "paragraphCount": 1, "truncated": False},
                    status="pending",
                    fetched_at=now,
                    expires_at=now + timedelta(minutes=30),
                    created_at=now,
                )
            )
            await session.commit()
        async with database.session_factory() as session:
            await WebImportService(session).cancel_preview("user-a", "c-cancel-first")
        async with database.session_factory() as session:
            result = await session.execute(
                update(WebImportCandidateRow)
                .where(
                    WebImportCandidateRow.id == "c-cancel-first",
                    WebImportCandidateRow.status == "pending",
                )
                .values(status="confirmed", confirmed_resource_id="r-2")
            )
            assert cast(CursorResult[Any], result).rowcount == 0
            await session.commit()
        async with database.session_factory() as session:
            assert (
                await session.scalar(
                    select(WebImportCandidateRow.status).where(
                        WebImportCandidateRow.id == "c-cancel-first"
                    )
                )
                == "cancelled"
            )
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_project_deleted_during_fetch_rejects_candidate(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.domain.projects import ProjectDraft, ProjectService
    from app.domain.web_document import WebCoverage, WebDocument

    database = create_database(migrated_database_url)
    started = asyncio.Event()
    release = asyncio.Event()
    now = utc_now()

    document = WebDocument(
        requested_url="https://example.org/article",
        resolved_url="https://example.org/article",
        title="暂停文章",
        source_name="example.org",
        charset="utf-8",
        content_type="text/html",
        text="正文段落",
        excerpt="正文段落",
        text_bytes=len("正文段落".encode()),
        html_sha256="h" * 64,
        text_sha256="t" * 64,
        extractor_version="trafilatura-2.4.0",
        fetched_at=now,
        coverage=WebCoverage(
            html_bytes=100,
            text_chars=4,
            paragraph_count=1,
            character_limit=400_000,
            paragraph_limit=5_000,
            truncated=False,
            truncation_reason=None,
        ),
    )

    async def paused_fetch(_url: str, **_kwargs: object) -> WebDocument:
        started.set()
        await release.wait()
        return document

    monkeypatch.setattr(web_import, "fetch_web_document", paused_fetch)
    try:
        async with database.session_factory() as session:
            project = await ProjectService(session).create_project(
                "user-a", ProjectDraft(name="待删除项目")
            )

        async def run_preview() -> WebPreview | Exception:
            async with database.session_factory() as session:
                try:
                    return await WebImportService(session).preview(
                        "user-a",
                        "https://example.org/article",
                        project_id=project.id,
                    )
                except Exception as error:
                    return error

        task = asyncio.create_task(run_preview())
        await asyncio.wait_for(started.wait(), timeout=2)
        async with database.session_factory() as session:
            await ProjectService(session).delete_project("user-a", project.id)
        release.set()
        result = await asyncio.wait_for(task, timeout=5)
        assert isinstance(result, ResourceNotFound)
        assert result.code == "web_preview_project_unavailable"
        async with database.session_factory() as session:
            count = await session.scalar(select(func.count()).select_from(WebImportCandidateRow))
            assert count == 0
    finally:
        await database.dispose()


async def _preview_candidate(
    database: Database,
    url: str = "https://example.org/article",
    project_id: str | None = None,
) -> WebPreview:
    async with database.session_factory() as session:
        return await WebImportService(
            session,
            connection_factory=make_connection(),  # type: ignore[arg-type]
        ).preview("user-a", url, project_id=project_id)


@pytest.mark.asyncio
async def test_concurrent_confirm_creates_one_resource(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(migrated_database_url)
    monkeypatch.setattr(web_import, "_LOCK_RETRIES", 30)

    with public_web_dns(monkeypatch):
        preview = await _preview_candidate(database)

    async def confirm() -> ConfirmResult | Exception:
        async with database.session_factory() as session:
            try:
                return await WebImportService(session).confirm_candidate("user-a", preview.id)
            except Exception as error:
                return error

    results = await asyncio.wait_for(asyncio.gather(confirm(), confirm()), timeout=10)

    successes = [item for item in results if not isinstance(item, BaseException)]
    failures = [item for item in results if isinstance(item, BaseException)]
    assert failures == []
    assert sum(1 for item in successes if item.created) == 1
    assert len({item.resource.id for item in successes}) == 1
    async with database.session_factory() as session:
        assert await session.scalar(select(func.count()).select_from(ResourceRow)) == 1
        assert await session.scalar(select(func.count()).select_from(ResourceWebSnapshotRow)) == 1
        assert (
            await session.scalar(
                select(WebImportCandidateRow.status).where(WebImportCandidateRow.id == preview.id)
            )
            == "confirmed"
        )
    await database.dispose()


@pytest.mark.asyncio
async def test_confirm_holding_the_claim_blocks_cancel_until_commit(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(migrated_database_url)
    monkeypatch.setattr(web_import, "_LOCK_RETRIES", 30)
    claim_held = asyncio.Event()
    release = asyncio.Event()

    with public_web_dns(monkeypatch):
        preview = await _preview_candidate(database)

    original_create = ResourceService.create_without_commit

    async def paused_create(self, user_id, draft):
        claim_held.set()
        await release.wait()
        return await original_create(self, user_id, draft)

    monkeypatch.setattr(ResourceService, "create_without_commit", paused_create)

    async def confirm() -> ConfirmResult | Exception:
        async with database.session_factory() as session:
            try:
                return await WebImportService(session).confirm_candidate("user-a", preview.id)
            except Exception as error:
                return error

    async def cancel() -> str | Exception:
        await asyncio.sleep(0.05)
        async with database.session_factory() as session:
            try:
                await WebImportService(session).cancel_preview("user-a", preview.id)
                return "cancelled"
            except Exception as error:
                return error

    confirm_task = asyncio.create_task(confirm())
    await asyncio.wait_for(claim_held.wait(), timeout=5)
    cancel_task = asyncio.create_task(cancel())
    await asyncio.sleep(0.05)
    assert not cancel_task.done()
    release.set()
    confirmed = await asyncio.wait_for(confirm_task, timeout=10)
    cancelled = await asyncio.wait_for(cancel_task, timeout=10)
    assert not isinstance(confirmed, BaseException)
    assert confirmed.created is True
    assert isinstance(cancelled, Conflict)
    assert cancelled.code == "web_preview_already_confirmed"
    async with database.session_factory() as session:
        assert await session.scalar(select(func.count()).select_from(ResourceRow)) == 1
    await database.dispose()


@pytest.mark.asyncio
async def test_uncommitted_project_delete_makes_confirm_wait_then_fail(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.domain.projects import ProjectDraft, ProjectService

    database = create_database(migrated_database_url)
    monkeypatch.setattr(web_import, "_LOCK_RETRIES", 30)

    async with database.session_factory() as session:
        project = await ProjectService(session).create_project(
            "user-a", ProjectDraft(name="删除中项目")
        )
    with public_web_dns(monkeypatch):
        preview = await _preview_candidate(database, project_id=project.id)

    deletion = database.session_factory()
    session = await deletion.__aenter__()
    try:
        await session.execute(delete(LearningProjectRow).where(LearningProjectRow.id == project.id))

        async def confirm() -> str | Exception:
            async with database.session_factory() as confirm_session:
                try:
                    await WebImportService(confirm_session).confirm_candidate("user-a", preview.id)
                    return "confirmed"
                except Exception as error:
                    return error

        task = asyncio.create_task(confirm())
        await asyncio.sleep(0.05)
        assert not task.done()
        await session.commit()
        result = await asyncio.wait_for(task, timeout=10)
        assert isinstance(result, ResourceNotFound)
        assert result.code == "web_preview_project_unavailable"
    finally:
        await deletion.__aexit__(None, None, None)

    async with database.session_factory() as session:
        assert await session.scalar(select(func.count()).select_from(ResourceRow)) == 0
        assert (
            await session.scalar(
                select(WebImportCandidateRow.status).where(WebImportCandidateRow.id == preview.id)
            )
            == "pending"
        )
    await database.dispose()


@pytest.mark.asyncio
async def test_hash_mismatch_rejects_confirmation_without_creating(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(migrated_database_url)
    monkeypatch.setattr(web_import, "_LOCK_RETRIES", 5)

    with public_web_dns(monkeypatch):
        preview = await _preview_candidate(database)

    async with database.session_factory() as session:
        await session.execute(
            update(WebImportCandidateRow)
            .where(WebImportCandidateRow.id == preview.id)
            .values(text="被篡改的正文")
        )
        await session.commit()

    async with database.session_factory() as session:
        with pytest.raises(Conflict) as mismatch:
            await WebImportService(session).confirm_candidate("user-a", preview.id)
        assert mismatch.value.code == "web_preview_hash_mismatch"

    async with database.session_factory() as session:
        assert await session.scalar(select(func.count()).select_from(ResourceRow)) == 0
        assert (
            await session.scalar(
                select(WebImportCandidateRow.status).where(WebImportCandidateRow.id == preview.id)
            )
            == "pending"
        )
    await database.dispose()


@pytest.mark.asyncio
async def test_reimport_creates_a_new_snapshot_and_keeps_the_old_one(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(migrated_database_url)
    monkeypatch.setattr(web_import, "_LOCK_RETRIES", 5)

    with public_web_dns(monkeypatch):
        first_preview = await _preview_candidate(database)
    async with database.session_factory() as session:
        first = await WebImportService(session).confirm_candidate("user-a", first_preview.id)

    second_body = (
        "<html><head><title>第二版文章</title></head><body><article>"
        "<h1>第二版文章</h1><p>第二版正文已经更新，仍然包含足够长的中文段落用于提取。</p>"
        "<p>第二段继续提供内容，避免被当成噪声。</p></article></body></html>"
    ).encode()
    async with database.session_factory() as session:
        service = WebImportService(
            session,
            connection_factory=make_connection(  # type: ignore[arg-type]
                second_body
            ),
        )
        with public_web_dns(monkeypatch):
            second_preview = await service.preview("user-a", "https://example.org/article")
    async with database.session_factory() as session:
        second = await WebImportService(session).confirm_candidate("user-a", second_preview.id)

    assert first.resource.id != second.resource.id
    async with database.session_factory() as session:
        old_text = await session.scalar(
            select(ResourceWebSnapshotRow.text).where(
                ResourceWebSnapshotRow.resource_id == first.resource.id
            )
        )
        new_text = await session.scalar(
            select(ResourceWebSnapshotRow.text).where(
                ResourceWebSnapshotRow.resource_id == second.resource.id
            )
        )
        assert old_text is not None
        assert "并发文章" in old_text
        assert new_text is not None
        assert "第二版正文" in new_text
        assert await session.scalar(select(func.count()).select_from(ResourceRow)) == 2
    await database.dispose()


@pytest.mark.asyncio
async def test_expiry_crossing_a_lock_wait_is_rechecked_after_claim(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    from sqlalchemy import update

    from app.models.web_import import WebPreviewQuotaRow

    database = create_database(migrated_database_url)
    monkeypatch.setattr(web_import, "_LOCK_RETRIES", 5)

    with public_web_dns(monkeypatch):
        preview = await _preview_candidate(database)

    async with database.session_factory() as session:
        await session.execute(
            update(WebImportCandidateRow)
            .where(WebImportCandidateRow.id == preview.id)
            .values(expires_at=utc_now() + timedelta(seconds=0.5))
        )
        await session.commit()

    holder = database.session_factory()
    holder_session = await holder.__aenter__()
    try:
        await holder_session.execute(
            update(WebPreviewQuotaRow)
            .where(WebPreviewQuotaRow.user_id == "user-a")
            .values(touched_at=utc_now())
        )

        async def confirm() -> str | Exception:
            async with database.session_factory() as session:
                try:
                    await WebImportService(session).confirm_candidate("user-a", preview.id)
                    return "confirmed"
                except Exception as error:
                    return error

        task = asyncio.create_task(confirm())
        await asyncio.sleep(0.6)
        assert not task.done()
        await holder_session.commit()
        result = await asyncio.wait_for(task, timeout=10)
    finally:
        await holder.__aexit__(None, None, None)

    assert isinstance(result, ApiError)
    assert result.code == "web_preview_expired"
    async with database.session_factory() as session:
        assert await session.scalar(select(func.count()).select_from(ResourceRow)) == 0
        assert await session.scalar(select(func.count()).select_from(ResourceWebSnapshotRow)) == 0
        assert (
            await session.scalar(
                select(WebImportCandidateRow.status).where(WebImportCandidateRow.id == preview.id)
            )
            == "pending"
        )
    await database.dispose()


@pytest.mark.asyncio
async def test_confirmed_replay_ignores_candidate_ttl(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(migrated_database_url)
    monkeypatch.setattr(web_import, "_LOCK_RETRIES", 5)

    with public_web_dns(monkeypatch):
        preview = await _preview_candidate(database)
    async with database.session_factory() as session:
        first = await WebImportService(session).confirm_candidate("user-a", preview.id)

    async with database.session_factory() as session:
        await session.execute(
            update(WebImportCandidateRow)
            .where(WebImportCandidateRow.id == preview.id)
            .values(expires_at=utc_now() - timedelta(hours=1))
        )
        await session.commit()

    async with database.session_factory() as session:
        replay = await WebImportService(session).confirm_candidate("user-a", preview.id)
    assert replay.created is False
    assert replay.resource.id == first.resource.id
    await database.dispose()


@pytest.mark.asyncio
async def test_duplicate_confirm_after_project_delete_replays_confirmed_resource(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.domain.projects import ProjectDraft, ProjectService
    from app.models.activity import ActivityRow
    from app.models.resource_project import ResourceProjectRow

    database = create_database(migrated_database_url)
    first_held, first_release = asyncio.Event(), asyncio.Event()
    second_at_lock, second_release = asyncio.Event(), asyncio.Event()
    original_create = ResourceService.create_without_commit
    original_lock = WebImportService._lock_project

    async def paused_create(self, user_id, draft):
        first_held.set()
        await first_release.wait()
        return await original_create(self, user_id, draft)

    async def paused_second_lock(self, user_id, project_id):
        task = asyncio.current_task()
        if task is not None and task.get_name() == "duplicate-confirm":
            second_at_lock.set()
            await second_release.wait()
        return await original_lock(self, user_id, project_id)

    try:
        async with database.session_factory() as session:
            project = await ProjectService(session).create_project(
                "user-a", ProjectDraft(name="确认删除竞争")
            )
        with public_web_dns(monkeypatch):
            preview = await _preview_candidate(database, project_id=project.id)
        monkeypatch.setattr(ResourceService, "create_without_commit", paused_create)
        monkeypatch.setattr(WebImportService, "_lock_project", paused_second_lock)

        async def confirm() -> object:
            async with database.session_factory() as session:
                try:
                    return await WebImportService(session).confirm_candidate("user-a", preview.id)
                except Exception as error:
                    return error

        first = asyncio.create_task(confirm(), name="first-confirm")
        await asyncio.wait_for(first_held.wait(), timeout=5)
        second = asyncio.create_task(confirm(), name="duplicate-confirm")
        await asyncio.wait_for(second_at_lock.wait(), timeout=5)
        first_release.set()
        first_result = await asyncio.wait_for(first, timeout=10)
        assert isinstance(first_result, ConfirmResult) and first_result.created
        async with database.session_factory() as session:
            await ProjectService(session).delete_project("user-a", project.id)
        second_release.set()
        second_result = await asyncio.wait_for(second, timeout=10)
    finally:
        first_release.set()
        second_release.set()
        await database.dispose()

    assert isinstance(second_result, ConfirmResult), (
        f"duplicate returned {getattr(second_result, 'code', second_result)}"
    )
    assert second_result.resource.id == first_result.resource.id
    async with database.session_factory() as session:
        assert (
            await session.scalar(
                select(WebImportCandidateRow.status).where(WebImportCandidateRow.id == preview.id)
            )
            == "confirmed"
        )
        assert await session.scalar(select(func.count()).select_from(ResourceRow)) == 1
        assert await session.scalar(select(func.count()).select_from(ResourceWebSnapshotRow)) == 1
        assert await session.scalar(select(func.count()).select_from(ResourceProjectRow)) == 0
        resource_activity = await session.scalar(
            select(ActivityRow).where(ActivityRow.kind == "resource")
        )
        assert resource_activity is not None
        assert resource_activity.project_id == project.id


@pytest.mark.asyncio
async def test_quota_wait_crossing_candidate_expiry_rechecks_after_lock(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    from sqlalchemy import update

    from app.models.web_import import WebPreviewQuotaRow

    monkeypatch.setattr(web_import, "MAX_PENDING_PREVIEWS", 1)
    monkeypatch.setattr(web_import, "_LOCK_RETRIES", 10)
    database = create_database(migrated_database_url)
    try:
        with public_web_dns(monkeypatch):
            old = await _preview_candidate(database)
        async with database.session_factory() as session:
            await session.execute(
                update(WebImportCandidateRow)
                .where(WebImportCandidateRow.id == old.id)
                .values(expires_at=utc_now() + timedelta(seconds=0.5))
            )
            await session.commit()

        holder = database.session_factory()
        holder_session = await holder.__aenter__()
        try:
            await holder_session.execute(
                update(WebPreviewQuotaRow)
                .where(WebPreviewQuotaRow.user_id == "user-a")
                .values(touched_at=utc_now())
            )

            async def preview() -> object:
                async with database.session_factory() as session:
                    try:
                        return await WebImportService(
                            session,
                            connection_factory=make_connection(),  # type: ignore[arg-type]
                        ).preview("user-a", "https://example.org/article")
                    except Exception as error:
                        return error

            with public_web_dns(monkeypatch):
                task = asyncio.create_task(preview())
                await asyncio.sleep(0.7)
                assert not task.done()
                await holder_session.commit()
                result = await asyncio.wait_for(task, timeout=10)
        finally:
            await holder.__aexit__(None, None, None)

        assert isinstance(result, WebPreview), (
            f"new preview rejected after expiry: {getattr(result, 'code', result)}"
        )
        assert result.id != old.id
        assert result.expires_at > utc_now()
        async with database.session_factory() as session:
            old_row = await session.scalar(
                select(WebImportCandidateRow).where(WebImportCandidateRow.id == old.id)
            )
            assert old_row is not None
            assert ensure_utc(old_row.expires_at) < utc_now()
    finally:
        await database.dispose()
