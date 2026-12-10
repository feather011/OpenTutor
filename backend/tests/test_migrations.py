"""Alembic 迁移环境。

验证目标（tasks.md 2.3 / 2.4 / 3.1 的迁移部分）：

* 空库上 `upgrade head` 与 `downgrade base` 往返成功；
* 版本表是 OpenTutor 自己的 `ot_alembic_version`，与 AgentScope 的 `alembic_version` 无关；
* 迁移可以重复执行，重复执行不产生额外变更；
* 基线迁移不创建任何业务表；业务表由 `0002_learning_projects` 创建。
"""

from __future__ import annotations

import sqlite3
from collections.abc import Callable
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory

VERSION_TABLE = "ot_alembic_version"


def _database_url(path: Path) -> str:
    return f"sqlite+aiosqlite:///{path.as_posix()}"


def _tables(path: Path) -> set[str]:
    with sqlite3.connect(path) as connection:
        rows = connection.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    return {row[0] for row in rows}


def _version_rows(path: Path) -> list[str]:
    with sqlite3.connect(path) as connection:
        rows = connection.execute(f"SELECT version_num FROM {VERSION_TABLE}").fetchall()
    return [row[0] for row in rows]


def test_migration_history_starts_from_the_baseline(
    make_alembic_config: Callable[[str], Config],
) -> None:
    """迁移历史从基线开始，业务表由后续版本新增。"""
    script = ScriptDirectory.from_config(make_alembic_config("sqlite+aiosqlite:///:memory:"))
    assert script.get_base() == "0001_baseline"
    assert script.get_heads() == ["0038_learning_book_outline_stale"]


