"""Book practice generation, isolation and confirmation revalidation."""

from __future__ import annotations

import asyncio
import base64
import json
from datetime import UTC, datetime
from uuid import uuid4

import pytest
from sqlalchemy import func, select, update

from app.core.config import Settings
from app.core.errors import Conflict, ResourceNotFound
from app.db.session import create_database
from app.domain.assessments import AssessmentAnswerDraft, AssessmentService
from app.domain.learning_book_practice import LearningBookPracticeService
from app.domain.learning_book_sources import (
    build_source_snapshot,
    canonicalize_citations,
)
from app.domain.mentor import MentorRunRegistry, MentorService
from app.domain.mentor_credentials import CredentialPayload
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.question_bank import QuestionBankService
from app.domain.resources import ResourcePatch, ResourceService
from app.models.activity import ActivityRow
from app.models.assessment import AssessmentQuestionRow, AssessmentRow
from app.models.learning_book import LearningBookChapterRow, LearningBookRow
from app.models.mentor import MentorExerciseDraftRow
from app.models.resource import ResourceFileRow

TEXT = "第 1 段：判别式 Δ = b² − 4ac。\n\n第 2 段：Δ < 0 时没有实数根。"


class PracticeRuntime:
    def __init__(self, resource_id: str) -> None:
        self.resource_id = resource_id
        self.calls = 0
        self.paragraphs = ["p0", "p1"]

    def validate_credential(self, credential: dict[str, object]) -> None:
        del credential

    async def complete(self, *args: object, **kwargs: object) -> str:
        del args, kwargs
        self.calls += 1
        return json.dumps(
            {
                "questions": [
                    {
                        "prompt": f"第 {index + 1} 题：判别式的作用？",
                        "options": ["判断根的情况", "求积分"],
                        "correctIndex": 0,
                        "explanation": "判别式用于判断一元二次方程根的情况。",
                        "citations": [
                            {
                                "resourceId": self.resource_id,
                                "paragraphId": self.paragraphs[index],
                            }
                        ],
                    }
                    for index in range(2)
                ]
            },
            ensure_ascii=False,
        )


class FakeCredentials:
    async def load(self, user_id: str) -> CredentialPayload:
        del user_id
        return CredentialPayload(
            credential={"type": "fake", "api_key": "fake"},
            provider="fake",
            model="fake-model",
            parameters={},
        )


def _settings() -> Settings:
    return Settings(
        _env_file=None,
        database_url="sqlite+aiosqlite:///:memory:",
        api_prefix="/api",
        host="127.0.0.1",
        port=8020,
        mentor_enabled=True,
        mentor_credential_key=base64.b64encode(b"0123456789abcdef0123456789abcdef").decode(),
    )


async def _setup(database, runtime: PracticeRuntime):
    async with database.session_factory() as session:
        project = await ProjectService(session).create_project(
            "user-a", ProjectDraft(name="项目 A")
        )
        project_id = project.id
        resource = await ResourceService(session).import_file(
            "user-a",
            filename="a.md",
            content=TEXT.encode(),
            project_id=project_id,
        )
        resource_id = resource.id
    runtime.resource_id = resource_id
    async with database.session_factory() as session:
        snapshot = await build_source_snapshot(session, "user-a", project_id, [resource_id])
        citations = canonicalize_citations(
            [
                {"resourceId": resource_id, "paragraphId": "p0"},
                {"resourceId": resource_id, "paragraphId": "p1"},
            ],
            snapshot,
        )
    now = datetime.now(UTC)
    book_id = str(uuid4())
    chapter_id = str(uuid4())
    async with database.session_factory() as session:
        session.add(
            LearningBookRow(
                id=book_id,
                user_id="user-a",
                project_id=project_id,
                goal="理解判别式",
                status="confirmed",
                outline_stale=False,
                selected_resource_ids=[resource_id],
                outline_version=2,
                generation_epoch=0,
                created_at=now,
                updated_at=now,
            )
        )
        await session.flush()
        session.add(
            LearningBookChapterRow(
                id=chapter_id,
                book_id=book_id,
                position=0,
                title="判别式",
                content="章节正文",
                citations=citations,
                status="ready",
                version=2,
                created_at=now,
                updated_at=now,
            )
        )
        await session.commit()
    mentor = MentorService(
        database.session_factory,
        _settings(),
        runtime,
        FakeCredentials(),  # type: ignore[arg-type]
        MentorRunRegistry(),
    )
    service = LearningBookPracticeService(database.session_factory, runtime, FakeCredentials())
    return service, mentor, project_id, resource_id, book_id, chapter_id


