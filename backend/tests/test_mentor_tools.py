"""Read-only mentor tools: scope, privacy and unknown markers."""

from __future__ import annotations

from app.db.session import create_database
from app.domain.mentor_tools import build_mentor_tools
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.resources import ResourceService
from app.domain.tasks import TaskDraft, TaskService


async def test_tools_are_scoped_and_never_fabricate(migrated_database_url: str) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            first_project = await ProjectService(session).create_project(
                "user-a", ProjectDraft(name="工具项目一")
            )
            second_project = await ProjectService(session).create_project(
                "user-a", ProjectDraft(name="工具项目二")
            )
            first_task = await TaskService(session).create(
                "user-a", TaskDraft(project_id=first_project.id, title="任务一")
            )
            second_task = await TaskService(session).create(
                "user-a", TaskDraft(project_id=second_project.id, title="任务二")
            )

        tools = {
            tool.__name__: tool
            for tool in build_mentor_tools(
                database.session_factory,
                user_id="user-a",
                project_id=first_project.id,
            )
        }
        listed = await tools["list_tasks"]()
        assert [item["id"] for item in listed["items"]] == [first_task.id]
        assert listed["source"] == "tasks"

        own = await tools["get_task"](first_task.id)
        assert own["task"]["title"] == "任务一"
        foreign = await tools["get_task"](second_task.id)
        assert foreign["status"] == "not_found"
        assert foreign["unknownReason"]

        mastery = await tools["get_mastery"]()
        assert mastery["items"] == []
        assert mastery["unassessedCount"] >= 0
        assert mastery["unknownReason"]

        assessments = await tools["list_assessment_summaries"]()
        assert assessments["items"] == []
        assert assessments["unknownReason"]
    finally:
        await database.dispose()


async def test_resource_tools_only_read_the_authorized_selection(
    migrated_database_url: str,
) -> None:
    """读取仅限本会话选中的资料；别人或别项目的资料一律 not_found。"""
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project = await ProjectService(session).create_project(
                "user-a", ProjectDraft(name="精读项目")
            )
            other_project = await ProjectService(session).create_project(
                "user-a", ProjectDraft(name="另一个项目")
            )
            selected = await ResourceService(session).import_file(
                "user-a",
                filename="精读笔记.md",
                content="# 张量\n\n张量是多重线性映射。\n\n第二段：指标记法。".encode(),
                project_id=project.id,
            )
            unselected = await ResourceService(session).import_file(
                "user-a",
                filename="未选.md",
                content="未选中的内容".encode(),
                project_id=project.id,
            )
            elsewhere = await ResourceService(session).import_file(
                "user-a",
                filename="别项目.md",
                content="别项目的内容".encode(),
                project_id=other_project.id,
            )
            foreign = await ResourceService(session).import_file(
                "user-b", filename="别人的.md", content="别人的内容".encode()
            )
            pdf = await ResourceService(session).import_file(
                "user-a", filename="扫描件.pdf", content=b"%PDF-1.7\n...", project_id=project.id
            )

        tools = {
            tool.__name__: tool
            for tool in build_mentor_tools(
                database.session_factory,
                user_id="user-a",
                project_id=project.id,
                resource_ids=(selected.id, pdf.id),
            )
        }

        listed = await tools["list_project_resources"]()
        assert listed["source"] == "resources"
        assert {item["id"] for item in listed["items"]} == {
            selected.id,
            pdf.id,
            unselected.id,
        }
        assert {item["id"] for item in listed["items"] if item["selected"]} == {
            selected.id,
            pdf.id,
        }

        read = await tools["read_resource_excerpt"](selected.id, 0, 5)
        assert read["resource"]["id"] == selected.id
        assert [item["paragraphId"] for item in read["paragraphs"]] == ["p0", "p1", "p2"]
        # Citations are the exact returned paragraphs, with their source name.
        assert [citation["quote"] for citation in read["citations"]] == [
            "# 张量",
            "张量是多重线性映射。",
            "第二段：指标记法。",
        ]
        assert {citation["sourceName"] for citation in read["citations"]} == {"精读笔记.md"}
        assert read["truncated"] is False

        partial = await tools["read_resource_excerpt"](selected.id, 1, 1)
        assert [item["paragraphId"] for item in partial["paragraphs"]] == ["p1"]
        assert partial["truncated"] is True

        unreadable = await tools["read_resource_excerpt"](pdf.id, 0, 2)
        assert unreadable["status"] == "unreadable"
        assert unreadable["reason"] == "pdf_invalid"

        # Not selected, other project, other account: identical non-disclosure.
        for resource_id in (unselected.id, elsewhere.id, foreign.id):
            hidden = await tools["read_resource_excerpt"](resource_id, 0, 2)
            assert hidden["status"] == "not_found"
            assert "paragraphs" not in hidden
            assert "citations" not in hidden
    finally:
        await database.dispose()


