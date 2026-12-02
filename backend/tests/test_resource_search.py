"""Bounded lexical retrieval over authorized project material.

The tests pin the product promises: reach late paragraphs, ignore filenames,
respect the selected scope, report unreadable/partial coverage, and never read
outside the account or project.
"""

from __future__ import annotations

import pytest

from app.db.session import create_database
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.resource_search import MAX_RESULTS, ResourceSearchService, SearchHit
from app.domain.resources import ResourceDraft, ResourcePatch, ResourceService


async def _seed(session):
    """A realistic mixed project: long note, same-title decoy, identifiers, PDF."""
    project = await ProjectService(session).create_project("user-a", ProjectDraft(name="检索项目"))
    resources = ResourceService(session)
    late = "\n\n".join(
        [
            *(
                f"第 {index} 节 线性代数复习要点，讨论矩阵运算、秩与线性方程组。"
                for index in range(1, 41)
            ),
            "第 41 节 缩放倍数就是特征值；特征值可以是负数，此时方向反转。",
        ]
    )
    answer = await resources.import_file(
        "user-a", filename="特征值笔记.md", content=late.encode(), project_id=project.id
    )
    decoy_text = "\n\n".join(
        [
            *(f"第 {index} 节 课程安排与评分标准。" for index in range(1, 30)),
            "附录：本章作业见教学平台。",
        ]
    )
    decoy = await resources.import_file(
        "user-a", filename="特征值笔记.md", content=decoy_text.encode(), project_id=project.id
    )
    svd = await resources.import_file(
        "user-a",
        filename="svd-intro.md",
        content="奇异值分解（SVD）把矩阵分解为三个矩阵。\n\nSVD 的缩写来自 singular value decomposition。".encode(),
        project_id=project.id,
    )
    weight = await resources.import_file(
        "user-a",
        filename="材料笔记.md",
        content="这根梁的荷重上限是 12 吨。".encode(),
        project_id=project.id,
    )
    metadata_only = await resources.create("user-a", ResourceDraft(title="只有元数据"))
    await resources.update("user-a", metadata_only.id, ResourcePatch(project_ids=(project.id,)))
    pdf = await resources.import_file(
        "user-a", filename="扫描件.pdf", content=b"%PDF-1.7", project_id=project.id
    )
    return project, answer, decoy, svd, weight, metadata_only, pdf


