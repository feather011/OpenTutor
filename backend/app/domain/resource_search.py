"""Bounded lexical retrieval over a project's readable resources.

The first increment is deliberately local: no index, no embeddings, no external
calls. Paragraph identity and readability come from ``ResourceTextService``;
this module only decides which authorized paragraphs are relevant to the
learner's question, and reports how much of the scope it actually covered.
"""

from __future__ import annotations

import math
import re
import unicodedata
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError
from app.domain.resource_text import ResourceTextService
from app.domain.resources import Resource, ResourceService

__all__ = [
    "MAX_PARAGRAPHS",
    "MAX_RESULTS",
    "MAX_RESULT_BYTES",
    "MAX_SOURCE_BYTES",
    "MAX_SOURCE_FILES",
    "ResourceSearchService",
    "SearchCoverage",
    "SearchHit",
    "SearchOutcome",
]

#: A turn reads at most this many resources before marking coverage partial.
MAX_SOURCE_FILES = 32
#: Total original-file budget for one turn.
MAX_SOURCE_BYTES = 20 * 1024 * 1024
#: Total paragraphs extracted for one turn.
MAX_PARAGRAPHS = 20_000
#: Returned evidence is bounded independently of what was scanned.
MAX_RESULTS = 8
MAX_RESULT_BYTES = 16 * 1024
#: Matched terms must carry real weight on their own.
MIN_MATCH_WEIGHT = 1.0
#: A single matched term is enough only when it is specific and weighty.
SINGLE_TERM_WEIGHT = 2.5
SPECIFIC_DF_RATIO = 0.25

_LATIN = re.compile(r"[a-z0-9]+")
_CJK = re.compile(r"[㐀-䶿一-鿿]+")
#: A technical identifier (SVD, CNN, BERT…) is specific even in a tiny corpus.
_IDENTIFIER = re.compile(r"[a-z0-9]{2,}")
_CJK_STOP_CHARS = set(
    "的了是吗呢吧啊会不有没在和与也他她它我你您这那哪什么怎么多少能可以要就都很还把被对为于着过之其"
)
_STOPWORDS = {
    "the",
    "a",
    "an",
    "is",
    "are",
    "what",
    "how",
    "of",
    "to",
    "in",
}
_READABLE_SUFFIXES = (".txt", ".md", ".markdown", ".pdf")
#: Overview questions sample a few early paragraphs per resource.
OVERVIEW_PARAGRAPHS_PER_RESOURCE = 3


@dataclass(frozen=True)
class SearchHit:
    resource_id: str
    resource_title: str
    paragraph_id: str
    quote: str
    source_name: str
    page: int | None = None


@dataclass(frozen=True)
class SearchCoverage:
    scope: str
    searched_resources: int
    searched_paragraphs: int
    unreadable: tuple[dict[str, str], ...] = ()
    unavailable_selected: tuple[str, ...] = ()
    partial: bool = False
    reasons: tuple[str, ...] = ()

    def as_dict(self) -> dict[str, Any]:
        return {
            "scope": self.scope,
            "searchedResources": self.searched_resources,
            "searchedParagraphs": self.searched_paragraphs,
            "unreadable": list(self.unreadable),
            "unavailableSelected": list(self.unavailable_selected),
            "partial": self.partial,
            "reasons": list(self.reasons),
        }


@dataclass(frozen=True)
class SearchOutcome:
    hits: tuple[SearchHit, ...]
    coverage: SearchCoverage

    @property
    def has_readable(self) -> bool:
        return self.coverage.searched_resources > 0


@dataclass
class _Paragraph:
    resource_id: str
    resource_title: str
    paragraph_id: str
    quote: str
    source_name: str
    page: int | None = None
    terms: set[str] = field(default_factory=set)


def _normalize(text: str) -> str:
    return unicodedata.normalize("NFKC", text).casefold()


def _terms(text: str) -> set[str]:
    normalized = _normalize(text)
    found = set(_LATIN.findall(normalized))
    for run in _CJK.findall(normalized):
        stripped = "".join(char for char in run if char not in _CJK_STOP_CHARS)
        if not stripped:
            continue
        if len(stripped) == 1:
            found.add(stripped)
        else:
            found.update(stripped[index : index + 2] for index in range(len(stripped) - 1))
    return {term for term in found if term not in _STOPWORDS}


