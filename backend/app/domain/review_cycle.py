"""Shared review-cycle semantics for the review page and mentor suggestions.

The frontend has the same rule in ``src/lib/review-cycle.ts``: an attempt on or
after the planned date completes the current cycle; a future planned date is
scheduled; otherwise a past/today planned date is due.
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import date
from typing import Literal

__all__ = ["ReviewCycleState", "review_cycle_state"]

ReviewCycleState = Literal["scheduled", "completed", "due"]


def review_cycle_state(
    planned_date: date, attempt_dates: Iterable[date], today: date
) -> ReviewCycleState:
    if planned_date > today:
        return "scheduled"
    if any(answered_on >= planned_date for answered_on in attempt_dates):
        return "completed"
    return "due"