def test_upgrade_head_creates_the_opentutor_version_table(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "upgrade.db"
    command.upgrade(make_alembic_config(_database_url(path)), "head")

    tables = _tables(path)
    assert VERSION_TABLE in tables
    # 不使用 Alembic 的默认版本表名，避免与 AgentScope Storage 混淆。
    assert "alembic_version" not in tables
    assert _version_rows(path) == ["0038_learning_book_outline_stale"]


def test_downgrade_base_returns_to_the_empty_state(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "downgrade.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    command.downgrade(config, "base")

    assert _version_rows(path) == []


def test_migrations_are_repeatable(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """重复执行 `upgrade head` 不产生额外变更；downgrade 后还能再次升级。"""
    path = tmp_path / "repeat.db"
    config = make_alembic_config(_database_url(path))

    command.upgrade(config, "head")
    first = _version_rows(path)
    assert first == ["0038_learning_book_outline_stale"]

    command.upgrade(config, "head")
    assert _version_rows(path) == first

    command.downgrade(config, "base")
    command.upgrade(config, "head")
    assert _version_rows(path) == first


def test_baseline_migration_creates_no_business_table(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """基线迁移只建立版本表，不创建任何业务表。"""
    path = tmp_path / "baseline.db"
    command.upgrade(make_alembic_config(_database_url(path)), "0001_baseline")

    tables = _tables(path)
    assert "learning_projects" not in tables
    assert tables - {"sqlite_sequence"} == {VERSION_TABLE}


def test_upgrade_head_creates_the_learning_projects_table(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """第 3 组之后，最新版本会创建 `learning_projects`。"""
    path = tmp_path / "business-table.db"
    command.upgrade(make_alembic_config(_database_url(path)), "head")

    tables = _tables(path)
    assert "learning_projects" in tables
    assert VERSION_TABLE in tables


def test_learning_projects_table_has_the_expected_columns(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """迁移产生的列集合与 ORM 模型一致。"""
    path = tmp_path / "business-columns.db"
    command.upgrade(make_alembic_config(_database_url(path)), "head")

    with sqlite3.connect(path) as connection:
        rows = connection.execute("PRAGMA table_info(learning_projects)").fetchall()
    columns = {row[1] for row in rows}
    not_null = {row[1] for row in rows if row[3] == 1}

    assert columns == {
        "id",
        "name",
        "goal",
        "description",
        "subject",
        "status",
        "user_id",
        "created_at",
        "updated_at",
    }
    # 归属用户必须非空。
    assert "user_id" in not_null


def test_downgrade_removes_the_learning_projects_table(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """回滚到基线后业务表消失，版本表仍在。"""
    path = tmp_path / "downgrade-business.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    command.downgrade(config, "0001_baseline")

    tables = _tables(path)
    assert "learning_projects" not in tables
    assert VERSION_TABLE in tables
    assert _version_rows(path) == ["0001_baseline"]


def test_upgrade_head_is_idempotent_on_an_already_migrated_database(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "idempotent.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    before = _tables(path)

    command.upgrade(config, "head")

    assert _tables(path) == before


def test_upgrade_head_creates_the_account_and_session_tables(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """身份层新增的两张表由迁移产生，列集合与 ORM 模型一致。"""
    path = tmp_path / "auth-tables.db"
    command.upgrade(make_alembic_config(_database_url(path)), "head")

    tables = _tables(path)
    assert {"users", "sessions"} <= tables

    with sqlite3.connect(path) as connection:
        user_columns = {row[1] for row in connection.execute("PRAGMA table_info(users)").fetchall()}
        session_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(sessions)").fetchall()
        }
        session_indexes = {
            row[1] for row in connection.execute("PRAGMA index_list(sessions)").fetchall()
        }

    assert user_columns == {"id", "username", "password_hash", "created_at"}
    assert session_columns == {"id", "user_id", "token_hash", "created_at", "expires_at"}
    # 令牌摘要是唯一索引：按令牌查会话是一次索引命中。
    assert "ix_sessions_token_hash" in session_indexes
    # 过期清理按范围删，必须有 expires_at 索引。
    assert "ix_sessions_expires_at" in session_indexes


def test_upgrade_head_creates_the_resource_tables(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """资源表与关联表由迁移产生，列集合与 ORM 模型一致。"""
    path = tmp_path / "resource-tables.db"
    command.upgrade(make_alembic_config(_database_url(path)), "head")

    tables = _tables(path)
    assert {"resources", "resource_projects"} <= tables

    with sqlite3.connect(path) as connection:
        resource_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(resources)").fetchall()
        }
        link_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(resource_projects)").fetchall()
        }
        resource_indexes = {
            row[1] for row in connection.execute("PRAGMA index_list(resources)").fetchall()
        }
        link_indexes = {
            row[1] for row in connection.execute("PRAGMA index_list(resource_projects)").fetchall()
        }

    assert resource_columns == {
        "id",
        "user_id",
        "title",
        "type",
        "category",
        "source_name",
        "source_url",
        "source_chapter",
        "source_page",
        "model_summary",
        "source_excerpt",
        "summary_basis",
        "keywords",
        "created_at",
        "updated_at",
    }
    assert link_columns == {"resource_id", "project_id"}
    assert "ix_resources_user_id" in resource_indexes
    assert "ix_resource_projects_project_id" in link_indexes


def test_upgrade_head_creates_the_task_table(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """任务表由迁移产生，列集合与 ORM 模型一致，并带两条查询索引。"""
    path = tmp_path / "task-table.db"
    command.upgrade(make_alembic_config(_database_url(path)), "head")

    tables = _tables(path)
    assert "tasks" in tables

    with sqlite3.connect(path) as connection:
        columns = {row[1] for row in connection.execute("PRAGMA table_info(tasks)").fetchall()}
        indexes = {row[1] for row in connection.execute("PRAGMA index_list(tasks)").fetchall()}

    assert columns == {
        "id",
        "user_id",
        "project_id",
        "title",
        "detail",
        "status",
        "priority",
        "due_date",
        "estimated_minutes",
        "created_at",
        "updated_at",
        "completed_at",
    }
    assert "ix_tasks_user_id" in indexes
    assert "ix_tasks_project_id" in indexes


def test_upgrade_head_creates_the_knowledge_tables(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """知识结构四张表由迁移产生，列与索引与设计一致。"""
    path = tmp_path / "knowledge-tables.db"
    command.upgrade(make_alembic_config(_database_url(path)), "head")

    tables = _tables(path)
    assert {
        "knowledge_chapters",
        "knowledge_nodes",
        "knowledge_node_resources",
        "knowledge_node_prerequisites",
    } <= tables

    with sqlite3.connect(path) as connection:
        chapter_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(knowledge_chapters)")
        }
        node_columns = {row[1] for row in connection.execute("PRAGMA table_info(knowledge_nodes)")}
        chapter_indexes = {
            row[1] for row in connection.execute("PRAGMA index_list(knowledge_chapters)")
        }
        node_indexes = {row[1] for row in connection.execute("PRAGMA index_list(knowledge_nodes)")}

    assert chapter_columns == {
        "id",
        "user_id",
        "project_id",
        "title",
        "description",
        "position",
        "created_at",
        "updated_at",
    }
    assert node_columns == {
        "id",
        "chapter_id",
        "title",
        "objective",
        "position",
        "created_at",
        "updated_at",
    }
    assert "ix_knowledge_chapters_user_id" in chapter_indexes
    assert "ix_knowledge_chapters_project_id" in chapter_indexes
    assert "ix_knowledge_nodes_chapter_id" in node_indexes


def test_upgrade_head_creates_the_assessment_tables(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """评估四张表由迁移产生，列与索引与设计一致。"""
    path = tmp_path / "assessment-tables.db"
    command.upgrade(make_alembic_config(_database_url(path)), "head")

    tables = _tables(path)
    assert {
        "assessments",
        "assessment_questions",
        "assessment_answers",
        "assessment_nodes",
    } <= tables

    with sqlite3.connect(path) as connection:
        assessment_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(assessments)")
        }
        question_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(assessment_questions)")
        }
        assessment_indexes = {
            row[1] for row in connection.execute("PRAGMA index_list(assessments)")
        }

    assert assessment_columns == {
        "id",
        "user_id",
        "project_id",
        "title",
        "description",
        "kind",
        "status",
        "score",
        "max_score",
        "created_at",
        "updated_at",
        "completed_at",
    }
    assert question_columns == {
        "id",
        "assessment_id",
        "position",
        "kind",
        "prompt",
        "options",
        "correct_index",
        "points",
        "explanation",
        "source",
    }
    assert "ix_assessments_user_id" in assessment_indexes
    assert "ix_assessments_project_id" in assessment_indexes


def test_upgrade_head_creates_the_activity_table(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """活动表由迁移产生，列集合与索引与设计一致。"""
    path = tmp_path / "activity-table.db"
    command.upgrade(make_alembic_config(_database_url(path)), "head")

    assert "activities" in _tables(path)
    with sqlite3.connect(path) as connection:
        columns = {row[1] for row in connection.execute("PRAGMA table_info(activities)")}
        indexes = {row[1] for row in connection.execute("PRAGMA index_list(activities)")}
        foreign_keys = connection.execute("PRAGMA foreign_key_list(activities)").fetchall()

    assert columns == {
        "id",
        "user_id",
        "project_id",
        "project_name",
        "kind",
        "title",
        "detail",
        "outcome",
        "related_id",
        "occurred_at",
    }
    # project_id 有意不加外键：项目删除后活动必须保留。
    assert foreign_keys == []
    assert "ix_activities_user_id" in indexes
    assert "ix_activities_project_id" in indexes
    assert "ix_activities_occurred_at" in indexes


def test_upgrade_head_creates_the_plan_entries_table(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """安排表由迁移产生，唯一约束与索引与设计一致。"""
    path = tmp_path / "plan-entries.db"
    command.upgrade(make_alembic_config(_database_url(path)), "head")

    assert "plan_entries" in _tables(path)
    with sqlite3.connect(path) as connection:
        columns = {row[1] for row in connection.execute("PRAGMA table_info(plan_entries)")}
        indexes = {row[1] for row in connection.execute("PRAGMA index_list(plan_entries)")}
    assert columns == {
        "id",
        "user_id",
        "task_id",
        "planned_date",
        "created_at",
        "updated_at",
    }
    assert "ix_plan_entries_user_id" in indexes
    assert "ix_plan_entries_planned_date" in indexes
    # (user_id, task_id) 唯一约束必须在数据库层生效。
    with sqlite3.connect(path) as connection:
        table_sql = connection.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='plan_entries'"
        ).fetchone()[0]
    assert "UNIQUE (user_id, task_id)" in table_sql


def test_upgrade_head_creates_the_mentor_tables(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """Mentor 三张表、索引与唯一约束由迁移产生。"""
    path = tmp_path / "mentor.db"
    command.upgrade(make_alembic_config(_database_url(path)), "head")

    tables = _tables(path)
    assert {"mentor_sessions", "mentor_messages", "mentor_credentials"} <= tables
    with sqlite3.connect(path) as connection:
        session_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(mentor_sessions)")
        }
        message_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(mentor_messages)")
        }
        credential_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(mentor_credentials)")
        }
        session_indexes = {
            row[1] for row in connection.execute("PRAGMA index_list(mentor_sessions)")
        }
        message_sql = connection.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='mentor_messages'"
        ).fetchone()[0]
    assert session_columns == {
        "id",
        "user_id",
        "project_id",
        "project_name",
        "selected_resource_ids",
        "title",
        "archived_at",
        "created_at",
        "updated_at",
    }
    assert "citations" in message_columns
    assert {"answer_scope", "answer_resource_ids", "retrieval"} <= message_columns
    assert "answer_context_resource_ids" in message_columns
    assert "heartbeat_at" in message_columns
    assert "client_message_id" in message_columns
    assert "format_version" in credential_columns
    assert "key_version" in credential_columns
    assert "ix_mentor_sessions_user_updated" in session_indexes
    assert "archived_at" in session_columns
    assert "ix_mentor_sessions_user_archived_updated" in session_indexes
    assert "ix_mentor_sessions_user_project_updated" in session_indexes
    assert "UNIQUE (session_id, client_message_id)" in message_sql


def test_upgrade_head_creates_the_mentor_exercise_draft_table(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """0016 只新增草案表与三个可空/带默认值的列，不重建既有表。"""
    path = tmp_path / "mentor-drafts.db"
    command.upgrade(make_alembic_config(_database_url(path)), "head")

    assert "mentor_exercise_drafts" in _tables(path)
    with sqlite3.connect(path) as connection:
        columns = {
            row[1] for row in connection.execute("PRAGMA table_info(mentor_exercise_drafts)")
        }
        indexes = {
            row[1] for row in connection.execute("PRAGMA index_list(mentor_exercise_drafts)")
        }
        table_sql = connection.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='mentor_exercise_drafts'"
        ).fetchone()[0]
        session_default = connection.execute(
            "SELECT dflt_value FROM pragma_table_info('mentor_sessions') "
            "WHERE name='selected_resource_ids'"
        ).fetchone()[0]

    assert columns == {
        "id",
        "user_id",
        "project_id",
        "session_id",
        "book_chapter_id",
        "resource_ids",
        "payload",
        "status",
        "assessment_id",
        "validation",
        "confirmation_started_at",
        "confirmation_token",
        "origin",
        "client_request_id",
        "created_at",
        "updated_at",
    }
    # 一个草案最多对应一个评估：并发确认靠它兜底。
    assert "UNIQUE (assessment_id)" in table_sql
    assert "UNIQUE (user_id, client_request_id)" in table_sql.replace("\n", " ")
    assert "ix_mentor_exercise_drafts_user_project" in indexes
    assert session_default == "'[]'"


def test_upgrade_head_creates_the_question_bank_tables(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """0020 建立题库、复习与尝试三表，约束与索引与设计一致。"""
    path = tmp_path / "question-bank.db"
    command.upgrade(make_alembic_config(_database_url(path)), "head")

    tables = _tables(path)
    assert {
        "question_bank_items",
        "review_items",
        "question_bank_attempts",
        "question_bank_item_nodes",
    } <= tables
    with sqlite3.connect(path) as connection:
        item_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(question_bank_items)")
        }
        review_columns = {row[1] for row in connection.execute("PRAGMA table_info(review_items)")}
        attempt_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(question_bank_attempts)")
        }
        item_sql = connection.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='question_bank_items'"
        ).fetchone()[0]
        review_sql = connection.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='review_items'"
        ).fetchone()[0]

    assert item_columns == {
        "id",
        "user_id",
        "project_id",
        "assessment_id",
        "assessment_question_id",
        "kind",
        "prompt",
        "options",
        "correct_index",
        "explanation",
        "source",
        "origin",
        "content_fingerprint",
        "import_fingerprint",
        "original_selected_index",
        "original_answered_at",
        "created_at",
        "updated_at",
    }
    assert review_columns == {
        "id",
        "user_id",
        "project_id",
        "bank_item_id",
        "planned_date",
        "created_at",
        "updated_at",
    }
    assert attempt_columns == {
        "id",
        "user_id",
        "bank_item_id",
        "selected_index",
        "is_correct",
        "answered_at",
    }
    assert "UNIQUE (user_id, assessment_question_id)" in item_sql
    assert "UNIQUE (user_id, bank_item_id)" in review_sql


def test_learning_projects_schema_is_unchanged_by_the_auth_migrations(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """身份层只增表，**不改** `learning_projects` 的列、类型与索引。"""
    path = tmp_path / "schema-stable.db"
    config = make_alembic_config(_database_url(path))

    command.upgrade(config, "0002_learning_projects")
    with sqlite3.connect(path) as connection:
        before_columns = [
            (row[1], row[2], row[3], row[5])
            for row in connection.execute("PRAGMA table_info(learning_projects)").fetchall()
        ]
        before_indexes = sorted(
            row[1] for row in connection.execute("PRAGMA index_list(learning_projects)").fetchall()
        )

    command.upgrade(config, "head")
    with sqlite3.connect(path) as connection:
        after_columns = [
            (row[1], row[2], row[3], row[5])
            for row in connection.execute("PRAGMA table_info(learning_projects)").fetchall()
        ]
        after_indexes = sorted(
            row[1] for row in connection.execute("PRAGMA index_list(learning_projects)").fetchall()
        )

    assert after_columns == before_columns
    assert after_indexes == before_indexes
    assert "ix_learning_projects_user_id" in after_indexes


def test_downgrade_refuses_while_quick_practice_drafts_exist(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "quick-practice-downgrade.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    with sqlite3.connect(path) as connection:
        connection.execute(
            "INSERT INTO mentor_exercise_drafts "
            "(id, user_id, project_id, session_id, resource_ids, payload, status, origin, "
            "client_request_id, created_at, updated_at) "
            "VALUES ('d-1', 'u-1', 'p-1', NULL, '[]', '{}', 'confirmed', 'reading', "
            "'req-1', '2026-12-01', '2026-12-01')"
        )
        connection.commit()

    # 0038–0026 can roll back, but 0025 refuses while quick-practice drafts exist.
    command.downgrade(config, "-1")
    command.downgrade(config, "-1")
    command.downgrade(config, "-1")
    command.downgrade(config, "-1")
    command.downgrade(config, "-1")
    command.downgrade(config, "-1")
    command.downgrade(config, "-1")
    command.downgrade(config, "-1")
    command.downgrade(config, "-1")
    command.downgrade(config, "-1")
    command.downgrade(config, "-1")
    command.downgrade(config, "-1")
    command.downgrade(config, "-1")
    with pytest.raises(RuntimeError):
        command.downgrade(config, "-1")

    assert _version_rows(path) == ["0025_quick_practice"]
    with sqlite3.connect(path) as connection:
        assert (
            connection.execute(
                "SELECT COUNT(*) FROM mentor_exercise_drafts WHERE session_id IS NULL"
            ).fetchone()[0]
            == 1
        )


def test_upgrade_head_creates_the_learning_path_draft_table(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "learning-path-draft.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")

    with sqlite3.connect(path) as connection:
        columns = {row[1] for row in connection.execute("PRAGMA table_info(learning_path_drafts)")}
        indexes = {row[1] for row in connection.execute("PRAGMA index_list(learning_path_drafts)")}
    assert {
        "id",
        "user_id",
        "project_id",
        "goal",
        "timeframe",
        "study_effort",
        "query_suggestions",
        "selected_resource_ids",
        "selected_candidate_ids",
        "steps",
        "steps_stale",
        "applied_version",
        "applied_at",
        "applied_result",
        "status",
        "version",
        "created_at",
        "updated_at",
    } == columns
    assert "ix_learning_path_drafts_user_project" in indexes
    assert "ix_learning_path_drafts_user_updated" in indexes
    assert "learning_path_artifacts" in _tables(path)

    config = make_alembic_config(_database_url(path))
    command.downgrade(config, "0032_learning_path_artifacts")
    with sqlite3.connect(path) as connection:
        columns = {row[1] for row in connection.execute("PRAGMA table_info(learning_path_drafts)")}
    assert "applied_version" not in columns
    command.downgrade(config, "0031_learning_path_steps_stale")
    assert "learning_path_artifacts" not in _tables(path)
    command.downgrade(config, "0030_learning_path_steps")
    with sqlite3.connect(path) as connection:
        columns = {row[1] for row in connection.execute("PRAGMA table_info(learning_path_drafts)")}
    assert "steps_stale" not in columns
    command.downgrade(config, "0029_learning_path_candidates")
    with sqlite3.connect(path) as connection:
        columns = {row[1] for row in connection.execute("PRAGMA table_info(learning_path_drafts)")}
    assert "steps" not in columns
    assert "selected_resource_ids" not in columns
    command.downgrade(config, "0028_learning_path_drafts")
    assert "learning_path_candidates" not in _tables(path)
    assert "learning_path_drafts" in _tables(path)
    command.downgrade(config, "0027_session_archive")
    assert "learning_path_drafts" not in _tables(path)


def test_learning_path_draft_downgrade_refuses_while_drafts_exist(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "learning-path-draft-refused.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")

    with sqlite3.connect(path) as connection:
        connection.execute(
            "INSERT INTO learning_path_drafts "
            "(id, user_id, project_id, goal, timeframe, study_effort, "
            "query_suggestions, status, version, created_at, updated_at) "
            "VALUES ('d-1', 'user-a', 'project-1', '目标', '', '', '[]', "
            "'draft', 1, '2026-12-05', '2026-12-05')"
        )
        connection.commit()

    with pytest.raises(RuntimeError, match="无法降级"):
        command.downgrade(config, "0027_session_archive")

    with sqlite3.connect(path) as connection:
        assert connection.execute("SELECT COUNT(*) FROM learning_path_drafts").fetchone()[0] == 1
    assert "learning_path_drafts" in _tables(path)


def test_learning_path_candidate_downgrade_refuses_while_candidates_exist(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "learning-path-candidate-refused.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    with sqlite3.connect(path) as connection:
        connection.execute(
            "INSERT INTO learning_path_drafts "
            "(id, user_id, project_id, goal, timeframe, study_effort, "
            "query_suggestions, status, version, created_at, updated_at) "
            "VALUES ('d-1', 'user-a', 'project-1', '目标', '', '', '[]', "
            "'draft', 1, '2026-12-05', '2026-12-05')"
        )
        connection.execute(
            "INSERT INTO learning_path_candidates "
            "(id, draft_id, user_id, kind, title, size_bytes, fingerprint, status, content, created_at) "
            "VALUES ('c-1', 'd-1', 'user-a', 'upload', 'lesson.md', 4, 'f-1', "
            "'validated', X'66696C65', '2026-12-05')"
        )
        connection.commit()

    with pytest.raises(RuntimeError, match="无法降级"):
        command.downgrade(config, "0028_learning_path_drafts")

    with sqlite3.connect(path) as connection:
        assert connection.execute(
            "SELECT content FROM learning_path_candidates WHERE id='c-1'"
        ).fetchone() == (b"file",)
    assert "learning_path_candidates" in _tables(path)


def test_downgrading_the_new_migrations_in_order(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """逐条回退：资源关联、资源、过期索引、会话、账号依次消失。"""
    path = tmp_path / "downgrade-resources.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")

    # 0038 -> 0037: drop the outline-stale marker.
    command.downgrade(config, "-1")
    book_columns = {
        row[1] for row in sqlite3.connect(path).execute("PRAGMA table_info(learning_books)")
    }
    assert "outline_stale" not in book_columns
    # 0037 -> 0036: drop learning-book tables and the book-chapter column.
    command.downgrade(config, "-1")
    tables = _tables(path)
    assert "learning_books" not in tables
    assert "learning_book_chapters" not in tables
    assert "learning_book_generation_runs" not in tables
    assert "learning_book_chapter_previews" not in tables
    with sqlite3.connect(path) as connection:
        draft_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(mentor_exercise_drafts)")
        }
    assert "book_chapter_id" not in draft_columns
    # 0036 -> 0035: drop the teaching-mode column.
    command.downgrade(config, "-1")
    with sqlite3.connect(path) as connection:
        message_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(mentor_messages)")
        }
    assert "teaching_mode" not in message_columns
    # 0035 -> 0034: drop web import tables.
    command.downgrade(config, "-1")
    tables = _tables(path)
    assert "web_import_candidates" not in tables
    assert "resource_web_snapshots" not in tables
    assert "web_preview_quotas" not in tables
    # 0034 -> 0033: drop the assistant suggestions column.
    command.downgrade(config, "-1")
    with sqlite3.connect(path) as connection:
        message_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(mentor_messages)")
        }
    assert "suggestions" not in message_columns
    # 0033 -> 0032: drop applied result state, keep artifact table.
    command.downgrade(config, "-1")
    with sqlite3.connect(path) as connection:
        draft_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(learning_path_drafts)")
        }
    assert "applied_version" not in draft_columns
    assert "learning_path_artifacts" in _tables(path)
    # 0032 -> 0031: drop artifact mappings, keep drafts.
    command.downgrade(config, "-1")
    assert "learning_path_artifacts" not in _tables(path)
    # 0031 -> 0030: drop the stale marker, keep steps.
    command.downgrade(config, "-1")
    with sqlite3.connect(path) as connection:
        draft_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(learning_path_drafts)")
        }
    assert "steps_stale" not in draft_columns
    assert "steps" in draft_columns
    # 0030 -> 0029: drop structured steps and selection.
    command.downgrade(config, "-1")
    with sqlite3.connect(path) as connection:
        draft_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(learning_path_drafts)")
        }
    assert "steps" not in draft_columns
    assert "selected_resource_ids" not in draft_columns
    # 0029 -> 0028: drop candidates, restore no duplicate JSON state.
    command.downgrade(config, "-1")
    assert "learning_path_candidates" not in _tables(path)
    assert "learning_path_drafts" in _tables(path)
    # 0028 -> 0027: drop the draft table, keep mentor sessions.
    command.downgrade(config, "-1")
    assert "learning_path_drafts" not in _tables(path)

    # 0027 -> 0026: drop archive state, keep sessions.
    command.downgrade(config, "-1")
    with sqlite3.connect(path) as connection:
        session_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(mentor_sessions)")
        }
    assert "archived_at" not in session_columns

    # 0026 -> 0025: drop the inherited-source ids, keep the boolean.
    command.downgrade(config, "-1")
    with sqlite3.connect(path) as connection:
        mentor_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(mentor_messages)")
        }
    assert "answer_context_resource_ids" not in mentor_columns
    assert "answer_context_has_resource" in mentor_columns

    # 0025 -> 0024: drop quick-practice metadata, no quick drafts exist.
    command.downgrade(config, "-1")
    with sqlite3.connect(path) as connection:
        draft_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(mentor_exercise_drafts)")
        }
    assert "origin" not in draft_columns
    assert "client_request_id" not in draft_columns

    # 0024 -> 0023: data-only repair, the context column remains.
    command.downgrade(config, "-1")

    # 0023 -> 0022: drop the inherited-resource context flag.
    with sqlite3.connect(path) as connection:
        mentor_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(mentor_messages)")
        }
    assert "answer_context_has_resource" in mentor_columns
    command.downgrade(config, "-1")
    with sqlite3.connect(path) as connection:
        mentor_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(mentor_messages)")
        }
    assert "answer_context_has_resource" not in mentor_columns
    assert {"answer_focus_resource_id", "answer_focus_paragraph_id"} <= mentor_columns

    # 0022 -> 0021: drop the reading-focus columns, keep mentor messages.
    with sqlite3.connect(path) as connection:
        mentor_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(mentor_messages)")
        }
    assert {"answer_focus_resource_id", "answer_focus_paragraph_id"} <= mentor_columns
    command.downgrade(config, "-1")
    with sqlite3.connect(path) as connection:
        mentor_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(mentor_messages)")
        }
    assert "answer_focus_resource_id" not in mentor_columns
    assert "answer_focus_paragraph_id" not in mentor_columns

    # 0021 -> 0020: drop import metadata and node links, keep bank tables.
    assert "question_bank_item_nodes" in _tables(path)
    command.downgrade(config, "-1")
    assert "question_bank_item_nodes" not in _tables(path)
    assert "question_bank_items" in _tables(path)

    # 0020 -> 0019: drop the question-bank tables.
    assert "question_bank_items" in _tables(path)
    command.downgrade(config, "-1")
    assert "question_bank_items" not in _tables(path)
    assert "review_items" not in _tables(path)
    assert "question_bank_attempts" not in _tables(path)
    assert "mentor_exercise_drafts" in _tables(path)

    # 0019 -> 0018: drop the confirmation token, keep the claim timestamp.
    assert "mentor_exercise_drafts" in _tables(path)
    command.downgrade(config, "-1")
    assert "mentor_exercise_drafts" in _tables(path)

    # 0018 -> 0017: drop the confirmation claim and explanation columns.
    command.downgrade(config, "-1")
    assert "mentor_exercise_drafts" in _tables(path)
    assert "mentor_messages" in _tables(path)

    # 0017 -> 0016: drop the answer-scope columns, keep drafts.
    command.downgrade(config, "-1")
    assert "mentor_exercise_drafts" in _tables(path)

    # 0016 -> 0015: drop mentor drafts and the new columns, keep mentor core.
    command.downgrade(config, "-1")
    assert "mentor_exercise_drafts" not in _tables(path)
    assert "mentor_sessions" in _tables(path)

    # 0015 -> 0014: drop imported bytes, keep resource metadata.
    assert "resource_files" in _tables(path)
    command.downgrade(config, "-1")
    assert "resource_files" not in _tables(path)
    assert "resources" in _tables(path)

    # 0014 -> 0013：回到单凭据表结构，mentor 三表仍在。
    command.downgrade(config, "-1")
    assert "mentor_credentials" in _tables(path)

    # 0013 -> 0012：删 mentor 三表，安排表还在。
    command.downgrade(config, "-1")
    assert "mentor_sessions" not in _tables(path)
    assert "mentor_messages" not in _tables(path)
    assert "mentor_credentials" not in _tables(path)
    assert "plan_entries" in _tables(path)

    # 0012 -> 0011：删 `plan_entries`，活动表还在。
    command.downgrade(config, "-1")
    assert "plan_entries" not in _tables(path)
    assert "activities" in _tables(path)

    # 0011 -> 0010：删 `activities`，评估表还在。
    command.downgrade(config, "-1")
    assert "activities" not in _tables(path)
    assert "assessments" in _tables(path)

    # 0010 -> 0009：删评估四张表，知识结构表还在。
    command.downgrade(config, "-1")
    assert "assessments" not in _tables(path)
    assert "assessment_questions" not in _tables(path)
    assert "assessment_answers" not in _tables(path)
    assert "assessment_nodes" not in _tables(path)
    assert "knowledge_chapters" in _tables(path)

    # 0009 -> 0008：删知识结构四张表，任务与项目表还在。
    command.downgrade(config, "-1")
    assert "knowledge_chapters" not in _tables(path)
    assert "knowledge_nodes" not in _tables(path)
    assert "knowledge_node_resources" not in _tables(path)
    assert "knowledge_node_prerequisites" not in _tables(path)
    assert "tasks" in _tables(path)

    # 0008 -> 0007：删 `tasks`，项目与资源表还在。
    command.downgrade(config, "-1")
    assert "tasks" not in _tables(path)
    assert "resources" in _tables(path)

    # 0007 -> 0006：删 `resource_projects`，资源表还在。
    command.downgrade(config, "-1")
    assert "resource_projects" not in _tables(path)
    assert "resources" in _tables(path)

    # 0006 -> 0005：删 `resources`。
    command.downgrade(config, "-1")
    assert "resources" not in _tables(path)
    assert "sessions" in _tables(path)

    # 0005 -> 0004：只删 `expires_at` 索引，会话表还在。
    command.downgrade(config, "-1")
    with sqlite3.connect(path) as connection:
        indexes = {row[1] for row in connection.execute("PRAGMA index_list(sessions)")}
    assert "sessions" in _tables(path)
    assert "ix_sessions_expires_at" not in indexes

    # 0004 -> 0003：删 `sessions`。
    command.downgrade(config, "-1")
    assert "sessions" not in _tables(path)
    assert "users" in _tables(path)

    # 0003 -> 0002：删 `users`，只剩业务表。
    command.downgrade(config, "-1")
    assert "users" not in _tables(path)
    assert "learning_projects" in _tables(path)
    assert _version_rows(path) == ["0002_learning_projects"]


