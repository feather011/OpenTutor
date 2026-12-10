"""Stable request identity for learning-book generation runs.

The fingerprint covers the request's declared inputs, not live source hashes.
Replaying the same id and fingerprint returns the first run and its snapshot;
the same id with a different declared input is rejected.
"""

from __future__ import annotations

import hashlib
import json

__all__ = ["PROMPT_VERSION", "request_fingerprint"]

PROMPT_VERSION = "learning-book-v1"


def request_fingerprint(
    *,
    user_id: str,
    book_id: str,
    kind: str,
    chapter_id: str | None,
    base_outline_version: int | None,
    base_chapter_version: int | None,
    selected_resource_ids: list[str] | tuple[str, ...],
    prompt_version: str = PROMPT_VERSION,
) -> str:
    raw = json.dumps(
        {
            "userId": user_id,
            "bookId": book_id,
            "kind": kind,
            "chapterId": chapter_id,
            "baseOutlineVersion": base_outline_version,
            "baseChapterVersion": base_chapter_version,
            "resourceIds": list(selected_resource_ids),
            "promptVersion": prompt_version,
        },
        sort_keys=True,
    )
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()