async def test_project_search_reaches_a_late_paragraph_and_ignores_filenames(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project, answer, decoy, _, _, _, _ = await _seed(session)
            outcome = await ResourceSearchService(session).search(
                "user-a", project.id, "特征值可以小于零吗？"
            )
        assert outcome.hits, "expected a qualifying paragraph"
        top = outcome.hits[0]
        assert (top.resource_id, top.paragraph_id) == (answer.id, "p40")
        # The same-title decoy has no body evidence, so it is never returned.
        assert all(hit.resource_id != decoy.id for hit in outcome.hits)
        assert outcome.coverage.partial is False
        assert outcome.coverage.searched_resources >= 3
        assert outcome.coverage.unreadable
        assert {item["reason"] for item in outcome.coverage.unreadable} >= {
            "no_file",
            "pdf_invalid",
        }
    finally:
        await database.dispose()


async def test_selected_scope_never_leaves_the_selection(migrated_database_url: str) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project, answer, decoy, _, _, _, _ = await _seed(session)
            service = ResourceSearchService(session)

            only_decoy = await service.search(
                "user-a", project.id, "特征值可以小于零吗？", selected_ids=(decoy.id,)
            )
            assert only_decoy.hits == ()
            assert only_decoy.coverage.scope == "selected"

            # A stale id (deleted or already detached) is reported, never searched.
            stale = await service.search(
                "user-a",
                project.id,
                "特征值可以小于零吗？",
                selected_ids=(decoy.id, "00000000-0000-0000-0000-000000000000"),
            )
            assert stale.hits == ()
            assert stale.coverage.unavailable_selected == ("00000000-0000-0000-0000-000000000000",)
            hits: tuple[SearchHit, ...] = only_decoy.hits + stale.hits
            assert all(hit.resource_id != answer.id for hit in hits)
    finally:
        await database.dispose()


async def test_case_chinese_variation_and_paraphrase(migrated_database_url: str) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project, answer, _, svd, _, _, _ = await _seed(session)
            service = ResourceSearchService(session)

            variation = await service.search("user-a", project.id, "会不会有负的特征值？")
            assert variation.hits and variation.hits[0].resource_id == answer.id

            identifier = await service.search("user-a", project.id, "svd 的缩写是什么？")
            assert identifier.hits and identifier.hits[0].resource_id == svd.id

            # Known limitation: pure synonym substitution without shared terms.
            paraphrase = await service.search("user-a", project.id, "能承受多大重量？")
            assert paraphrase.hits == ()
    finally:
        await database.dispose()


async def test_no_readable_material_is_reported_separately(migrated_database_url: str) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project = await ProjectService(session).create_project(
                "user-a", ProjectDraft(name="只有不可读资料")
            )
            resources = ResourceService(session)
            await resources.import_file(
                "user-a", filename="扫描件.pdf", content=b"%PDF-1.7", project_id=project.id
            )
            metadata = await resources.create("user-a", ResourceDraft(title="只有元数据"))
            await resources.update("user-a", metadata.id, ResourcePatch(project_ids=(project.id,)))
            outcome = await ResourceSearchService(session).search(
                "user-a", project.id, "特征值是什么？"
            )
        assert outcome.hits == ()
        assert outcome.coverage.searched_resources == 0
        assert outcome.coverage.unreadable
        assert not outcome.has_readable
    finally:
        await database.dispose()


async def test_foreign_project_and_account_are_never_searched(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project, _, _, _, _, _, _ = await _seed(session)
            other_project = await ProjectService(session).create_project(
                "user-a", ProjectDraft(name="另一个项目")
            )
            resources = ResourceService(session)
            foreign = await resources.import_file(
                "user-b",
                filename="别人的笔记.md",
                content="特征值可以小于零，这是别人的资料。".encode(),
            )
            elsewhere = await resources.import_file(
                "user-a",
                filename="别项目.md",
                content="特征值可以小于零，这是别的项目。".encode(),
                project_id=other_project.id,
            )
            outcome = await ResourceSearchService(session).search(
                "user-a", project.id, "特征值可以小于零吗？"
            )
        ids = {hit.resource_id for hit in outcome.hits}
        assert foreign.id not in ids
        assert elsewhere.id not in ids
    finally:
        await database.dispose()


async def test_file_limit_marks_coverage_partial(migrated_database_url: str) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project = await ProjectService(session).create_project(
                "user-a", ProjectDraft(name="很多资料")
            )
            resources = ResourceService(session)
            for index in range(33):
                await resources.import_file(
                    "user-a",
                    filename=f"笔记-{index}.md",
                    content=f"第 {index} 份资料提到了特征值。".encode(),
                    project_id=project.id,
                )
            outcome = await ResourceSearchService(session).search("user-a", project.id, "特征值")
        assert outcome.coverage.partial is True
        assert "file_limit" in outcome.coverage.reasons
        assert outcome.coverage.searched_resources <= 32
        assert len(outcome.hits) <= MAX_RESULTS
    finally:
        await database.dispose()


@pytest.mark.parametrize("question", ["", "   ", "、。？"])
async def test_empty_or_punctuation_question_returns_no_hits(
    migrated_database_url: str, question: str
) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project, _, _, _, _, _, _ = await _seed(session)
            outcome = await ResourceSearchService(session).search("user-a", project.id, question)
        assert outcome.hits == ()
    finally:
        await database.dispose()


async def test_unrelated_question_sharing_one_common_word_is_rejected(
    migrated_database_url: str,
) -> None:
    """一个常见词（时间）不足以让无关问题命中资料。"""
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project = await ProjectService(session).create_project(
                "user-a", ProjectDraft(name="课程安排")
            )
            await ResourceService(session).import_file(
                "user-a",
                filename="安排.md",
                content="作业提交时间是每周五下午。\n\n课程安排见教学平台。".encode(),
                project_id=project.id,
            )
            outcome = await ResourceSearchService(session).search(
                "user-a", project.id, "量子纠缠的退相干时间是多少？"
            )
        assert outcome.hits == ()
    finally:
        await database.dispose()


async def test_question_with_instruction_suffix_still_finds_evidence(
    migrated_database_url: str,
) -> None:
    """用户在问题后附带指令时，检索仍按问题本身命中。"""
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project, answer, _, _, _, _, _ = await _seed(session)
            outcome = await ResourceSearchService(session).search(
                "user-a",
                project.id,
                "特征值可以小于零吗？只依据项目资料回答，并引用原文。",
            )
        assert outcome.hits
        assert outcome.hits[0].resource_id == answer.id
        assert outcome.hits[0].paragraph_id == "p40"
    finally:
        await database.dispose()


async def test_exact_identifier_hits_a_short_note(migrated_database_url: str) -> None:
    """短语料里 IDF 无法区分，精确标识符仍应命中。"""
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project = await ProjectService(session).create_project(
                "user-a", ProjectDraft(name="缩写笔记")
            )
            note = await ResourceService(session).import_file(
                "user-a",
                filename="svd.md",
                content="SVD（奇异值分解）的缩写是 singular value decomposition。".encode(),
                project_id=project.id,
            )
            outcome = await ResourceSearchService(session).search(
                "user-a", project.id, "SVD 是什么？"
            )
        assert outcome.hits
        assert outcome.hits[0].resource_id == note.id
        assert outcome.hits[0].paragraph_id == "p0"
    finally:
        await database.dispose()


async def test_unreadable_files_do_not_consume_the_byte_budget(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    """PDF 不应因体积大而挡住后面的可读笔记。"""
    from app.domain import resource_search as module

    # A budget larger than the note but far smaller than the PDF.
    monkeypatch.setattr(module, "MAX_SOURCE_BYTES", 200)

    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project = await ProjectService(session).create_project(
                "user-a", ProjectDraft(name="混合格式")
            )
            resources = ResourceService(session)
            note = await resources.import_file(
                "user-a",
                filename="答案.md",
                content="SVD 是 singular value decomposition 的缩写。".encode(),
                project_id=project.id,
            )
            # Imported later, therefore searched first.
            await resources.import_file(
                "user-a",
                filename="扫描件.pdf",
                content=b"%PDF-1.7" + b"x" * 2000,
                project_id=project.id,
            )
            outcome = await ResourceSearchService(session).search(
                "user-a", project.id, "SVD 是什么？"
            )
        assert outcome.hits and outcome.hits[0].resource_id == note.id
        assert outcome.coverage.unreadable
        assert outcome.coverage.unreadable[0]["reason"] == "pdf_invalid"
        assert "byte_limit" not in outcome.coverage.reasons
    finally:
        await database.dispose()