def test_multi_credentials_migration(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """0014 增加 name/is_active，移除单账号唯一约束，降级时保留一行。"""
    path = tmp_path / "multi-credentials.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")

    with sqlite3.connect(path) as connection:
        columns = {row[1] for row in connection.execute("PRAGMA table_info(mentor_credentials)")}
        indexes = {row[1] for row in connection.execute("PRAGMA index_list(mentor_credentials)")}
    assert {"name", "is_active"} <= columns
    assert "ix_mentor_credentials_user_active" in indexes

    insert = (
        "INSERT INTO mentor_credentials (id, user_id, name, provider, model, parameters, "
        "is_active, secret_ciphertext, format_version, key_version, created_at, updated_at) "
        "VALUES (?, 'user-a', ?, 'fake_credential', 'm', '{}', ?, 'token', 1, 1, "
        "'2026-01-01', ?)"
    )
    with sqlite3.connect(path) as connection:
        connection.execute(insert, ("a", "first", 1, "2026-01-01"))
        connection.execute(insert, ("b", "second", 0, "2026-01-02"))
        connection.commit()

    command.downgrade(config, "0013_mentor")
    with sqlite3.connect(path) as connection:
        columns = {row[1] for row in connection.execute("PRAGMA table_info(mentor_credentials)")}
        rows = connection.execute("SELECT id, user_id FROM mentor_credentials").fetchall()
    assert "name" not in columns
    assert "is_active" not in columns
    # 降级只保留 active 的那一行，恢复单账号一行。
    assert rows == [("a", "user-a")]


