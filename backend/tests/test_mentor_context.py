"""Base context carries project basics only; learning detail stays behind tools."""

from __future__ import annotations

from datetime import date

from app.db.session import create_database
from app.domain.mentor_context import build_base_context
from app.domain.projects import ProjectDraft, ProjectService


async def test_context_is_project_basics_plus_operating_rules(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project = await ProjectService(session).create_project(
                "user-a",
                ProjectDraft(name="线性代数", goal="掌握矩阵运算", subject="数学"),
            )

        context = await build_base_context(database.session_factory, "user-a", project.id)

        assert context.project_available is True
        assert context.project_name == "线性代数"
        assert context.source == "projects"
        assert context.as_of == date.today().isoformat()
        assert "线性代数" in context.prompt
        assert "掌握矩阵运算" in context.prompt
        assert "数学" in context.prompt
        assert "active" in context.prompt
        # The prompt may name a concept in a rule, but it must not carry a
        # learning-detail dump: only the tools can produce that.
        assert "任务：" not in context.prompt
        assert "知识节点" not in context.prompt
        assert "评估记录" not in context.prompt
        # Progress/evidence rules that keep the model honest.
        assert "projects.progress.percent" in context.prompt
        assert "未评估" in context.prompt
        assert "凭据" in context.prompt
    finally:
        await database.dispose()


async def test_context_unavailable_for_deleted_or_foreign_project(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project = await ProjectService(session).create_project(
                "user-a", ProjectDraft(name="私有项目")
            )

        foreign = await build_base_context(database.session_factory, "user-b", project.id)
        missing = await build_base_context(database.session_factory, "user-a", "no-such-project")

        for context in (foreign, missing):
            assert context.project_available is False
            assert context.project_name == ""
            assert "不可用" in context.prompt
            assert "私有项目" not in context.prompt
    finally:
        await database.dispose()
