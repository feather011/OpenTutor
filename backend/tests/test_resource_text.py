"""Deterministic resource text extraction and verified segments.

TXT/Markdown and text PDFs are read through this module, so the tests pin the
paragraph identity, page metadata, extraction bounds and every "unreadable"
reason: no fabricated text or pages, and nothing leaks across accounts.
"""

from __future__ import annotations

import uuid
from pathlib import Path

import pytest

from app.core.errors import ApiError, ResourceNotFound
from app.db.session import create_database
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.resource_text import (
    MAX_PARAGRAPH_CHARS,
    MAX_PDF_PAGES,
    MAX_PDF_TEXT_CHARS,
    ResourceTextService,
    ResourceUnreadable,
)
from app.domain.resources import ResourceDraft, ResourcePatch, ResourceService
from app.models.resource import ResourceFileRow

FIXTURES = Path(__file__).parent / "fixtures"


async def _project(session, user_id: str, name: str) -> str:
    project = await ProjectService(session).create_project(user_id, ProjectDraft(name=name))
    return project.id


async def _store_raw_file(session, resource_id: str, name: str, content: bytes) -> None:
    """Insert bytes the import endpoint would reject, to test defensive paths."""
    session.add(
        ResourceFileRow(
            resource_id=resource_id,
            name=name,
            size_bytes=len(content),
            content=content,
        )
    )
    await session.commit()