def test_question_bank_import_migration_roundtrip(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """0021 增加导入列与节点关联表；无导入题时可以降级并重新升级。"""
    path = tmp_path / "question-bank-import-roundtrip.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")

    with sqlite3.connect(path) as connection:
        columns = {row[1] for row in connection.execute("PRAGMA table_info(question_bank_items)")}
        link_columns = {
            row[1] for row in connection.execute("PRAGMA table_info(question_bank_item_nodes)")
        }
    assert {"origin", "content_fingerprint", "import_fingerprint"} <= columns
    assert {"bank_item_id", "node_id", "created_at"} == link_columns

    command.downgrade(config, "0020_question_bank")
    assert "question_bank_item_nodes" not in _tables(path)
    with sqlite3.connect(path) as connection:
        downgraded = {
            row[1]: row for row in connection.execute("PRAGMA table_info(question_bank_items)")
        }
    assert "origin" not in downgraded
    assert "content_fingerprint" not in downgraded
    assert "import_fingerprint" not in downgraded
    assert downgraded["original_selected_index"][3] == 1  # NOT NULL again

    command.upgrade(config, "head")
    with sqlite3.connect(path) as connection:
        restored = {
            row[1]: row for row in connection.execute("PRAGMA table_info(question_bank_items)")
        }
    assert restored["original_selected_index"][3] == 0
    assert "question_bank_item_nodes" in _tables(path)


