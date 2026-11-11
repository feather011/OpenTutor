"""项目关系的派生入口。

验证两件事：

1. 关系数据只有**一个**读取入口（design.md D8），项目表上不存关系列表；
2. "确实没有关系"与"关系尚未持久化"可以被区分（决策 B1）。
"""

from __future__ import annotations

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.project_relations import (
    RELATION_KINDS,
    ProjectRelations,
    RelationAvailability,
    derive_project_relations,
)


async def test_关系尚未持久化时每一类都报告不可用(migrated_session: AsyncSession) -> None:
    relations = await derive_project_relations(migrated_session, "p-1")

    for kind in RELATION_KINDS:
        assert relations.availability_for(kind) is RelationAvailability.UNAVAILABLE
        assert relations.ids_for(kind) == ()


async def test_派生结果覆盖全部五类关系(migrated_session: AsyncSession) -> None:
    relations = await derive_project_relations(migrated_session, "p-1")

    assert set(relations.availability) == set(RELATION_KINDS)
    assert relations.resource_ids == ()
    assert relations.knowledge_node_ids == ()
    assert relations.task_ids == ()
    assert relations.assessment_ids == ()
    assert relations.mentor_session_ids == ()


def test_可用状态下的空列表与不可用状态下的空列表含义不同() -> None:
    """核心区分：同样是空列表，"确实没有"与"还没持久化"不是一回事。"""
    empty_but_authoritative = ProjectRelations(
        resource_ids=(),
        knowledge_node_ids=(),
        task_ids=(),
        assessment_ids=(),
        mentor_session_ids=(),
        availability=dict.fromkeys(RELATION_KINDS, RelationAvailability.AVAILABLE),
    )

    assert empty_but_authoritative.ids_for("resourceIds") == ()
    assert empty_but_authoritative.availability_for("resourceIds") is RelationAvailability.AVAILABLE


def test_未知关系类别按不可用处理() -> None:
    relations = ProjectRelations(
        resource_ids=(),
        knowledge_node_ids=(),
        task_ids=(),
        assessment_ids=(),
        mentor_session_ids=(),
        availability=dict.fromkeys(RELATION_KINDS, RelationAvailability.UNAVAILABLE),
    )

    assert relations.ids_for("unknownIds") == ()
    assert relations.availability_for("unknownIds") is RelationAvailability.UNAVAILABLE


@pytest.mark.parametrize("kind", RELATION_KINDS)
def test_每一类关系都有明确的可查询状态(kind: str) -> None:
    relations = ProjectRelations(
        resource_ids=(),
        knowledge_node_ids=(),
        task_ids=(),
        assessment_ids=(),
        mentor_session_ids=(),
        availability=dict.fromkeys(RELATION_KINDS, RelationAvailability.UNAVAILABLE),
    )

    assert relations.availability_for(kind) in set(RelationAvailability)