async def test_paragraphs_have_stable_ids_and_normalized_line_endings(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project_id = await _project(session, "user-a", "阅读项目")
            resource = await ResourceService(session).import_file(
                "user-a",
                filename="笔记.txt",
                content="第一段第一行\r\n第一段第二行\r\n\r\n  第二段  \r\n\r\n\r\n第三段".encode(),
                project_id=project_id,
            )
            service = ResourceTextService(session)

            text = await service.load("user-a", resource.id, project_id)
            assert text.paragraphs == ("第一段第一行\n第一段第二行", "第二段", "第三段")
            assert text.source_name == "笔记.txt"
            assert text.truncated is False

            segments, truncated = await service.segments(
                "user-a", resource.id, start=0, count=2, project_id=project_id
            )
            assert [segment.paragraph_id for segment in segments] == ["p0", "p1"]
            assert truncated is True

            second = await service.segment("user-a", resource.id, "p1", project_id)
            assert second.text == "第二段"
            assert second.resource_title == "笔记"
            assert second.source_name == "笔记.txt"
    finally:
        await database.dispose()


async def test_paragraphs_are_char_bounded(migrated_database_url: str) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            resource = await ResourceService(session).import_file(
                "user-a",
                filename="长段落.md",
                content=("x" * (MAX_PARAGRAPH_CHARS + 5)).encode(),
            )
            text = await ResourceTextService(session).load("user-a", resource.id)
            assert [len(paragraph) for paragraph in text.paragraphs] == [MAX_PARAGRAPH_CHARS, 5]
    finally:
        await database.dispose()


async def test_paragraph_continuation_flags_mark_only_hard_cuts(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            natural = "x" * MAX_PARAGRAPH_CHARS
            resource = await ResourceService(session).import_file(
                "user-a",
                filename="自然两千.md",
                content=f"{natural}\n\n下一段".encode(),
            )
            text = await ResourceTextService(session).load("user-a", resource.id)
            assert [len(paragraph) for paragraph in text.paragraphs] == [MAX_PARAGRAPH_CHARS, 3]
            assert text.paragraph_continues == (False, False)

            hard_cut = await ResourceService(session).import_file(
                "user-a",
                filename="硬切.md",
                content=("y" * (MAX_PARAGRAPH_CHARS + 5)).encode(),
            )
            hard_text = await ResourceTextService(session).load("user-a", hard_cut.id)
            assert [len(paragraph) for paragraph in hard_text.paragraphs] == [
                MAX_PARAGRAPH_CHARS,
                5,
            ]
            assert hard_text.paragraph_continues == (True, False)

            # The cut counts code points; a non-BMP character is one Python char
            # but two UTF-16 units, so clients must rely on this flag.
            emoji = "😀" * (MAX_PARAGRAPH_CHARS + 3)
            emoji_cut = await ResourceService(session).import_file(
                "user-a",
                filename="emoji.md",
                content=emoji.encode(),
            )
            emoji_text = await ResourceTextService(session).load("user-a", emoji_cut.id)
            assert [len(paragraph) for paragraph in emoji_text.paragraphs] == [
                MAX_PARAGRAPH_CHARS,
                3,
            ]
            assert emoji_text.paragraph_continues == (True, False)
    finally:
        await database.dispose()


async def test_pdf_pages_are_extracted_with_stable_paragraph_ids(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            resources = ResourceService(session)
            content = (FIXTURES / "reading-multipage.pdf").read_bytes()
            pdf = await resources.import_file(
                "user-a", filename="reading-multipage.pdf", content=content
            )
            service = ResourceTextService(session)
            text = await service.load("user-a", pdf.id)

            assert text.kind == "pdf"
            assert text.page_count == 3
            assert text.coverage is not None
            assert text.coverage.pages_processed == 3
            assert text.coverage.truncated is False
            assert all(page in {1, 2, 3} for page in text.paragraph_pages)
            page_two = next(
                index for index, paragraph in enumerate(text.paragraphs) if "PAGE-TWO" in paragraph
            )
            assert text.paragraph_pages[page_two] == 2

            segment = await service.segment("user-a", pdf.id, f"p{page_two}")
            assert segment.text == text.paragraphs[page_two]
            assert segment.page == 2
            assert "PAGE-TWO" in segment.text
            # The original file stays downloadable byte-for-byte.
            assert (await resources.get_file("user-a", pdf.id)).content == content
    finally:
        await database.dispose()


async def test_scanned_and_invalid_pdf_report_stable_reasons(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            resources = ResourceService(session)
            scanned = await resources.import_file(
                "user-a",
                filename="reading-scanned.pdf",
                content=(FIXTURES / "reading-scanned.pdf").read_bytes(),
            )
            with pytest.raises(ResourceUnreadable) as scanned_error:
                await ResourceTextService(session).load("user-a", scanned.id)
            assert scanned_error.value.reason == "pdf_no_text"
            assert scanned_error.value.code == "resource_unreadable"
            assert scanned_error.value.status_code == 422
            assert (await resources.get_file("user-a", scanned.id)).content

            invalid = await resources.import_file(
                "user-a", filename="broken.pdf", content=b"%PDF-1.7\n..."
            )
            with pytest.raises(ResourceUnreadable) as invalid_error:
                await ResourceTextService(session).load("user-a", invalid.id)
            assert invalid_error.value.reason == "pdf_invalid"

            encrypted = await resources.import_file(
                "user-a",
                filename="reading-encrypted.pdf",
                content=(FIXTURES / "reading-encrypted.pdf").read_bytes(),
            )
            with pytest.raises(ResourceUnreadable) as encrypted_error:
                await ResourceTextService(session).load("user-a", encrypted.id)
            assert encrypted_error.value.reason == "pdf_encrypted"

            blank = await resources.import_file("user-a", filename="空白.txt", content=b"   \n\n  ")
            with pytest.raises(ResourceUnreadable) as blank_error:
                await ResourceTextService(session).load("user-a", blank.id)
            assert blank_error.value.reason == "empty_text"
    finally:
        await database.dispose()


async def test_pdf_page_and_character_limits_mark_coverage(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            resources = ResourceService(session)
            service = ResourceTextService(session)

            over_pages = await resources.import_file(
                "user-a",
                filename="reading-over-limit.pdf",
                content=(FIXTURES / "reading-over-limit.pdf").read_bytes(),
            )
            pages = await service.load("user-a", over_pages.id)
            assert pages.page_count == 205
            assert pages.coverage is not None
            assert pages.coverage.pages_processed == MAX_PDF_PAGES
            assert pages.coverage.pages_processed == 200
            assert pages.coverage.truncated is True
            assert pages.coverage.truncation_reason == "page_limit"
            assert max(page for page in pages.paragraph_pages if page is not None) <= 200

            over_chars = await resources.import_file(
                "user-a",
                filename="reading-over-chars.pdf",
                content=(FIXTURES / "reading-over-chars.pdf").read_bytes(),
            )
            chars = await service.load("user-a", over_chars.id)
            assert chars.coverage is not None
            assert chars.coverage.text_chars == MAX_PDF_TEXT_CHARS
            assert chars.coverage.truncated is True
            assert chars.coverage.truncation_reason == "char_limit"
            assert chars.page_count is not None
            assert chars.coverage.pages_processed < chars.page_count
    finally:
        await database.dispose()


async def test_missing_and_non_text_files_are_unreadable_not_fabricated(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            resources = ResourceService(session)
            metadata_only = await resources.create(
                "user-a", ResourceDraft(title="只有元数据的笔记")
            )
            with pytest.raises(ResourceUnreadable) as no_file:
                await ResourceTextService(session).load("user-a", metadata_only.id)
            assert no_file.value.reason == "no_file"

            binary = await resources.create("user-a", ResourceDraft(title="二进制笔记"))
            await _store_raw_file(session, binary.id, "二进制.txt", b"abc\0def")
            with pytest.raises(ResourceUnreadable) as binary_error:
                await ResourceTextService(session).load("user-a", binary.id)
            assert binary_error.value.reason == "binary_content"

            latin = await resources.create("user-a", ResourceDraft(title="非 UTF-8 笔记"))
            await _store_raw_file(session, latin.id, "旧编码.txt", b"\x89PNG\r\n")
            with pytest.raises(ResourceUnreadable) as latin_error:
                await ResourceTextService(session).load("user-a", latin.id)
            assert latin_error.value.reason == "not_utf8"
    finally:
        await database.dispose()


async def test_segments_never_cross_accounts_or_projects(migrated_database_url: str) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project_id = await _project(session, "user-a", "项目一")
            other_project = await _project(session, "user-a", "项目二")
            resource = await ResourceService(session).import_file(
                "user-a",
                filename="资料.txt",
                content="只有一段".encode(),
                project_id=project_id,
            )
            service = ResourceTextService(session)

            with pytest.raises(ResourceNotFound):
                await service.segment("user-b", resource.id, "p0")
            with pytest.raises(ResourceNotFound):
                await service.segment("user-a", resource.id, "p0", other_project)
            with pytest.raises(ResourceNotFound):
                await service.segment("user-a", resource.id, "p9", project_id)
            with pytest.raises(ApiError) as bad_id:
                await service.segment("user-a", resource.id, "page-1", project_id)
            assert bad_id.value.code == "invalid_segment"
            assert bad_id.value.status_code == 422
    finally:
        await database.dispose()


async def test_unknown_resource_is_not_found(migrated_database_url: str) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            with pytest.raises(ResourceNotFound):
                await ResourceTextService(session).load("user-a", str(uuid.uuid4()))
    finally:
        await database.dispose()


async def test_textless_over_limit_pdf_reports_coverage(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            content = (FIXTURES / "reading-textless-over-limit.pdf").read_bytes()
            resource = await ResourceService(session).import_file(
                "user-a",
                filename="reading-textless-over-limit.pdf",
                content=content,
            )
            with pytest.raises(ResourceUnreadable) as error:
                await ResourceTextService(session).load("user-a", resource.id)
            assert error.value.reason == "pdf_extraction_limited"
            assert error.value.details == {
                "reason": "pdf_extraction_limited",
                "coverage": {
                    "pageCount": 201,
                    "pagesProcessed": 200,
                    "textChars": 0,
                    "truncated": True,
                    "truncationReason": "page_limit",
                },
            }
            assert (
                await ResourceService(session).get_file("user-a", resource.id)
            ).content == content
    finally:
        await database.dispose()


async def test_pdf_extraction_limited_when_a_limit_stops_before_any_text(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            resource = await ResourceService(session).import_file(
                "user-a",
                filename="reading-scanned.pdf",
                content=(FIXTURES / "reading-scanned.pdf").read_bytes(),
            )
            import app.domain.resource_text as resource_text

            monkeypatch.setattr(resource_text, "MAX_PDF_PAGES", 0)
            with pytest.raises(ResourceUnreadable) as error:
                await ResourceTextService(session).load("user-a", resource.id)
            assert error.value.reason == "pdf_extraction_limited"
    finally:
        await database.dispose()


async def test_reading_text_stops_after_the_resource_leaves_the_project(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project_id = await _project(session, "user-a", "项目一")
            resource = await ResourceService(session).import_file(
                "user-a",
                filename="资料.txt",
                content="移出项目后不可读".encode(),
                project_id=project_id,
            )
            service = ResourceTextService(session)
            assert (await service.load("user-a", resource.id, project_id)).paragraphs

            await ResourceService(session).update(
                "user-a", resource.id, ResourcePatch(project_ids=())
            )
            with pytest.raises(ResourceNotFound):
                await service.load("user-a", resource.id, project_id)
    finally:
        await database.dispose()