_OVERVIEW_TERMS = (
    "总结",
    "概括",
    "概述",
    "概览",
    "主要内容",
    "讲了什么",
    "讲什么",
    "讲的什么",
    "讲的是什么",
    "关于什么",
    "关于啥",
    "是关于",
    "什么内容",
    "啥内容",
    "资料内容",
    "资料是",
    "什么资料",
    "介绍",
    "主题",
    "目录",
    "about",
    "summarize",
    "summary",
    "overview",
)


def _is_overview_question(question: str) -> bool:
    normalized = _normalize(question)
    return any(term in normalized for term in _OVERVIEW_TERMS)


def _overview_hits(paragraphs: list[_Paragraph]) -> tuple[SearchHit, ...]:
    """First few paragraphs per resource when an overview question has no keyword hit."""
    counts: dict[str, int] = {}
    hits: list[SearchHit] = []
    used_bytes = 0
    for paragraph in paragraphs:
        if counts.get(paragraph.resource_id, 0) >= OVERVIEW_PARAGRAPHS_PER_RESOURCE:
            continue
        size = len(paragraph.quote.encode("utf-8"))
        if hits and used_bytes + size > MAX_RESULT_BYTES:
            break
        counts[paragraph.resource_id] = counts.get(paragraph.resource_id, 0) + 1
        hits.append(
            SearchHit(
                resource_id=paragraph.resource_id,
                resource_title=paragraph.resource_title,
                paragraph_id=paragraph.paragraph_id,
                quote=paragraph.quote,
                source_name=paragraph.source_name,
                page=paragraph.page,
            )
        )
        used_bytes += size
        if len(hits) >= MAX_RESULTS:
            break
    return tuple(hits)


