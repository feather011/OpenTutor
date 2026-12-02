"""Content fingerprint used for CSV import deduplication."""

from __future__ import annotations

import hashlib
import json
import unicodedata

__all__ = ["content_fingerprint", "import_fingerprint"]


def _normalize(text: str) -> str:
    normalized = unicodedata.normalize("NFKC", text)
    return " ".join(normalized.casefold().split())


def content_fingerprint(
    prompt: str, options: list[str] | tuple[str, ...], correct_index: int
) -> str:
    """Stable identity of a question's content, independent of storage origin."""
    payload = json.dumps(
        [
            _normalize(prompt),
            [_normalize(option) for option in options],
            int(correct_index),
        ],
        ensure_ascii=False,
        separators=(",", ":"),
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def import_fingerprint(project_id: str, content_hash: str) -> str:
    """Scope a content hash to one project for the imported-row unique key."""
    return hashlib.sha256(f"{project_id}|{content_hash}".encode()).hexdigest()
