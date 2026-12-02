"""学习证据与掌握度的唯一推导入口。

对应 openspec/changes/assessment-domain 的 design.md D4 / D5：

* 证据是**投影**：已完成的、覆盖某个知识点的评估，每次产生一条证据；
* 证据的事实源是评估与作答记录，不生成解释性文字——分数与对错都是算出来的；
* 掌握度规则固定且可测试：`percent = round(得分 / 满分 * 100)`，
  `<60` 学习中、`60–84` 熟悉、`>=85` 掌握；
* **没有证据就没有掌握度**：返回 `None`，界面显示「未评估」，而不是 0% 或"未开始"。

本模块只读，不写库。写入由 `app/domain/assessments.py` 负责。
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.assessments import STATUS_COMPLETED
from app.domain.percentages import percent_half_up
from app.models.assessment import AssessmentNodeRow, AssessmentRow

__all__ = [
    "MASTERY_FAMILIAR_THRESHOLD",
    "MASTERY_MASTERED_THRESHOLD",
    "EvidenceEntry",
    "Mastery",
    "level_for",
    "mastery_by_node",
    "percent_for",
]

#: 掌握等级的两个阈值。规则写在这里，测试与文档都引用同一组常量。
MASTERY_FAMILIAR_THRESHOLD = 60
MASTERY_MASTERED_THRESHOLD = 85

#: 证据来源：业务 API 的掌握度只来自真实作答记录。
BASIS_RECORDED = "recorded"


@dataclass(frozen=True)
class EvidenceEntry:
    """一条可追溯的学习证据。"""

    basis: str
    source: str
    note: str
    assessment_id: str
    occurred_at: datetime


@dataclass(frozen=True)
class Mastery:
    """由一个或多个已完成评估推导出的掌握状态。"""

    level: str
    percent: int
    basis: str
    evidence: tuple[EvidenceEntry, ...]


def percent_for(awarded: int, possible: int) -> int:
    """得分比 → 百分比，**四舍五入（half-up）**。

    刻意不用 Python 的 `round()`：它是银行家舍入（84.5 → 84），而前端 Mock 用
    `Math.round`（84.5 → 85）。同一条证据在两种数据源下得到不同等级，是最难解释的
    不一致。算法集中在 `app.domain.percentages`，与学习计划的完成率共用同一份实现。
    """
    return percent_half_up(awarded, possible)


def level_for(percent: int) -> str:
    """百分比 → 掌握等级。阈值集中在模块常量里，规则只有这一处。"""
    if percent < MASTERY_FAMILIAR_THRESHOLD:
        return "learning"
    if percent < MASTERY_MASTERED_THRESHOLD:
        return "familiar"
    return "mastered"


async def mastery_by_node(
    session: AsyncSession,
    node_ids: Sequence[str],
) -> dict[str, Mastery]:
    """批量计算一组知识点的掌握度。

    只读取该账号的**已完成**评估（调用方保证 node_ids 已按账号过滤）。
    覆盖同一节点的多次评估**全部**计入：percent 用总得分 / 总满分，
    证据列表逐条列出——只看最近一次会让一次低分抹掉前面所有好成绩，
    而证据列表仍然显示全部记录，界面会自相矛盾。
    """
    if not node_ids:
        return {}

    rows = (
        await session.execute(
            select(
                AssessmentNodeRow.node_id,
                AssessmentRow.id,
                AssessmentRow.title,
                AssessmentRow.score,
                AssessmentRow.max_score,
                AssessmentRow.completed_at,
            )
            .join(AssessmentRow, AssessmentRow.id == AssessmentNodeRow.assessment_id)
            .where(
                AssessmentNodeRow.node_id.in_(node_ids),
                AssessmentRow.status == STATUS_COMPLETED,
                AssessmentRow.score.is_not(None),
                AssessmentRow.max_score.is_not(None),
                AssessmentRow.max_score > 0,
            )
            .order_by(AssessmentRow.completed_at, AssessmentRow.id)
        )
    ).all()

    grouped: dict[str, list[tuple[str, str, int, int, datetime]]] = {}
    for node_id, assessment_id, title, score, max_score, completed_at in rows:
        if completed_at is None or score is None or max_score is None:
            continue
        grouped.setdefault(node_id, []).append(
            (assessment_id, title, score, max_score, completed_at)
        )

    result: dict[str, Mastery] = {}
    for node_id, entries in grouped.items():
        awarded = sum(entry[2] for entry in entries)
        possible = sum(entry[3] for entry in entries)
        percent = percent_for(awarded, possible)
        result[node_id] = Mastery(
            level=level_for(percent),
            percent=percent,
            basis=BASIS_RECORDED,
            evidence=tuple(
                EvidenceEntry(
                    basis=BASIS_RECORDED,
                    source=f"评估「{title}」",
                    note=(f"答对 {score} / {max_score} 分（{percent_for(score, max_score)}%）"),
                    assessment_id=assessment_id,
                    occurred_at=completed_at,
                )
                for assessment_id, title, score, max_score, completed_at in entries
            ),
        )
    return result
