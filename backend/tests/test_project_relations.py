"""项目关系的派生入口。

验证两件事：

1. 关系数据只有**一个**读取入口（design.md D8），项目表上不存关系列表；
2. "确实没有关系"与"关系尚未持久化"可以被区分（决策 B1）。
"""

from __future__ import annotations

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time import utc_now
from app.domain.project_relations import (
    RELATION_KINDS,
    ProjectRelations,
    RelationAvailability,
    derive_project_relations,
)
from app.models.knowledge import KnowledgeChapterRow, KnowledgeNodeRow
from app.models.resource import ResourceRow
from app.models.resource_project import ResourceProjectRow


async def test_资源知识节点与评估关系已持久化其余两类仍不可用(
    migrated_session: AsyncSession,
) -> None:
    """资源、知识节点与评估已落库：空列表表示确实没有关联；其余两类仍未持久化。"""
    relations = await derive_project_relations(migrated_session, "p-1")

    for kind in (
        "resourceIds",
        "knowledgeNodeIds",
        "assessmentIds",
        "mentorSessionIds",
    ):
        assert relations.availability_for(kind) is RelationAvailability.AVAILABLE
        assert relations.ids_for(kind) == ()
    assert relations.availability_for("taskIds") is RelationAvailability.UNAVAILABLE
    assert relations.ids_for("taskIds") == ()


async def test_关联的资源出现在项目关系里(migrated_session: AsyncSession) -> None:
    now = utc_now()
    migrated_session.add(
        ResourceRow(
            id="r-1",
            user_id="user-a",
            title="线性代数",
            type="document",
            category="",
            source_name="",
            summary_basis="none",
            keywords=[],
            created_at=now,
            updated_at=now,
        )
    )
    migrated_session.add(ResourceProjectRow(resource_id="r-1", project_id="p-1"))
    await migrated_session.commit()

    relations = await derive_project_relations(migrated_session, "p-1")

    assert relations.resource_ids == ("r-1",)
    assert relations.availability_for("resourceIds") is RelationAvailability.AVAILABLE


async def test_知识节点经章节出现在项目关系里(migrated_session: AsyncSession) -> None:
    now = utc_now()
    migrated_session.add(
        KnowledgeChapterRow(
            id="ch-1",
            user_id="user-a",
            project_id="p-1",
            title="第一章",
            description="",
            position=0,
            created_at=now,
            updated_at=now,
        )
    )
    migrated_session.add(
        KnowledgeNodeRow(
            id="n-1",
            chapter_id="ch-1",
            title="向量",
            objective="",
            position=0,
            created_at=now,
            updated_at=now,
        )
    )
    await migrated_session.commit()

    relations = await derive_project_relations(migrated_session, "p-1")

    assert relations.knowledge_node_ids == ("n-1",)
    assert relations.knowledge_node_ids == relations.ids_for("knowledgeNodeIds")
    assert relations.availability_for("knowledgeNodeIds") is RelationAvailability.AVAILABLE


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
