"""Read-only mentor next-step suggestions."""

from __future__ import annotations

from datetime import date

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ResourceNotFound
from app.domain.assessments import (
    AssessmentAnswerDraft,
    AssessmentDraft,
    AssessmentService,
    QuestionDraft,
)
from app.domain.knowledge import ChapterDraft, KnowledgeNodeDraft, KnowledgeService
from app.domain.learning_path import LearningPathDraftService
from app.domain.learning_path_apply import LearningPathApplicationService
from app.domain.mentor_suggestions import MentorSuggestionService
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.question_bank import QuestionBankService
from app.domain.resources import ResourceService
from app.domain.tasks import TaskPatch, TaskService
from app.models.activity import ActivityRow
from app.models.assessment import AssessmentRow
from app.models.plan_entry import PlanEntryRow
from app.models.question_bank import QuestionBankAttemptRow, ReviewItemRow
from app.models.task import TaskRow

USER = "user-a"
NOTE = "第一段：特征向量方向不变。\n\n第二段：特征值描述缩放比例。"
TODAY = date(2026, 12, 7)


async def _project(session: AsyncSession) -> str:
    return (await ProjectService(session).create_project(USER, ProjectDraft(name="建议"))).id


async def _completed_wrong(session: AsyncSession, project_id: str, node_ids: tuple[str, ...] = ()):
    assessment = await AssessmentService(session).create(
        USER,
        AssessmentDraft(
            project_id=project_id,
            title="自测",
            knowledge_node_ids=node_ids,
            questions=(
                QuestionDraft(
                    kind="single-choice",
                    prompt="方向会怎样？",
                    options=("不变", "反转"),
                    correct_index=0,
                    points=1,
                ),
            ),
        ),
    )
    _, questions = await AssessmentService(session).get_with_questions(USER, assessment.id)
    submitted = await AssessmentService(session).submit(
        USER,
        assessment.id,
        (AssessmentAnswerDraft(question_id=questions[0].id, selected_index=1),),
    )
    assert submitted.assessment.score == 0
    item, created = await QuestionBankService(session).collect(USER, assessment.id, questions[0].id)
    assert created
    return item.id


async def _review(
    session: AsyncSession,
    item_id: str,
    *,
    planned: date,
    answer: bool = False,
) -> str:
    review, _ = await QuestionBankService(session).add_review(USER, item_id, planned_date=planned)
    if answer:
        await QuestionBankService(session).add_attempt(USER, item_id, 1)
    return review.id


async def test_reviews_use_the_existing_cycle_and_filter_before_limit(
    migrated_session: AsyncSession,
) -> None:
    session = migrated_session
    project_id = await _project(session)
    completed_item = await _completed_wrong(session, project_id)
    due_item = await _completed_wrong(session, project_id)
    later_item = await _completed_wrong(session, project_id)
    future_item = await _completed_wrong(session, project_id)
    await _review(session, completed_item, planned=date(2026, 12, 1), answer=True)
    await _review(session, due_item, planned=date(2026, 12, 2))
    await _review(session, later_item, planned=date(2026, 12, 3))
    await _review(session, future_item, planned=date(2026, 12, 20))

    result = await MentorSuggestionService(session).suggest(
        USER,
        project_id,
        as_of=TODAY,
        date_basis="client",
        timezone_name="Asia/Shanghai",
        limit=1,
    )
    assert result.items[0].code == "review_overdue"
    assert result.items[0].facts["plannedDate"] == "2026-12-02"
    assert result.truncated is True
    assert all(item.facts.get("plannedDate") != "2026-12-20" for item in result.items)