class ResourceSearchService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._text = ResourceTextService(session)

    async def search(
        self,
        user_id: str,
        project_id: str,
        question: str,
        *,
        selected_ids: tuple[str, ...] | None = None,
    ) -> SearchOutcome:
        """Retrieve ranked paragraphs from the authorized scope.

        ``selected_ids`` restricts the search to an explicit selection (None
        means the whole project). Account and project are always resolved from
        the caller, never from the question or the model.
        """
        scope = "selected" if selected_ids is not None else "project"
        resources = await ResourceService(self._session).list(user_id, project_id=project_id)
        by_id = {resource.id: resource for resource in resources}
        unavailable_selected: list[str] = []
        if selected_ids is not None:
            requested = list(dict.fromkeys(selected_ids))
            unavailable_selected = [
                resource_id for resource_id in requested if resource_id not in by_id
            ]
            resources = [by_id[resource_id] for resource_id in requested if resource_id in by_id]

        paragraphs: list[_Paragraph] = []
        unreadable: list[dict[str, str]] = []
        reasons: list[str] = []
        searched_resources = 0
        used_bytes = 0
        for resource in resources:
            if len(paragraphs) >= MAX_PARAGRAPHS:
                reasons.append("paragraph_limit")
                break
            # Classify what can be read before spending the byte/file budget on
            # it, so an unreadable PDF cannot block readable notes behind it.
            if resource.file is not None:
                if not resource.file.name.lower().endswith(_READABLE_SUFFIXES):
                    unreadable.append({"resourceId": resource.id, "reason": "unsupported_format"})
                    continue
                size = resource.file.size_bytes
            elif resource.web_snapshot is not None:
                size = resource.web_snapshot.text_bytes
            else:
                unreadable.append({"resourceId": resource.id, "reason": "no_file"})
                continue
            if searched_resources >= MAX_SOURCE_FILES:
                reasons.append("file_limit")
                break
            loaded = await self._load(resource, user_id, project_id)
            if isinstance(loaded, str):
                unreadable.append({"resourceId": resource.id, "reason": loaded})
                continue
            # Classify first: an unreadable PDF must not consume the byte budget
            # and block a readable note behind it.
            if used_bytes + size > MAX_SOURCE_BYTES:
                reasons.append("byte_limit")
                break
            text, truncated = loaded
            searched_resources += 1
            used_bytes += size
            if truncated:
                reasons.append("extractor_limit")
            remaining = MAX_PARAGRAPHS - len(paragraphs)
            for index, (quote, page) in enumerate(text[:remaining]):
                paragraphs.append(
                    _Paragraph(
                        resource_id=resource.id,
                        resource_title=resource.title,
                        paragraph_id=f"p{index}",
                        quote=quote,
                        source_name=resource.source_name or "",
                        page=page,
                        terms=_terms(quote),
                    )
                )
            if len(text) > remaining:
                reasons.append("paragraph_limit")
                break

        coverage = SearchCoverage(
            scope=scope,
            searched_resources=searched_resources,
            searched_paragraphs=len(paragraphs),
            unreadable=tuple(unreadable),
            unavailable_selected=tuple(unavailable_selected),
            partial=bool(reasons),
            reasons=tuple(dict.fromkeys(reasons)),
        )
        if not paragraphs:
            return SearchOutcome(hits=(), coverage=coverage)
        hits = self._rank(question, paragraphs)
        if not hits and _is_overview_question(question):
            hits = _overview_hits(paragraphs)
        return SearchOutcome(hits=hits, coverage=coverage)

    async def _load(
        self, resource: Resource, user_id: str, project_id: str
    ) -> tuple[list[tuple[str, int | None]], bool] | str:
        """Return (paragraph, page) pairs or an unreadable reason; never foreign text."""
        if resource.file is not None:
            name = resource.file.name.lower()
            if not name.endswith(_READABLE_SUFFIXES):
                return "unsupported_format"
        elif resource.web_snapshot is None:
            return "no_file"
        try:
            text = await self._text.load(user_id, resource.id, project_id)
        except ApiError as error:
            return getattr(error, "reason", "unavailable") or "unavailable"
        pages = text.paragraph_pages or tuple(None for _ in text.paragraphs)
        return list(zip(text.paragraphs, pages, strict=False)), text.truncated

    @staticmethod
    def _rank(question: str, paragraphs: list[_Paragraph]) -> tuple[SearchHit, ...]:
        question_terms = _terms(question)
        if not question_terms:
            return ()
        document_frequency: dict[str, int] = {}
        for paragraph in paragraphs:
            for term in paragraph.terms:
                document_frequency[term] = document_frequency.get(term, 0) + 1
        total = len(paragraphs)
        idf = {
            term: math.log((total + 1) / (document_frequency.get(term, 0) + 0.5))
            for term in question_terms
        }
        if not any(idf.values()):
            return ()
        scored: list[tuple[float, _Paragraph]] = []
        for paragraph in paragraphs:
            present = paragraph.terms & question_terms
            if not present:
                continue
            weight = sum(idf[term] for term in present)
            has_identifier = any(_IDENTIFIER.fullmatch(term) for term in present)
            # Two matching terms are meaningful even in a one-paragraph corpus
            # where IDF is near zero. A single term needs to be a technical
            # identifier, or specific and weighty on its own; that keeps an
            # unrelated question from riding on one common word.
            if len(present) == 1 and not has_identifier:
                term = next(iter(present))
                if weight < SINGLE_TERM_WEIGHT:
                    continue
                if document_frequency[term] / total > SPECIFIC_DF_RATIO:
                    continue
            scored.append((weight, paragraph))
        scored.sort(key=lambda item: (-item[0], item[1].resource_id, item[1].paragraph_id))

        hits: list[SearchHit] = []
        used_bytes = 0
        for _, paragraph in scored[:MAX_RESULTS]:
            size = len(paragraph.quote.encode("utf-8"))
            if hits and used_bytes + size > MAX_RESULT_BYTES:
                break
            hits.append(
                SearchHit(
                    resource_id=paragraph.resource_id,
                    resource_title=paragraph.resource_title,
                    paragraph_id=paragraph.paragraph_id,
                    quote=paragraph.quote,
                    source_name=paragraph.source_name,
                    page=paragraph.page,
                )
            )
            used_bytes += size
        return tuple(hits)