@pytest.mark.asyncio
async def test_generate_book_practice_keeps_origin_and_hashes(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = PracticeRuntime("placeholder")
    service, mentor, project_id, resource_id, book_id, chapter_id = await _setup(database, runtime)
    try:
        draft = await service.generate(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            client_request_id="practice-1",
        )
        assert draft.status == "pending"
        assert draft.chapter_id == chapter_id
        assert draft.book_id == book_id
        assert len(draft.questions) == 2
        assert all(
            citation["textSha256"]
            for question in draft.questions
            for citation in question["citations"]
        )
        assert draft.resource_ids == [resource_id]
        async with database.session_factory() as session:
            row = await session.scalar(
                select(MentorExerciseDraftRow).where(MentorExerciseDraftRow.id == draft.id)
            )
            assessments = await session.scalar(select(func.count()).select_from(AssessmentRow))
        assert row is not None
        assert row.origin == "book"
        assert row.session_id is None
        assert row.book_chapter_id == chapter_id
        assert assessments == 0

        replay = await service.generate(
            "user-a",
            book_id,
            project_id,
            chapter_id,
            client_request_id="practice-1",
        )
        assert replay.id == draft.id
        assert runtime.calls == 1

        with pytest.raises(ResourceNotFound):
            await mentor.get_exercise_draft("user-a", draft.id)
        accessible = await service.get("user-a", draft.id)
        assert accessible.id == draft.id
        assert accessible.questions[0]["citations"][0]["available"] is True

        async with database.session_factory() as session:
            session.add(
                MentorExerciseDraftRow(
                    id="mentor-draft-1",
                    user_id="user-a",
                    project_id=project_id,
                    session_id=None,
                    book_chapter_id=None,
                    resource_ids=[],
                    payload={"title": "导师练习", "questions": []},
                    status="pending",
                    assessment_id=None,
                    validation=None,
                    origin="mentor",
                    client_request_id="mentor-request-1",
                    confirmation_started_at=None,
                    confirmation_token=None,
                    created_at=datetime.now(UTC),
                    updated_at=datetime.now(UTC),
                )
            )
            await session.commit()
        with pytest.raises(ResourceNotFound):
            await service.get("user-a", "mentor-draft-1")
        with pytest.raises(ResourceNotFound):
            await service.confirm("user-a", "mentor-draft-1")
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_confirm_creates_one_assessment_and_revalidates_sources(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = PracticeRuntime("placeholder")
    service, _mentor, project_id, resource_id, book_id, chapter_id = await _setup(database, runtime)
    try:
        draft = await service.generate(
            "user-a", book_id, project_id, chapter_id, client_request_id="practice-1"
        )
        async with database.session_factory() as session:
            row = await session.scalar(
                select(MentorExerciseDraftRow).where(MentorExerciseDraftRow.id == draft.id)
            )
            assert row is not None
            row.status = "pending"
            await session.commit()

        confirmed = await service.confirm("user-a", draft.id)
        assert confirmed.status == "confirmed"
        assert confirmed.assessment_id
        assert confirmed.questions == []
        async with database.session_factory() as session:
            count = await session.scalar(select(func.count()).select_from(AssessmentRow))
        assert count == 1
        again = await service.confirm("user-a", draft.id)
        assert again.assessment_id == confirmed.assessment_id
        async with database.session_factory() as session:
            count = await session.scalar(select(func.count()).select_from(AssessmentRow))
        assert count == 1

        second = await service.generate(
            "user-a", book_id, project_id, chapter_id, client_request_id="practice-2"
        )
        async with database.session_factory() as session:
            chapter = await session.scalar(
                select(LearningBookChapterRow).where(LearningBookChapterRow.id == chapter_id)
            )
            assert chapter is not None
            chapter.version += 1
            chapter.content = "用户修改后的章节"
            await session.commit()
        with pytest.raises(Conflict) as changed:
            await service.confirm("user-a", second.id)
        assert changed.value.code == "learning_book_practice_chapter_changed"

        async with database.session_factory() as session:
            await ResourceService(session).update(
                "user-a", resource_id, ResourcePatch(project_ids=())
            )
        with pytest.raises(Conflict) as raised:
            await service.confirm("user-a", second.id)
        assert raised.value.code == "learning_book_practice_sources_unavailable"
        async with database.session_factory() as session:
            count = await session.scalar(select(func.count()).select_from(AssessmentRow))
            fresh = await session.scalar(
                select(MentorExerciseDraftRow).where(MentorExerciseDraftRow.id == second.id)
            )
        assert count == 1
        assert fresh is not None and fresh.status == "pending"
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_practice_rejects_missing_or_changed_citations(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = PracticeRuntime("placeholder")
    service, _mentor, project_id, _resource_id, book_id, chapter_id = await _setup(
        database, runtime
    )
    try:
        async with database.session_factory() as session:
            await session.execute(
                update(LearningBookChapterRow)
                .where(LearningBookChapterRow.id == chapter_id)
                .values(citations=[])
            )
            await session.commit()
        with pytest.raises(Conflict) as empty:
            await service.generate(
                "user-a", book_id, project_id, chapter_id, client_request_id="p-1"
            )
        assert empty.value.code == "learning_book_practice_sources_required"
        assert runtime.calls == 0
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_repeat_confirm_rejects_deleted_assessment(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = PracticeRuntime("placeholder")
    service, _mentor, project_id, _resource_id, book_id, chapter_id = await _setup(
        database, runtime
    )
    try:
        draft = await service.generate(
            "user-a", book_id, project_id, chapter_id, client_request_id="practice-1"
        )
        confirmed = await service.confirm("user-a", draft.id)
        assert confirmed.assessment_id
        async with database.session_factory() as session:
            row = await session.scalar(
                select(AssessmentRow).where(AssessmentRow.id == confirmed.assessment_id)
            )
            assert row is not None
            await session.delete(row)
            await session.commit()
        with pytest.raises(Conflict) as raised:
            await service.confirm("user-a", draft.id)
        assert raised.value.code == "learning_book_practice_assessment_missing"
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_failed_confirmation_rolls_back_and_can_retry(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = PracticeRuntime("placeholder")
    service, _mentor, project_id, resource_id, book_id, chapter_id = await _setup(database, runtime)
    try:
        draft = await service.generate(
            "user-a", book_id, project_id, chapter_id, client_request_id="practice-1"
        )
        async with database.session_factory() as session:
            await ResourceService(session).update(
                "user-a", resource_id, ResourcePatch(project_ids=())
            )
        with pytest.raises(Conflict):
            await service.confirm("user-a", draft.id)
        async with database.session_factory() as session:
            stored = await session.scalar(
                select(MentorExerciseDraftRow).where(MentorExerciseDraftRow.id == draft.id)
            )
            assessments = await session.scalar(select(func.count()).select_from(AssessmentRow))
        assert stored is not None and stored.status == "pending"
        assert assessments == 0

        async with database.session_factory() as session:
            await ResourceService(session).update(
                "user-a", resource_id, ResourcePatch(project_ids=(project_id,))
            )
        confirmed = await service.confirm("user-a", draft.id)
        assert confirmed.assessment_id
        async with database.session_factory() as session:
            assessments = await session.scalar(select(func.count()).select_from(AssessmentRow))
            activities = await session.scalar(
                select(func.count())
                .select_from(ActivityRow)
                .where(ActivityRow.kind == "assessment")
            )
            stored = await session.scalar(
                select(MentorExerciseDraftRow).where(MentorExerciseDraftRow.id == draft.id)
            )
        assert assessments == 1
        assert activities == 1
        assert stored is not None and stored.status == "confirmed"
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_replay_and_read_filter_citations_after_source_changes(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = PracticeRuntime("placeholder")
    service, _mentor, project_id, resource_id, book_id, chapter_id = await _setup(database, runtime)
    try:
        draft = await service.generate(
            "user-a", book_id, project_id, chapter_id, client_request_id="practice-1"
        )
        assert draft.questions[0]["citations"][0]["quote"]
        async with database.session_factory() as session:
            await ResourceService(session).update(
                "user-a", resource_id, ResourcePatch(project_ids=())
            )
        replay = await service.generate(
            "user-a", book_id, project_id, chapter_id, client_request_id="practice-1"
        )
        citation = replay.questions[0]["citations"][0]
        assert runtime.calls == 1
        assert citation["available"] is False
        assert citation["status"] == "unavailable"
        assert citation["quote"] == ""
        assert citation["sourceName"] == ""
        fetched = await service.get("user-a", draft.id)
        assert fetched.questions[0]["citations"][0]["quote"] == ""

        async with database.session_factory() as session:
            await ResourceService(session).update(
                "user-a", resource_id, ResourcePatch(project_ids=(project_id,))
            )
            from app.models.resource import ResourceFileRow

            row = await session.scalar(
                select(ResourceFileRow).where(ResourceFileRow.resource_id == resource_id)
            )
            assert row is not None
            row.content = "完全不同的正文".encode()
            await session.commit()
        changed = await service.generate(
            "user-a", book_id, project_id, chapter_id, client_request_id="practice-1"
        )
        changed_citation = changed.questions[0]["citations"][0]
        assert changed_citation["available"] is False
        assert changed_citation["status"] == "changed"
        assert changed_citation["quote"] == ""
        assert runtime.calls == 1

        async with database.session_factory() as session:
            await ResourceService(session).delete("user-a", resource_id)
        deleted = await service.generate(
            "user-a", book_id, project_id, chapter_id, client_request_id="practice-1"
        )
        deleted_citation = deleted.questions[0]["citations"][0]
        assert deleted_citation["available"] is False
        assert deleted_citation["status"] == "unavailable"
        assert deleted_citation["quote"] == ""
        assert deleted_citation["sourceName"] == ""
        assert runtime.calls == 1
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_assessment_result_and_bank_hide_old_hashed_quotes(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = PracticeRuntime("placeholder")
    service, _mentor, project_id, resource_id, book_id, chapter_id = await _setup(database, runtime)
    try:
        draft = await service.generate(
            "user-a", book_id, project_id, chapter_id, client_request_id="practice-1"
        )
        confirmed = await service.confirm("user-a", draft.id)
        assert confirmed.assessment_id
        async with database.session_factory() as session:
            questions = list(
                (
                    await session.scalars(
                        select(AssessmentQuestionRow)
                        .where(AssessmentQuestionRow.assessment_id == confirmed.assessment_id)
                        .order_by(AssessmentQuestionRow.position)
                    )
                ).all()
            )
            answers = [
                AssessmentAnswerDraft(question_id=question.id, selected_index=1)
                for question in questions
            ]
            result = await AssessmentService(session).submit(
                "user-a", str(confirmed.assessment_id), answers
            )
            submitted_source = result.questions[0].source
            assert submitted_source is not None
            source_citation = submitted_source["citations"][0]
            assert source_citation["textSha256"]
            assert source_citation["quote"]
            item, _created = await QuestionBankService(session).collect(
                "user-a", str(confirmed.assessment_id), questions[0].id
            )
            await QuestionBankService(session).add_attempt("user-a", item.id, 1)
            item_view = await QuestionBankService(session).get_item("user-a", item.id)
            assert item_view.source is not None
            assert item_view.source["citations"][0]["textSha256"]

        async with database.session_factory() as session:
            await ResourceService(session).update(
                "user-a", resource_id, ResourcePatch(project_ids=())
            )
        async with database.session_factory() as session:
            result = await AssessmentService(session).result("user-a", str(confirmed.assessment_id))
            source = result.questions[0].source
            assert source is not None
            citation = source["citations"][0]
            assert citation["available"] is False
            assert citation["status"] == "unavailable"
            assert citation["quote"] == ""
            assert citation["sourceName"] == ""
            item_view = await QuestionBankService(session).get_item("user-a", item.id)
            assert item_view.source is not None
            item_citation = item_view.source["citations"][0]
            assert item_citation["available"] is False
            assert item_citation["quote"] == ""
            assert item_citation["sourceName"] == ""

        async with database.session_factory() as session:
            await ResourceService(session).update(
                "user-a", resource_id, ResourcePatch(project_ids=(project_id,))
            )
            file_row = await session.scalar(
                select(ResourceFileRow).where(ResourceFileRow.resource_id == resource_id)
            )
            assert file_row is not None
            file_row.content = "完全不同的正文".encode()
            await session.commit()
        async with database.session_factory() as session:
            result = await AssessmentService(session).result("user-a", str(confirmed.assessment_id))
            changed_source = result.questions[0].source
            assert changed_source is not None
            changed_citation = changed_source["citations"][0]
            assert changed_citation["status"] == "changed"
            assert changed_citation["quote"] == ""
            assert changed_citation["sourceName"] == ""
            item_view = await QuestionBankService(session).get_item("user-a", item.id)
            assert item_view.source is not None
            changed_item = item_view.source["citations"][0]
            assert changed_item["status"] == "changed"
            assert changed_item["quote"] == ""
    finally:
        await database.dispose()


@pytest.mark.asyncio
async def test_concurrent_confirmation_creates_one_assessment_on_sqlite(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    runtime = PracticeRuntime("placeholder")
    service, _mentor, project_id, _resource_id, book_id, chapter_id = await _setup(
        database, runtime
    )
    try:
        draft = await service.generate(
            "user-a", book_id, project_id, chapter_id, client_request_id="practice-1"
        )
        results = await asyncio.gather(
            service.confirm("user-a", draft.id),
            service.confirm("user-a", draft.id),
            return_exceptions=True,
        )
        successes = [result for result in results if isinstance(result, type(draft))]
        assert len(successes) == 2
        assert successes[0].assessment_id == successes[1].assessment_id
        async with database.session_factory() as session:
            assessments = await session.scalar(select(func.count()).select_from(AssessmentRow))
            activities = await session.scalar(
                select(func.count())
                .select_from(ActivityRow)
                .where(ActivityRow.kind == "assessment")
            )
            stored = await session.scalar(
                select(MentorExerciseDraftRow).where(MentorExerciseDraftRow.id == draft.id)
            )
        assert assessments == 1
        assert activities == 1
        assert stored is not None and stored.status == "confirmed"
    finally:
        await database.dispose()
