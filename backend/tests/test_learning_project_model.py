"""`learning_projects` 表模型。

对应 tasks.md 2.2：列集合、归属用户非空、**不含任何资源 id 列表列**。
"""

from __future__ import annotations

from typing import cast

from sqlalchemy import DateTime, String, Table

from app.models.learning_project import LearningProjectRow

EXPECTED_COLUMNS = {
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


def _table() -> Table:
    return cast(Table, LearningProjectRow.__table__)


def _columns() -> set[str]:
    return set(_table().columns.keys())


def test_表名是_learning_projects() -> None:
    assert LearningProjectRow.__tablename__ == "learning_projects"


def test_列集合与规格一致() -> None:
    assert _columns() == EXPECTED_COLUMNS


def test_归属用户列非空且有索引() -> None:
    column = _table().columns["user_id"]

    assert column.nullable is False
    assert column.index is True
    # 所有查询都带 user_id 过滤，这条索引是列表与详情的主路径。
    indexes = {index.name for index in _table().indexes}
    assert "ix_learning_projects_user_id" in indexes


def test_不保存任何关系id列表列() -> None:
    """关系是派生值（design.md D8），表上不得出现关系列表列。"""
    columns = _columns()

    assert not [name for name in columns if "resource" in name]
    assert not [name for name in columns if "knowledge" in name]
    assert not [name for name in columns if "task" in name]
    assert not [name for name in columns if "assessment" in name]
    assert not [name for name in columns if "mentor" in name]
    assert not [name for name in columns if name.endswith("_ids")]


def test_关键列的类型() -> None:
    table = _table()

    assert isinstance(table.columns["id"].type, String)
    assert table.columns["id"].type.length == 36
    assert isinstance(table.columns["user_id"].type, String)
    assert isinstance(table.columns["created_at"].type, DateTime)
    assert table.columns["created_at"].type.timezone is True
    assert isinstance(table.columns["updated_at"].type, DateTime)
    assert table.columns["updated_at"].type.timezone is True
