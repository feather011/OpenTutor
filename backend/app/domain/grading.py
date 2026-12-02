"""The one deterministic single-choice grading rule.

Assessment submission and question-bank practice both call this helper, so the
two paths cannot drift apart.
"""

from __future__ import annotations

from app.core.errors import InvalidInput

__all__ = ["grade_single_choice"]


def grade_single_choice(
    correct_index: int,
    selected_index: int,
    option_count: int,
    *,
    position: int | None = None,
) -> bool:
    """Validate the selected option and return whether it is correct."""
    if not 0 <= selected_index < option_count:
        prefix = f"第 {position} 题：" if position is not None else ""
        raise InvalidInput(f"{prefix}选项不在范围内")
    return selected_index == correct_index