def test_question_bank_import_downgrade_is_refused_while_imports_exist(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """导入题无法用 0020 的非空原始作答表示，降级必须显式拒绝并保留数据。"""
    path = tmp_path / "question-bank-import-refused.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")

    with sqlite3.connect(path) as connection:
        connection.execute(
            "INSERT INTO question_bank_items (id, user_id, project_id, kind, prompt, "
            "options, correct_index, origin, content_fingerprint, import_fingerprint, "
            "created_at, updated_at) VALUES ('item-1', 'user-a', 'project-1', "
            "'single-choice', '导入题', '[\"甲\", \"乙\"]', 0, 'import', 'content', "
            "'imported', '2026-01-01', '2026-01-01')"
        )
        connection.commit()

    with pytest.raises(RuntimeError, match="无法降级"):
        command.downgrade(config, "0020_question_bank")

    with sqlite3.connect(path) as connection:
        rows = connection.execute("SELECT id, origin FROM question_bank_items").fetchall()
        columns = {row[1] for row in connection.execute("PRAGMA table_info(question_bank_items)")}
    assert rows == [("item-1", "import")]
    assert "origin" in columns


def test_question_bank_import_backfills_existing_items(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """既有收藏题升级后带 assessment 来源和可用内容指纹。"""
    from app.domain.question_fingerprint import content_fingerprint

    path = tmp_path / "question-bank-import-backfill.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "0020_question_bank")
    with sqlite3.connect(path) as connection:
        connection.execute(
            "INSERT INTO question_bank_items (id, user_id, project_id, kind, prompt, "
            "options, correct_index, original_selected_index, original_answered_at, "
            "created_at, updated_at) VALUES ('item-1', 'user-a', 'project-1', "
            "'single-choice', '旧题', '[\"甲\", \"乙\"]', 0, 1, '2026-01-01', "
            "'2026-01-01', '2026-01-01')"
        )
        connection.commit()

    command.upgrade(config, "head")
    with sqlite3.connect(path) as connection:
        row = connection.execute(
            "SELECT origin, content_fingerprint FROM question_bank_items WHERE id = 'item-1'"
        ).fetchone()
    assert row[0] == "assessment"
    assert row[1] == content_fingerprint("旧题", ["甲", "乙"], 0)


def test_reading_context_backfill_marks_inherited_ordinary_turns(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    """0024 repairs old general turns from verified assistant citations."""
    path = tmp_path / "reading-context-backfill.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "0023_reading_context")

    with sqlite3.connect(path) as connection:
        connection.execute(
            "INSERT INTO mentor_sessions (id, user_id, project_id, project_name, "
            "selected_resource_ids, title, created_at, updated_at) VALUES "
            "('s1', 'user-a', 'p1', '项目', '[]', '会话', '2026-01-01', '2026-01-01'), "
            "('s2', 'user-a', 'p1', '项目', '[]', '会话', '2026-01-01', '2026-01-01')"
        )
        rows = [
            ("m1", "s1", "user", "普通一", "general", None, "2026-01-01T00:00:01"),
            ("m2", "s1", "assistant", "答一", None, None, "2026-01-01T00:00:02"),
            ("m3", "s1", "user", "引用资料的问题", "general", None, "2026-01-01T00:00:03"),
            (
                "m4",
                "s1",
                "assistant",
                "A 原文",
                None,
                '[{"resourceId":"r1","paragraphId":"p0","quote":"A","sourceName":"a"}]',
                "2026-01-01T00:00:04",
            ),
            ("m5", "s1", "user", "无引用复述 A", "general", None, "2026-01-01T00:00:05"),
            ("m6", "s1", "assistant", "复述内容", None, None, "2026-01-01T00:00:06"),
            ("m7", "s1", "user", "后续普通", None, None, "2026-01-01T00:00:07"),
            ("m8", "s1", "assistant", "后续回答", None, None, "2026-01-01T00:00:08"),
            ("m9", "s2", "user", "另一会话普通", "general", None, "2026-01-01T00:00:01"),
            ("m10", "s2", "assistant", "另一回答", None, None, "2026-01-01T00:00:02"),
        ]
        connection.executemany(
            "INSERT INTO mentor_messages (id, session_id, user_id, role, content, "
            "status, answer_scope, citations, created_at) VALUES "
            "(?, ?, 'user-a', ?, ?, 'complete', ?, ?, ?)",
            [
                (mid, session, role, content, scope, citations, created)
                for mid, session, role, content, scope, citations, created in rows
            ],
        )
        connection.commit()

    command.upgrade(config, "head")
    with sqlite3.connect(path) as connection:
        flags = dict(
            connection.execute(
                "SELECT id, answer_context_has_resource FROM mentor_messages"
            ).fetchall()
        )
    assert flags["m1"] == 0
    assert flags["m3"] == 1
    assert flags["m5"] == 1
    assert flags["m7"] == 1
    assert flags["m9"] == 0


def test_learning_path_step_downgrade_refuses_while_steps_exist(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "learning-path-step-refused.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    with sqlite3.connect(path) as connection:
        connection.execute(
            "INSERT INTO learning_path_drafts "
            "(id, user_id, project_id, goal, timeframe, study_effort, "
            "query_suggestions, selected_resource_ids, selected_candidate_ids, "
            "steps, status, version, created_at, updated_at) "
            "VALUES ('d-1', 'user-a', 'project-1', '目标', '4 周', '', '[]', "
            "'[]', '[]', '[{\"id\":\"step-1\"}]', 'draft', 2, "
            "'2026-12-05', '2026-12-05')"
        )
        connection.commit()

    with pytest.raises(RuntimeError, match="无法降级"):
        command.downgrade(config, "0029_learning_path_candidates")

    with sqlite3.connect(path) as connection:
        assert connection.execute("SELECT steps FROM learning_path_drafts").fetchone()[0]
    assert "steps" in {
        row[1] for row in sqlite3.connect(path).execute("PRAGMA table_info(learning_path_drafts)")
    }


def test_learning_path_artifact_downgrade_refuses_while_mappings_exist(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "learning-path-artifact-refused.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    with sqlite3.connect(path) as connection:
        connection.execute(
            "INSERT INTO learning_path_artifacts "
            "(id, draft_id, user_id, step_id, entity_kind, entity_id, created_at) "
            "VALUES ('a-1', 'd-1', 'user-a', 'step-1', 'task', 't-1', '2026-12-05')"
        )
        connection.commit()

    with pytest.raises(RuntimeError, match="无法降级"):
        command.downgrade(config, "0031_learning_path_steps_stale")
    with sqlite3.connect(path) as connection:
        assert connection.execute("SELECT COUNT(*) FROM learning_path_artifacts").fetchone()[0] == 1


def test_learning_path_applied_state_downgrade_refuses_while_applied(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "learning-path-applied-refused.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    with sqlite3.connect(path) as connection:
        connection.execute(
            "INSERT INTO learning_path_drafts "
            "(id, user_id, project_id, goal, timeframe, study_effort, "
            "query_suggestions, selected_resource_ids, selected_candidate_ids, "
            "steps, steps_stale, applied_version, status, version, created_at, updated_at) "
            "VALUES ('d-1', 'user-a', 'project-1', '目标', '4 周', '', '[]', '[]', '[]', "
            "'[]', 0, 2, 'applied', 2, '2026-12-05', '2026-12-05')"
        )
        connection.commit()

    with pytest.raises(RuntimeError, match="无法降级"):
        command.downgrade(config, "0032_learning_path_artifacts")
    with sqlite3.connect(path) as connection:
        assert connection.execute(
            "SELECT applied_version FROM learning_path_drafts WHERE id='d-1'"
        ).fetchone() == (2,)


def test_mentor_suggestions_downgrade_refuses_while_stored(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "mentor-suggestions-refused.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    with sqlite3.connect(path) as connection:
        connection.execute(
            "INSERT INTO mentor_sessions "
            "(id, user_id, project_id, project_name, title, selected_resource_ids, created_at, updated_at) "
            "VALUES ('s-1', 'user-a', 'project-1', '项目', '会话', '[]', '2026-12-07', '2026-12-07')"
        )
        connection.execute(
            "INSERT INTO mentor_messages "
            "(id, session_id, user_id, role, content, status, suggestions, created_at) "
            "VALUES ('m-1', 's-1', 'user-a', 'assistant', '', 'complete', '{\"items\":[]}', '2026-12-07')"
        )
        connection.commit()

    with pytest.raises(RuntimeError, match="无法降级"):
        command.downgrade(config, "0033_learning_path_applied_state")
    with sqlite3.connect(path) as connection:
        assert (
            connection.execute("SELECT suggestions FROM mentor_messages WHERE id='m-1'").fetchone()[
                0
            ]
            is not None
        )


def test_upgrade_head_creates_web_import_tables(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "web-import-tables.db"
    command.upgrade(make_alembic_config(_database_url(path)), "head")

    tables = _tables(path)
    assert {
        "web_import_candidates",
        "resource_web_snapshots",
        "web_preview_quotas",
    } <= tables

    with sqlite3.connect(path) as connection:
        candidate_columns = {
            row[1]
            for row in connection.execute("PRAGMA table_info(web_import_candidates)").fetchall()
        }
        snapshot_columns = {
            row[1]
            for row in connection.execute("PRAGMA table_info(resource_web_snapshots)").fetchall()
        }
        candidate_indexes = {
            row[1]
            for row in connection.execute("PRAGMA index_list(web_import_candidates)").fetchall()
        }

    assert {
        "id",
        "user_id",
        "project_id",
        "requested_url",
        "resolved_url",
        "title",
        "source_name",
        "content_type",
        "charset",
        "text",
        "excerpt",
        "text_bytes",
        "html_sha256",
        "text_sha256",
        "extractor_version",
        "coverage",
        "status",
        "confirmed_resource_id",
        "confirm_started_at",
        "fetched_at",
        "expires_at",
        "created_at",
    } == candidate_columns
    assert {
        "resource_id",
        "requested_url",
        "resolved_url",
        "content_type",
        "charset",
        "text",
        "text_bytes",
        "html_sha256",
        "text_sha256",
        "extractor_version",
        "coverage",
        "fetched_at",
        "created_at",
    } == snapshot_columns
    assert "ix_web_import_candidates_user_status" in candidate_indexes
    assert "ix_web_import_candidates_user_expires" in candidate_indexes


def _insert_web_candidate(path: Path, status: str) -> None:
    with sqlite3.connect(path) as connection:
        connection.execute(
            "INSERT INTO web_import_candidates "
            "(id, user_id, requested_url, resolved_url, title, source_name, content_type, "
            "charset, text, excerpt, text_bytes, html_sha256, text_sha256, extractor_version, "
            "coverage, status, fetched_at, expires_at, created_at) "
            "VALUES (?, 'user-a', 'https://example.org/a', 'https://example.org/a', "
            "'文章', 'example.org', 'text/html', 'utf-8', '正文', '正文', 6, "
            "'h', 't', 'trafilatura-2.4.0', '{}', ?, "
            "'2026-12-07', '2026-12-07', '2026-12-07')",
            (f"c-{status}", status),
        )
        connection.commit()


def _insert_web_snapshot(path: Path) -> None:
    with sqlite3.connect(path) as connection:
        connection.execute(
            "INSERT INTO resource_web_snapshots "
            "(resource_id, requested_url, resolved_url, content_type, charset, text, text_bytes, "
            "html_sha256, text_sha256, extractor_version, coverage, fetched_at, created_at) "
            "VALUES ('r-1', 'https://example.org/a', 'https://example.org/a', 'text/html', "
            "'utf-8', '正文', 6, 'h', 't', 'trafilatura-2.4.0', '{}', "
            "'2026-12-07', '2026-12-07')"
        )
        connection.commit()


def _assert_web_import_tables_intact(path: Path, *, candidate: bool, snapshot: bool) -> None:
    tables = _tables(path)
    assert "web_import_candidates" in tables
    assert "resource_web_snapshots" in tables
    assert "web_preview_quotas" in tables
    with sqlite3.connect(path) as connection:
        assert connection.execute("SELECT COUNT(*) FROM web_import_candidates").fetchone()[0] == (
            1 if candidate else 0
        )
        assert connection.execute("SELECT COUNT(*) FROM resource_web_snapshots").fetchone()[0] == (
            1 if snapshot else 0
        )


@pytest.mark.parametrize("status", ["pending", "confirming", "confirmed"])
def test_web_import_downgrade_refuses_each_unfinished_candidate_status(
    tmp_path: Path, make_alembic_config: Callable[[str], Config], status: str
) -> None:
    path = tmp_path / f"web-import-{status}.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    _insert_web_candidate(path, status)

    with pytest.raises(RuntimeError, match="无法降级"):
        command.downgrade(config, "0034_mentor_suggestions")

    _assert_web_import_tables_intact(path, candidate=True, snapshot=False)
    with sqlite3.connect(path) as connection:
        assert connection.execute(
            "SELECT status FROM web_import_candidates WHERE id=?", (f"c-{status}",)
        ).fetchone() == (status,)


def test_web_import_downgrade_refuses_a_snapshot_without_candidates(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "web-import-snapshot.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    _insert_web_snapshot(path)

    with pytest.raises(RuntimeError, match="无法降级"):
        command.downgrade(config, "0034_mentor_suggestions")

    _assert_web_import_tables_intact(path, candidate=False, snapshot=True)
    with sqlite3.connect(path) as connection:
        assert (
            connection.execute(
                "SELECT text FROM resource_web_snapshots WHERE resource_id='r-1'"
            ).fetchone()[0]
            == "正文"
        )


def test_web_import_downgrade_allows_cancelled_candidates_only(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "web-import-cancelled.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    _insert_web_candidate(path, "cancelled")

    command.downgrade(config, "0034_mentor_suggestions")

    assert _version_rows(path) == ["0034_mentor_suggestions"]
    tables = _tables(path)
    assert "web_import_candidates" not in tables
    assert "resource_web_snapshots" not in tables
    assert "web_preview_quotas" not in tables


def test_web_import_downgrade_allows_no_data(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "web-import-empty.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")

    command.downgrade(config, "0034_mentor_suggestions")

    assert _version_rows(path) == ["0034_mentor_suggestions"]
    assert "web_import_candidates" not in _tables(path)


def test_mentor_messages_has_the_teaching_mode_column(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "mentor-teaching-column.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")

    with sqlite3.connect(path) as connection:
        columns = {
            row[1]: row[3]
            for row in connection.execute("PRAGMA table_info(mentor_messages)").fetchall()
        }

    assert "teaching_mode" in columns
    assert columns["teaching_mode"] == 0  # nullable


def test_downgrade_refuses_while_teaching_mode_requests_exist(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "mentor-teaching-downgrade.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    with sqlite3.connect(path) as connection:
        connection.execute(
            "INSERT INTO mentor_messages "
            "(id, session_id, user_id, role, content, status, teaching_mode, created_at) "
            "VALUES ('m-1', 's-1', 'u-1', 'user', '你好', 'complete', 'hint', '2026-12-01')"
        )
        connection.commit()

    # 0038 -> 0037 -> 0036 drops empty book state; 0036 refuses while teaching modes exist.
    command.downgrade(config, "-1")
    command.downgrade(config, "-1")
    with pytest.raises(RuntimeError):
        command.downgrade(config, "-1")

    assert _version_rows(path) == ["0036_mentor_teaching_mode"]
    with sqlite3.connect(path) as connection:
        assert (
            connection.execute(
                "SELECT teaching_mode FROM mentor_messages WHERE id = 'm-1'"
            ).fetchone()[0]
            == "hint"
        )


def test_downgrade_removes_teaching_mode_when_no_request_exists(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "mentor-teaching-downgrade-clean.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    with sqlite3.connect(path) as connection:
        connection.execute(
            "INSERT INTO mentor_messages "
            "(id, session_id, user_id, role, content, status, created_at) "
            "VALUES ('m-1', 's-1', 'u-1', 'user', '你好', 'complete', '2026-12-01')"
        )
        connection.commit()

    command.downgrade(config, "-1")  # 0038 -> 0037
    command.downgrade(config, "-1")  # 0037 -> 0036
    command.downgrade(config, "-1")  # 0036 -> 0035

    assert _version_rows(path) == ["0035_web_import"]
    with sqlite3.connect(path) as connection:
        columns = {row[1] for row in connection.execute("PRAGMA table_info(mentor_messages)")}
    assert "teaching_mode" not in columns

    command.upgrade(config, "head")
    with sqlite3.connect(path) as connection:
        columns = {row[1] for row in connection.execute("PRAGMA table_info(mentor_messages)")}
    assert "teaching_mode" in columns


def test_learning_book_tables_and_constraints_exist(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "learning-books.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")

    tables = _tables(path)
    for table in (
        "learning_books",
        "learning_book_chapters",
        "learning_book_generation_runs",
        "learning_book_chapter_previews",
    ):
        assert table in tables

    with sqlite3.connect(path) as connection:
        draft_columns = {
            row[1]: row[3]
            for row in connection.execute("PRAGMA table_info(mentor_exercise_drafts)")
        }
        assert draft_columns["book_chapter_id"] == 0
        book_columns = {
            row[1]: row[3] for row in connection.execute("PRAGMA table_info(learning_books)")
        }
        assert book_columns["outline_stale"] == 1
        book_indexes = {row[1] for row in connection.execute("PRAGMA index_list(learning_books)")}
        run_indexes = {
            row[1] for row in connection.execute("PRAGMA index_list(learning_book_generation_runs)")
        }
    assert book_indexes
    assert run_indexes


def test_learning_book_unique_constraints(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "learning-book-unique.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    with sqlite3.connect(path) as connection:
        connection.execute(
            "INSERT INTO learning_projects (id, user_id, name, goal, description, subject, "
            "status, created_at, updated_at) VALUES ('p-1', 'u-1', '项目', '', '', '', "
            "'active', '2026-12-01', '2026-12-01')"
        )
        connection.execute(
            "INSERT INTO learning_books (id, user_id, project_id, goal, status, "
            "selected_resource_ids, outline_version, generation_epoch, created_at, updated_at) "
            "VALUES ('b-1', 'u-1', 'p-1', '目标', 'outline_draft', '[]', 1, 0, "
            "'2026-12-01', '2026-12-01')"
        )
        with pytest.raises(sqlite3.IntegrityError):
            connection.execute(
                "INSERT INTO learning_books (id, user_id, project_id, goal, status, "
                "selected_resource_ids, outline_version, generation_epoch, created_at, "
                "updated_at) VALUES ('b-2', 'u-1', 'p-1', '目标', 'outline_draft', '[]', 1, 0, "
                "'2026-12-01', '2026-12-01')"
            )
        connection.execute(
            "INSERT INTO learning_book_chapters (id, book_id, position, title, content, "
            "citations, status, version, created_at, updated_at) VALUES ('c-1', 'b-1', 0, "
            "'第一章', '', '[]', 'outline', 1, '2026-12-01', '2026-12-01')"
        )
        common = (
            "INSERT INTO learning_book_generation_runs (id, user_id, book_id, chapter_id, "
            "kind, status, claim_token, lease_expires_at, request_fingerprint, "
            "client_request_id, base_outline_version, base_chapter_version, sources_snapshot, "
            "active_outline_book_id, active_chapter_id, created_at, updated_at) VALUES "
        )
        connection.execute(
            common + "('r-1', 'u-1', 'b-1', NULL, 'outline', 'running', 't-1', '2026-12-02', "
            "'f-1', 'req-1', 1, NULL, '{}', 'b-1', NULL, '2026-12-01', '2026-12-01')"
        )
        with pytest.raises(sqlite3.IntegrityError):
            connection.execute(
                common + "('r-2', 'u-1', 'b-1', NULL, 'outline', 'running', 't-2', '2026-12-02', "
                "'f-2', 'req-2', 1, NULL, '{}', 'b-1', NULL, '2026-12-01', '2026-12-01')"
            )
        connection.execute(
            common + "('r-3', 'u-1', 'b-1', 'c-1', 'chapter', 'running', 't-3', '2026-12-02', "
            "'f-3', 'req-3', NULL, 1, '{}', NULL, 'c-1', '2026-12-01', '2026-12-01')"
        )
        with pytest.raises(sqlite3.IntegrityError):
            connection.execute(
                common + "('r-4', 'u-1', 'b-1', 'c-1', 'chapter', 'running', 't-4', '2026-12-02', "
                "'f-4', 'req-4', NULL, 1, '{}', NULL, 'c-1', '2026-12-01', '2026-12-01')"
            )
        with pytest.raises(sqlite3.IntegrityError):
            connection.execute(
                common + "('r-5', 'u-1', 'b-1', NULL, 'outline', 'running', 't-5', '2026-12-02', "
                "'f-5', 'req-1', 1, NULL, '{}', NULL, NULL, '2026-12-01', '2026-12-01')"
            )
        connection.commit()


def test_learning_book_downgrade_refuses_with_data(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "learning-book-downgrade-data.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    with sqlite3.connect(path) as connection:
        connection.execute(
            "INSERT INTO learning_projects (id, user_id, name, goal, description, subject, "
            "status, created_at, updated_at) VALUES ('p-1', 'u-1', '项目', '', '', '', "
            "'active', '2026-12-01', '2026-12-01')"
        )
        connection.execute(
            "INSERT INTO learning_books (id, user_id, project_id, goal, status, "
            "selected_resource_ids, outline_version, generation_epoch, created_at, updated_at) "
            "VALUES ('b-1', 'u-1', 'p-1', '目标', 'outline_draft', '[]', 1, 0, "
            "'2026-12-01', '2026-12-01')"
        )
        connection.commit()

    # The book tables hold data, so the 0037 downgrade itself must refuse.
    with pytest.raises(RuntimeError):
        command.downgrade(config, "-1")

    assert _version_rows(path) == ["0038_learning_book_outline_stale"]
    with sqlite3.connect(path) as connection:
        assert connection.execute("SELECT COUNT(*) FROM learning_books").fetchone()[0] == 1


def test_learning_book_downgrade_roundtrip_when_empty(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "learning-book-downgrade-empty.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    with sqlite3.connect(path) as connection:
        connection.execute(
            "INSERT INTO mentor_exercise_drafts (id, user_id, project_id, resource_ids, "
            "payload, status, origin, created_at, updated_at) VALUES ('d-1', 'u-1', 'p-1', "
            "'[]', '{}', 'pending', 'mentor', '2026-12-01', '2026-12-01')"
        )
        connection.commit()

    command.downgrade(config, "-1")  # 0038 -> 0037
    command.downgrade(config, "-1")  # 0037 -> 0036

    assert _version_rows(path) == ["0036_mentor_teaching_mode"]
    assert "learning_books" not in _tables(path)
    with sqlite3.connect(path) as connection:
        columns = {
            row[1] for row in connection.execute("PRAGMA table_info(mentor_exercise_drafts)")
        }
        assert "book_chapter_id" not in columns
        assert (
            connection.execute("SELECT origin FROM mentor_exercise_drafts").fetchone()[0]
            == "mentor"
        )

    command.upgrade(config, "head")
    assert _version_rows(path) == ["0038_learning_book_outline_stale"]


def test_learning_book_downgrade_refuses_book_origin_draft(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "learning-book-origin-draft.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    with sqlite3.connect(path) as connection:
        connection.execute(
            "INSERT INTO mentor_exercise_drafts (id, user_id, project_id, resource_ids, "
            "payload, status, origin, created_at, updated_at) VALUES ('d-book', 'u-1', "
            "'p-1', '[]', '{}', 'pending', 'book', '2026-12-01', '2026-12-01')"
        )
        connection.commit()

    # 0038 -> 0037 drops only the empty stale marker; the 0037 draft guard refuses next.
    command.downgrade(config, "-1")
    with pytest.raises(RuntimeError):
        command.downgrade(config, "-1")

    assert _version_rows(path) == ["0037_learning_books"]
    assert "learning_books" in _tables(path)
    with sqlite3.connect(path) as connection:
        row = connection.execute(
            "SELECT origin, book_chapter_id FROM mentor_exercise_drafts WHERE id='d-book'"
        ).fetchone()
        assert row == ("book", None)


def test_learning_book_downgrade_refuses_chapter_linked_draft(
    tmp_path: Path, make_alembic_config: Callable[[str], Config]
) -> None:
    path = tmp_path / "learning-book-linked-draft.db"
    config = make_alembic_config(_database_url(path))
    command.upgrade(config, "head")
    with sqlite3.connect(path) as connection:
        connection.execute(
            "INSERT INTO mentor_exercise_drafts (id, user_id, project_id, resource_ids, "
            "payload, status, origin, book_chapter_id, created_at, updated_at) VALUES "
            "('d-linked', 'u-1', 'p-1', '[]', '{}', 'pending', 'mentor', 'c-missing', "
            "'2026-12-01', '2026-12-01')"
        )
        connection.commit()

    command.downgrade(config, "-1")  # 0038 -> 0037 drops the empty stale marker.
    with pytest.raises(RuntimeError):
        command.downgrade(config, "-1")

    assert _version_rows(path) == ["0037_learning_books"]
    with sqlite3.connect(path) as connection:
        row = connection.execute(
            "SELECT origin, book_chapter_id FROM mentor_exercise_drafts WHERE id='d-linked'"
        ).fetchone()
        assert row == ("mentor", "c-missing")
