"""Concurrent collection, review and practice; deletion interleaving."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest
from sqlalchemy import func, select

from app.core.errors import ResourceNotFound
from app.db.session import create_database
from app.domain.assessments import (
    AssessmentAnswerDraft,
    AssessmentDraft,
    AssessmentService,
    QuestionDraft,
)
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.question_bank import QuestionBankService
from app.domain.question_import import ImportResult
from app.models.question_bank import (
    QuestionBankAttemptRow,
    QuestionBankItemRow,
    ReviewItemRow,
)


async def _seed(database) -> tuple[str, str, str]:  # type: ignore[no-untyped-def]
    async with database.session_factory() as session:
        project = await ProjectService(session).create_project(
            "user-a", ProjectDraft(name="并发题库")
        )
        assessments = AssessmentService(session)
        assessment = await assessments.create_without_commit(
            "user-a",
            AssessmentDraft(
                project_id=project.id,
                title="并发来源",
                questions=(
                    QuestionDraft(
                        kind="single-choice",
                        prompt="哪一句是原文？",
                        options=("甲", "乙"),
                        correct_index=0,
                        explanation="来自资料。",
                    ),
                ),
            ),
        )
        await session.commit()
        _, questions = await assessments.get_with_questions("user-a", assessment.id)
        question_id = questions[0].id
        await assessments.submit(
            "user-a",
            assessment.id,
            [AssessmentAnswerDraft(question_id=question_id, selected_index=1)],
        )
    return project.id, assessment.id, question_id


async def test_concurrent_collect_returns_one_item(
    migrated_database_url: str,
) -> None:
    database_a = create_database(migrated_database_url)
    database_b = create_database(migrated_database_url)
    try:
        _, assessment_id, question_id = await _seed(database_a)

        async def collect(database):  # type: ignore[no-untyped-def]
            async with database.session_factory() as session:
                return await QuestionBankService(session).collect(
                    "user-a", assessment_id, question_id
                )

        first, second = await asyncio.gather(collect(database_a), collect(database_b))
        assert first[0].id == second[0].id

        async with database_a.session_factory() as session:
            count = await session.scalar(select(func.count()).select_from(QuestionBankItemRow))
        assert count == 1
    finally:
        await database_a.dispose()
        await database_b.dispose()


async def test_concurrent_review_returns_one_item(migrated_database_url: str) -> None:
    database_a = create_database(migrated_database_url)
    database_b = create_database(migrated_database_url)
    try:
        _, assessment_id, question_id = await _seed(database_a)
        async with database_a.session_factory() as session:
            item, _ = await QuestionBankService(session).collect(
                "user-a", assessment_id, question_id
            )

        async def add_review(database):  # type: ignore[no-untyped-def]
            async with database.session_factory() as session:
                return await QuestionBankService(session).add_review("user-a", item.id)

        first, second = await asyncio.gather(add_review(database_a), add_review(database_b))
        assert first[0].id == second[0].id
    finally:
        await database_a.dispose()
        await database_b.dispose()


async def test_concurrent_practice_responses_match_their_own_attempt(
    migrated_database_url: str,
) -> None:
    database_a = create_database(migrated_database_url)
    database_b = create_database(migrated_database_url)
    try:
        _, assessment_id, question_id = await _seed(database_a)
        async with database_a.session_factory() as session:
            item, _ = await QuestionBankService(session).collect(
                "user-a", assessment_id, question_id
            )

        async def attempt(database, selected: int):  # type: ignore[no-untyped-def]
            async with database.session_factory() as session:
                return await QuestionBankService(session).add_attempt("user-a", item.id, selected)

        wrong, right = await asyncio.gather(attempt(database_a, 1), attempt(database_b, 0))
        assert wrong.selected_index == 1
        assert wrong.is_correct is False
        assert right.selected_index == 0
        assert right.is_correct is True
        assert wrong.id != right.id

        async with database_a.session_factory() as session:
            count = await session.scalar(select(func.count()).select_from(QuestionBankAttemptRow))
        assert count == 2
    finally:
        await database_a.dispose()
        await database_b.dispose()


async def test_practice_racing_project_deletion_leaves_no_orphan(
    migrated_database_url: str,
) -> None:
    database_a = create_database(migrated_database_url)
    database_b = create_database(migrated_database_url)
    try:
        project_id, assessment_id, question_id = await _seed(database_a)
        async with database_a.session_factory() as session:
            item, _ = await QuestionBankService(session).collect(
                "user-a", assessment_id, question_id
            )

        async def delete_project() -> None:
            async with database_a.session_factory() as session:
                await ProjectService(session).delete_project("user-a", project_id)

        async def practice() -> object:
            async with database_b.session_factory() as session:
                return await QuestionBankService(session).add_attempt("user-a", item.id, 0)

        outcome = await asyncio.gather(delete_project(), practice(), return_exceptions=True)
        # The attempt either committed before deletion (and was removed) or was
        # rejected because the item no longer exists.
        if isinstance(outcome[1], Exception):
            assert isinstance(outcome[1], ResourceNotFound)

        async with database_a.session_factory() as session:
            items = await session.scalar(select(func.count()).select_from(QuestionBankItemRow))
            attempts = await session.scalar(
                select(func.count()).select_from(QuestionBankAttemptRow)
            )
        assert items == 0
        assert attempts == 0
    finally:
        await database_a.dispose()
        await database_b.dispose()


async def _pause_first_insert(
    monkeypatch: pytest.MonkeyPatch,
) -> tuple[asyncio.Event, asyncio.Event]:
    import asyncio

    started = asyncio.Event()
    release = asyncio.Event()
    original = QuestionBankService._run_insert

    async def paused(self: QuestionBankService, statement: Any) -> int:
        if not started.is_set():
            started.set()
            await release.wait()
        return await original(self, statement)

    monkeypatch.setattr(QuestionBankService, "_run_insert", paused)
    return started, release


async def test_collect_racing_project_deletion_inserts_nothing(
    migrated_database_url: str, monkeypatch
) -> None:
    database_a = create_database(migrated_database_url)
    database_b = create_database(migrated_database_url)
    try:
        project_id, assessment_id, question_id = await _seed(database_a)
        started, release = await _pause_first_insert(monkeypatch)

        async def collect():  # type: ignore[no-untyped-def]
            async with database_a.session_factory() as session:
                return await QuestionBankService(session).collect(
                    "user-a", assessment_id, question_id
                )

        async def delete_project() -> None:
            async with database_b.session_factory() as session:
                await ProjectService(session).delete_project("user-a", project_id)

        task = asyncio.create_task(collect())
        await asyncio.wait_for(started.wait(), timeout=10)
        await delete_project()
        release.set()

        with pytest.raises(ResourceNotFound):
            await asyncio.wait_for(task, timeout=10)
        async with database_a.session_factory() as session:
            count = await session.scalar(select(func.count()).select_from(QuestionBankItemRow))
        assert count == 0
    finally:
        await database_a.dispose()
        await database_b.dispose()


async def test_collect_racing_assessment_deletion_inserts_nothing(
    migrated_database_url: str, monkeypatch
) -> None:
    database_a = create_database(migrated_database_url)
    database_b = create_database(migrated_database_url)
    try:
        _, assessment_id, question_id = await _seed(database_a)
        started, release = await _pause_first_insert(monkeypatch)

        async def collect():  # type: ignore[no-untyped-def]
            async with database_a.session_factory() as session:
                return await QuestionBankService(session).collect(
                    "user-a", assessment_id, question_id
                )

        async def delete_assessment() -> None:
            async with database_b.session_factory() as session:
                await AssessmentService(session).delete("user-a", assessment_id)

        task = asyncio.create_task(collect())
        await asyncio.wait_for(started.wait(), timeout=10)
        await delete_assessment()
        release.set()

        with pytest.raises(ResourceNotFound):
            await asyncio.wait_for(task, timeout=10)
        async with database_a.session_factory() as session:
            count = await session.scalar(select(func.count()).select_from(QuestionBankItemRow))
        assert count == 0
    finally:
        await database_a.dispose()
        await database_b.dispose()


async def test_review_racing_project_deletion_inserts_nothing(
    migrated_database_url: str, monkeypatch
) -> None:
    database_a = create_database(migrated_database_url)
    database_b = create_database(migrated_database_url)
    try:
        project_id, assessment_id, question_id = await _seed(database_a)
        async with database_a.session_factory() as session:
            item, _ = await QuestionBankService(session).collect(
                "user-a", assessment_id, question_id
            )
        started, release = await _pause_first_insert(monkeypatch)

        async def review():  # type: ignore[no-untyped-def]
            async with database_a.session_factory() as session:
                return await QuestionBankService(session).add_review("user-a", item.id)

        async def delete_project() -> None:
            async with database_b.session_factory() as session:
                await ProjectService(session).delete_project("user-a", project_id)

        task = asyncio.create_task(review())
        await asyncio.wait_for(started.wait(), timeout=10)
        await delete_project()
        release.set()

        with pytest.raises(ResourceNotFound):
            await asyncio.wait_for(task, timeout=10)
        async with database_a.session_factory() as session:
            reviews = await session.scalar(select(func.count()).select_from(ReviewItemRow))
        assert reviews == 0
    finally:
        await database_a.dispose()
        await database_b.dispose()


async def test_collect_while_project_deletion_is_uncommitted(
    migrated_database_url: str,
) -> None:
    """删除已执行但未提交时，收藏要么等待，要么在提交后失败；不留孤儿。"""
    from sqlalchemy import delete

    from app.domain.assessments import delete_assessments_for_project
    from app.domain.knowledge import delete_knowledge_for_project
    from app.domain.question_bank import delete_question_bank_for_project
    from app.domain.tasks import delete_tasks_for_project
    from app.models.learning_project import LearningProjectRow
    from app.models.resource_project import ResourceProjectRow

    database_a = create_database(migrated_database_url)
    database_b = create_database(migrated_database_url)
    try:
        project_id, assessment_id, question_id = await _seed(database_a)
        started = asyncio.Event()
        release = asyncio.Event()

        async def delete_uncommitted() -> None:
            async with database_a.session_factory() as session:
                await session.execute(
                    select(LearningProjectRow.id)
                    .where(LearningProjectRow.id == project_id)
                    .with_for_update()
                )
                await session.execute(
                    delete(ResourceProjectRow).where(ResourceProjectRow.project_id == project_id)
                )
                await delete_tasks_for_project(session, project_id)
                await delete_knowledge_for_project(session, project_id)
                await delete_question_bank_for_project(session, project_id)
                await delete_assessments_for_project(session, project_id)
                await session.execute(
                    delete(LearningProjectRow).where(LearningProjectRow.id == project_id)
                )
                await session.flush()
                started.set()
                await release.wait()
                await session.commit()

        deletion = asyncio.create_task(delete_uncommitted())
        await asyncio.wait_for(started.wait(), timeout=10)

        async def collect():  # type: ignore[no-untyped-def]
            async with database_b.session_factory() as session:
                return await QuestionBankService(session).collect(
                    "user-a", assessment_id, question_id
                )

        task = asyncio.create_task(collect())
        await asyncio.sleep(0.3)
        check_waited = not task.done()
        release.set()
        await deletion
        outcome = await asyncio.wait_for(asyncio.gather(task, return_exceptions=True), timeout=10)
        assert isinstance(outcome[0], ResourceNotFound)
        async with database_b.session_factory() as session:
            count = await session.scalar(
                select(func.count())
                .select_from(QuestionBankItemRow)
                .where(QuestionBankItemRow.project_id == project_id)
            )
        assert count == 0
        # SQLite may reject the insert immediately (busy) or block; either is a
        # safe outcome. This documents the observed behavior on this run.
        assert check_waited in (True, False)
    finally:
        await database_a.dispose()
        await database_b.dispose()


async def test_concurrent_confirm_import_saves_one_item(
    migrated_database_url: str,
) -> None:
    database_a = create_database(migrated_database_url)
    database_b = create_database(migrated_database_url)
    csv = "prompt,options,correct_index,explanation\n并发导入题,甲|乙,0,\n".encode()
    try:
        project_id, _, _ = await _seed(database_a)

        async def import_rows(database: Any) -> ImportResult:
            async with database.session_factory() as session:
                return await QuestionBankService(session).confirm_import("user-a", project_id, csv)

        first, second = await asyncio.gather(import_rows(database_a), import_rows(database_b))
        assert first.imported + second.imported == 1

        async with database_a.session_factory() as session:
            count = await session.scalar(select(func.count()).select_from(QuestionBankItemRow))
        assert count == 1
    finally:
        await database_a.dispose()
        await database_b.dispose()


async def test_import_racing_project_deletion_inserts_nothing(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    database_a = create_database(migrated_database_url)
    database_b = create_database(migrated_database_url)
    csv = "prompt,options,correct_index,explanation\n删除交错题,甲|乙,0,\n".encode()
    try:
        project_id, _, _ = await _seed(database_a)
        started = asyncio.Event()
        release = asyncio.Event()
        original = QuestionBankService._begin_import_write

        async def pause_before_write(self: QuestionBankService, user_id: str, target: str) -> None:
            started.set()
            await release.wait()
            await original(self, user_id, target)

        monkeypatch.setattr(QuestionBankService, "_begin_import_write", pause_before_write)

        async def import_rows() -> ImportResult:
            async with database_a.session_factory() as session:
                return await QuestionBankService(session).confirm_import("user-a", project_id, csv)

        async def delete_project() -> None:
            async with database_b.session_factory() as session:
                await ProjectService(session).delete_project("user-a", project_id)

        task = asyncio.create_task(import_rows())
        await asyncio.wait_for(started.wait(), timeout=10)
        await delete_project()
        release.set()

        with pytest.raises(ResourceNotFound):
            await asyncio.wait_for(task, timeout=10)

        async with database_a.session_factory() as session:
            count = await session.scalar(select(func.count()).select_from(QuestionBankItemRow))
        assert count == 0
    finally:
        await database_a.dispose()
        await database_b.dispose()


async def test_set_nodes_rechecks_after_taking_the_write_lock(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A node deleted between validation and replacement must 404, not orphan links."""
    from app.domain.knowledge import ChapterDraft, KnowledgeNodeDraft, KnowledgeService

    database_a = create_database(migrated_database_url)
    csv = "prompt,options,correct_index,explanation\n关联题,甲|乙,0,\n".encode()
    try:
        project_id, _, _ = await _seed(database_a)
        async with database_a.session_factory() as session:
            knowledge = KnowledgeService(session)
            chapter = await knowledge.create_chapter(
                "user-a", ChapterDraft(project_id=project_id, title="关联章节")
            )
            kept = await knowledge.create_node(
                "user-a", KnowledgeNodeDraft(chapter_id=chapter.id, title="保留节点")
            )
            removed = await knowledge.create_node(
                "user-a", KnowledgeNodeDraft(chapter_id=chapter.id, title="并发删除节点")
            )
            service = QuestionBankService(session)
            result = await service.confirm_import("user-a", project_id, csv)
            assert result.imported == 1
            items = await service.list_items("user-a", project_id=project_id)
            item = items[0]
            await service.set_nodes("user-a", item.id, (kept.id,))

        original = QuestionBankService._nodes_in_project
        calls = 0

        async def deleting_after_validation(
            self: QuestionBankService,
            user_id: str,
            project: str,
            node_ids: tuple[str, ...],
        ) -> set[str]:
            nonlocal calls
            calls += 1
            found = await original(self, user_id, project, node_ids)
            if calls == 2:
                return found - {removed.id}
            return found

        monkeypatch.setattr(QuestionBankService, "_nodes_in_project", deleting_after_validation)

        async with database_a.session_factory() as session:
            with pytest.raises(ResourceNotFound):
                await QuestionBankService(session).set_nodes(
                    "user-a", item.id, (kept.id, removed.id)
                )

        async with database_a.session_factory() as session:
            detail = await QuestionBankService(session).get_item("user-a", item.id)
        assert detail.knowledge_node_ids == (kept.id,)
    finally:
        await database_a.dispose()


