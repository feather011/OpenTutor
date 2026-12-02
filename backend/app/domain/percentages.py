"""百分比取整规则（唯一实现）。

掌握度与学习计划的完成率都必须使用**四舍五入（half-up）**，并且与前端
`Math.round` 逐位一致。Python 内置 `round()` 是银行家舍入（84.5 → 84），
两者混用会让同一条数据在不同页面显示不同结果——所以这里只保留一份整数算法。
"""

from __future__ import annotations

__all__ = ["percent_half_up"]


def percent_half_up(numerator: int, denominator: int) -> int:
    """`numerator / denominator` 的百分比，四舍五入（half-up）。"""
    return (numerator * 200 + denominator) // (2 * denominator)