async def test_tasks_and_path_mapping_stay_separate_from_mastery(
    migrated_session: AsyncSession,
) -> None:
    session = migrated_session
    project = await ProjectService(session).create_project(USER, ProjectDraft(name="路径"))
    resource = await ResourceService(session).import_file(
        USER, filename="note.md", content=NOTE.encode(), project_id=project.id
    )
    draft = await LearningPathDraftService(session).create(
        USER, project_id=project.id, goal="掌握特征值", timeframe="4 周"
    )
    selected = await LearningPathDraftService(session).set_sources(
        USER,
        draft.id,
        resource_ids=[resource.id],
        candidate_ids=[],
        version=draft.version,
    )
    saved = await LearningPathDraftService(session).save_generated_steps(
        USER,
        draft.id,
        version=selected.version,
        steps=[
            {
                "id": "step-1",
                "title": "第一步",
                "objective": "读资料。",
                "estimatedMinutes": 30,
                "plannedDate": None,
                "prerequisiteIds": [],
                "sources": [{"kind": "resource", "id": resource.id, "paragraphId": "p0"}],
            }
        ],
    )
    applied = await LearningPathApplicationService(session).apply_without_commit(USER, saved.id)
    await session.commit()
    task_id = applied.task_ids["step-1"]
    node_id = applied.node_ids["step-1"]
    await TaskService(session).update(USER, task_id, TaskPatch(status="done"))

    result = await MentorSuggestionService(session).suggest(USER, project.id, as_of=TODAY, limit=5)
    gap = next(item for item in result.items if item.code == "path_task_unassessed")
    assert gap.target_id == node_id
    assert "尚未评估" in gap.reason
    assert "0%" not in gap.reason


async def test_low_mastery_with_shared_assessment_is_labelled_as_aggregate(
    migrated_session: AsyncSession,
) -> None:
    session = migrated_session
    project_id = await _project(session)
    chapter = await KnowledgeService(session).create_chapter(
        USER, ChapterDraft(project_id=project_id, title="章节")
    )
    first = await KnowledgeService(session).create_node(
        USER, KnowledgeNodeDraft(chapter_id=chapter.id, title="节点一")
    )
    second = await KnowledgeService(session).create_node(
        USER, KnowledgeNodeDraft(chapter_id=chapter.id, title="节点二")
    )
    await _completed_wrong(session, project_id, (first.id, second.id))

    result = await MentorSuggestionService(session).suggest(USER, project_id, as_of=TODAY, limit=5)
    low = next(item for item in result.items if item.code == "mastery_low")
    assert low.facts["masteryDisplay"] == "aggregate-with-shared"
    assert "关联评估汇总" in low.reason
    assert "整份评估" in low.reason
    assert "节点级评估证据" not in low.reason


async def test_review_without_knowledge_node_is_still_eligible(
    migrated_session: AsyncSession,
) -> None:
    session = migrated_session
    project_id = await _project(session)
    item_id = await _completed_wrong(session, project_id)
    await _review(session, item_id, planned=date(2026, 12, 1))

    result = await MentorSuggestionService(session).suggest(USER, project_id, as_of=TODAY)
    assert any(item.code == "review_overdue" for item in result.items)


async def test_empty_project_and_cross_account_are_safe(
    migrated_session: AsyncSession,
) -> None:
    session = migrated_session
    project_id = await _project(session)
    empty = await MentorSuggestionService(session).suggest(USER, project_id, as_of=TODAY)
    assert empty.items == ()
    assert empty.empty_reason

    with pytest.raises(ResourceNotFound):
        await MentorSuggestionService(session).suggest("user-b", project_id, as_of=TODAY)


async def test_suggestions_do_not_write_learning_records(
    migrated_session: AsyncSession,
) -> None:
    session = migrated_session
    project_id = await _project(session)
    item_id = await _completed_wrong(session, project_id)
    await _review(session, item_id, planned=date(2026, 12, 1))

    async def counts() -> dict[str, int]:
        tables = (
            TaskRow,
            ReviewItemRow,
            QuestionBankAttemptRow,
            AssessmentRow,
            ActivityRow,
            PlanEntryRow,
        )
        return {
            table.__tablename__: int(
                await session.scalar(select(func.count()).select_from(table)) or 0
            )
            for table in tables
        }

    before = await counts()
    await MentorSuggestionService(session).suggest(USER, project_id, as_of=TODAY)
    assert await counts() == before


async def test_reviews_are_scoped_to_the_requested_project(
    migrated_session: AsyncSession,
) -> None:
    session = migrated_session
    first = await _project(session)
    second = await _project(session)
    item_id = await _completed_wrong(session, second)
    await _review(session, item_id, planned=date(2026, 12, 1))

    result = await MentorSuggestionService(session).suggest(USER, first, as_of=TODAY)
    assert result.items == ()
    crossed = await MentorSuggestionService(session).suggest(USER, second, as_of=TODAY)
    assert any(item.code == "review_overdue" for item in crossed.items)
