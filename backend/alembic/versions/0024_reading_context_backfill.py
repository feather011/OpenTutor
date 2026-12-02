"""Repair inherited-resource flags from verified assistant citations.

Revision ID: 0024_reading_context_backfill
Revises: 0023_reading_context

0023 added `answer_context_has_resource` and marked direct resource-scoped
turns. This data-only migration pairs each old user turn with its completed
assistant answer in session order. Once an assistant answer carries a non-empty
verified citation array, that turn and later ordinary turns in the same session
may have inherited resource material, so they are conservatively marked true
(false -> true only; existing true flags are preserved). Other sessions and
ordinary turns before the first cited answer are untouched.
"""

from __future__ import annotations

import json
from collections import defaultdict
from typing import Any

import sqlalchemy as sa
from alembic import op

revision = "0024_reading_context_backfill"
down_revision = "0023_reading_context"
branch_labels = None
depends_on = None


def _has_citations(value: Any) -> bool:
    if value is None:
        return False
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except json.JSONDecodeError:
            return False
    return isinstance(value, list) and bool(value)


def upgrade() -> None:
    bind = op.get_bind()
    rows = list(
        bind.execute(
            sa.text(
                "SELECT id, session_id, role, status, answer_scope, citations "
                "FROM mentor_messages ORDER BY session_id, created_at, id"
            )
        ).mappings()
    )
    by_session: dict[str, list[Any]] = defaultdict(list)
    for row in rows:
        by_session[str(row["session_id"])].append(row)

    for messages in by_session.values():
        inherited = False
        index = 0
        while index < len(messages):
            user = messages[index]
            if user["role"] != "user":
                index += 1
                continue
            assistant = None
            next_index = index + 1
            while next_index < len(messages) and messages[next_index]["role"] != "user":
                candidate = messages[next_index]
                if candidate["role"] == "assistant" and candidate["status"] == "complete":
                    assistant = candidate
                    break
                next_index += 1
            scope = user["answer_scope"]
            if scope in (None, "general") and (
                inherited or (assistant is not None and _has_citations(assistant["citations"]))
            ):
                bind.execute(
                    sa.text(
                        "UPDATE mentor_messages SET answer_context_has_resource = :true "
                        "WHERE id = :id AND answer_context_has_resource = :false"
                    ),
                    {"true": True, "false": False, "id": user["id"]},
                )
            if assistant is not None and _has_citations(assistant["citations"]):
                inherited = True
            index = next_index + 1 if assistant is not None else index + 1


def downgrade() -> None:
    # Data-only repair. The previous flags are not recoverable without losing
    # legitimate markers, so downgrade leaves the column contents intact.
    pass
