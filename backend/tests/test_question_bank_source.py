"""Bank snapshots keep explanation and re-check source access."""

from __future__ import annotations

from app.db.session import create_database
from app.domain.assessments import (
    AssessmentAnswerDraft,
    AssessmentDraft,
    AssessmentService,
    QuestionDraft,
)
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.question_bank import QuestionBankService
from app.domain.resources import ResourcePatch, ResourceService


async def test_snapshot_reveal_and_source_access(migrated_database_url: str) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project = await ProjectService(session).create_project(
                "user-a", ProjectDraft(name="题库来源")
            )
            resource = await ResourceService(session).import_file(
                "user-a",
                filename="eigen.md",
                content="缩放倍数就是特征值。\n\n对称矩阵的特征值都是实数。".encode(),
                project_id=project.id,
            )
            assessments = AssessmentService(session)
            assessment = await assessments.create_without_commit(
                "user-a",
                AssessmentDraft(
                    project_id=project.id,
                    title="来源评估",
                    questions=(
                        QuestionDraft(
                            kind="single-choice",
                            prompt="哪一句定义了特征值？",
                            options=("缩放倍数就是特征值。", "没有出现。"),
                            correct_index=0,
                            explanation="来自资料第一段。",
                        ),
                    ),
                ),
                sources=(
                    {
                        "citations": [
                            {
                                "resourceId": resource.id,
                                "paragraphId": "p0",
                                "quote": "缩放倍数就是特征值。",
                                "sourceName": "eigen.md",
                            }
                        ]
                    },
                ),
            )
            await session.commit()
            detail = await assessments.get_with_questions("user-a", assessment.id)
            question_id = detail[1][0].id
            await assessments.submit(
                "user-a",
                assessment.id,
                [AssessmentAnswerDraft(question_id=question_id, selected_index=1)],
            )

            bank = QuestionBankService(session)
            item, created = await bank.collect("user-a", assessment.id, question_id)
            assert created
            assert item.revealed is False
            assert item.explanation is None
            assert item.source is None
            assert item.original_selected_index == 1

            attempt = await bank.add_attempt("user-a", item.id, 0)
            assert attempt.is_correct is True
            revealed = await bank.get_item("user-a", item.id)
            assert revealed.revealed is True
            assert revealed.explanation == "来自资料第一段。"
            assert revealed.source is not None
            citation = revealed.source["citations"][0]
            assert citation["available"] is True
            assert citation["quote"] == "缩放倍数就是特征值。"

            await ResourceService(session).update(
                "user-a", resource.id, ResourcePatch(project_ids=())
            )
            after_detach = await bank.get_item("user-a", item.id)
            assert after_detach.explanation == "来自资料第一段。"
            assert after_detach.source is not None
            detached = after_detach.source["citations"][0]
            assert detached["available"] is False
            assert detached["quote"] == ""
            assert detached["sourceName"] == ""
    finally:
        await database.dispose()