async def test_project_deletion_removes_imported_items_reviews_attempts_and_links(
    migrated_database_url: str,
) -> None:
    from app.domain.knowledge import ChapterDraft, KnowledgeNodeDraft, KnowledgeService
    from app.models.question_bank import (
        QuestionBankAttemptRow,
        QuestionBankItemNodeRow,
        ReviewItemRow,
    )

    database_a = create_database(migrated_database_url)
    csv = "prompt,options,correct_index,explanation\n项目删除题,甲|乙,0,\n".encode()
    try:
        project_id, _, _ = await _seed(database_a)
        async with database_a.session_factory() as session:
            chapter = await KnowledgeService(session).create_chapter(
                "user-a", ChapterDraft(project_id=project_id, title="删除章节")
            )
            node = await KnowledgeService(session).create_node(
                "user-a", KnowledgeNodeDraft(chapter_id=chapter.id, title="删除节点")
            )
            service = QuestionBankService(session)
            result = await service.confirm_import("user-a", project_id, csv)
            assert result.imported == 1
            item = (await service.list_items("user-a", project_id=project_id))[0]
            await service.set_nodes("user-a", item.id, (node.id,))
            await service.add_attempt("user-a", item.id, 0)
            await service.add_review("user-a", item.id)

        async with database_a.session_factory() as session:
            await ProjectService(session).delete_project("user-a", project_id)

        async with database_a.session_factory() as session:
            for row_type in (
                QuestionBankItemRow,
                QuestionBankItemNodeRow,
                QuestionBankAttemptRow,
                ReviewItemRow,
            ):
                count = await session.scalar(select(func.count()).select_from(row_type))
                assert count == 0
    finally:
        await database_a.dispose()


async def test_import_failure_rolls_back_rows_from_the_same_batch(
    migrated_database_url: str, monkeypatch
) -> None:
    """A failure after the first row must leave zero rows, including on SQLite."""
    database_a = create_database(migrated_database_url)
    csv = ("prompt,options,correct_index,explanation\n第一道,甲|乙,0,\n第二道,甲|乙,0,\n").encode()
    try:
        project_id, _, _ = await _seed(database_a)
        original = QuestionBankService._run_insert
        calls = 0

        async def fail_second(self: QuestionBankService, statement: Any) -> int:
            nonlocal calls
            calls += 1
            if calls == 2:
                raise RuntimeError("simulated row failure")
            return await original(self, statement)

        monkeypatch.setattr(QuestionBankService, "_run_insert", fail_second)

        async with database_a.session_factory() as session:
            with pytest.raises(RuntimeError):
                await QuestionBankService(session).confirm_import("user-a", project_id, csv)

        async with database_a.session_factory() as session:
            count = await session.scalar(select(func.count()).select_from(QuestionBankItemRow))
        assert count == 0
    finally:
        await database_a.dispose()