async def test_resource_tool_input_is_bounded(migrated_database_url: str) -> None:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project = await ProjectService(session).create_project(
                "user-a", ProjectDraft(name="长文项目")
            )
            resource = await ResourceService(session).import_file(
                "user-a",
                filename="长文.txt",
                content=("\n\n".join(["段落"] * 30)).encode(),
                project_id=project.id,
            )
        tools = {
            tool.__name__: tool
            for tool in build_mentor_tools(
                database.session_factory,
                user_id="user-a",
                project_id=project.id,
                resource_ids=(resource.id,),
            )
        }
        too_many = await tools["read_resource_excerpt"](resource.id, 0, 21)
        assert too_many["status"] == "invalid_input"
        negative = await tools["read_resource_excerpt"](resource.id, -1, 2)
        assert negative["status"] == "invalid_input"
        limited = await tools["read_resource_excerpt"](resource.id, 0, 20)
        assert len(limited["paragraphs"]) == 20
        assert limited["truncated"] is True
        beyond = await tools["read_resource_excerpt"](resource.id, 100, 2)
        assert beyond["status"] == "not_found"
        bad_limit = await tools["list_project_resources"](0)
        assert bad_limit["status"] == "invalid_input"
    finally:
        await database.dispose()


async def test_selected_resources_survive_the_list_limit(migrated_database_url: str) -> None:
    """选中的资料不会被更新导入的资料挤出列表。"""
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project = await ProjectService(session).create_project(
                "user-a", ProjectDraft(name="资料很多的项目")
            )
            resources = ResourceService(session)
            selected = await resources.import_file(
                "user-a",
                filename="较早的精读.md",
                content="选中的原文".encode(),
                project_id=project.id,
            )
            for index in range(20):
                await resources.import_file(
                    "user-a",
                    filename=f"新导入-{index}.txt",
                    content=f"第 {index} 份".encode(),
                    project_id=project.id,
                )
        tools = {
            tool.__name__: tool
            for tool in build_mentor_tools(
                database.session_factory,
                user_id="user-a",
                project_id=project.id,
                resource_ids=(selected.id,),
            )
        }

        listed = await tools["list_project_resources"](20)
        ids = [item["id"] for item in listed["items"]]
        assert ids[0] == selected.id
        assert listed["items"][0]["selected"] is True
        assert len(ids) == 20
        assert listed["truncated"] is True
        # 选中项之外的资料按原顺序补足，不会重复。
        assert len(set(ids)) == 20

    finally:
        await database.dispose()


async def test_resource_tool_reports_citations_to_the_sink(migrated_database_url: str) -> None:
    """工具把结构化引用写进 sink；摘要文本可以截断，引用不会丢。"""
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            project = await ProjectService(session).create_project(
                "user-a", ProjectDraft(name="引用项目")
            )
            paragraphs = [f"第 {index} 段原文" for index in range(9)]
            resource = await ResourceService(session).import_file(
                "user-a",
                filename="九段.md",
                content="\n\n".join(paragraphs).encode(),
                project_id=project.id,
            )
        sink: list[dict[str, object]] = []
        tools = {
            tool.__name__: tool
            for tool in build_mentor_tools(
                database.session_factory,
                user_id="user-a",
                project_id=project.id,
                resource_ids=(resource.id,),
                citation_sink=sink,
            )
        }

        result = await tools["read_resource_excerpt"](resource.id, 0, 9)
        assert len(result["citations"]) == 9
        assert len(sink) == 9
        assert [item["paragraphId"] for item in sink] == [f"p{index}" for index in range(9)]

        unreadable_pdf = await ResourceService(session).import_file(
            "user-a", filename="不可读.pdf", content=b"%PDF-1.7", project_id=project.id
        )
        unreadable_sink: list[dict[str, object]] = []
        unreadable_tools = {
            tool.__name__: tool
            for tool in build_mentor_tools(
                database.session_factory,
                user_id="user-a",
                project_id=project.id,
                resource_ids=(unreadable_pdf.id,),
                citation_sink=unreadable_sink,
            )
        }
        blocked = await unreadable_tools["read_resource_excerpt"](unreadable_pdf.id, 0, 2)
        assert blocked["status"] == "unreadable"
        assert unreadable_sink == []
    finally:
        await database.dispose()
