"""DSL v2 双入口、Schema 副本与 Golden Vectors 的 Python 测试。

v1 入口保持冻结；v2 验收通过双版本入口进行。测试只使用公开入口，不触碰内部实现。
"""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

import pytest

from app.domain.exploration.validator import (
    MAX_DOCUMENT_BYTES,
    validate_document,
    validate_dual_document,
    validate_dual_text,
    validate_text,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
V2_ROOT = REPO_ROOT / "fixtures" / "exploration" / "v2"
V1_ROOT = REPO_ROOT / "fixtures" / "exploration"
V2_GOLDEN = json.loads((V2_ROOT / "golden-vectors.json").read_text(encoding="utf-8"))
V1_GOLDEN = json.loads((V1_ROOT / "golden-vectors.json").read_text(encoding="utf-8"))


def _split(pointer: str) -> list[str]:
    return [part for part in pointer.split("/") if part]


def _apply(document: dict[str, Any], case: dict[str, Any]) -> dict[str, Any]:
    result = copy.deepcopy(document)
    for operation in case.get("set", []):
        parts = _split(operation["path"])
        parent: Any = result
        for token in parts[:-1]:
            parent = parent[int(token)] if isinstance(parent, list) else parent[token]
        if isinstance(parent, list):
            index = int(parts[-1])
            if index == len(parent):
                parent.append(copy.deepcopy(operation["value"]))
            else:
                parent[index] = copy.deepcopy(operation["value"])
        else:
            parent[parts[-1]] = copy.deepcopy(operation["value"])
    for pointer in case.get("remove", []):
        parts = _split(pointer)
        remove_parent: Any = result
        for token in parts[:-1]:
            remove_parent = (
                remove_parent[int(token)]
                if isinstance(remove_parent, list)
                else remove_parent[token]
            )
        if isinstance(remove_parent, list):
            del remove_parent[int(parts[-1])]
        else:
            del remove_parent[parts[-1]]
    return result


def _codes(result: Any) -> list[tuple[str, str]]:
    return [(item.code, item.path) for item in result.diagnostics]


def test_v2_fixture_header() -> None:
    assert V2_GOLDEN["fixtureVersion"] == 1
    assert V2_GOLDEN["schemaVersion"] == 2
    assert V2_GOLDEN["engineVersion"] == 2


def test_v2_schema_copies_match_review_copy() -> None:
    review = json.loads(
        (REPO_ROOT / "docs" / "architecture" / "schemas" / "exploration-v2.schema.json").read_text(
            encoding="utf-8"
        )
    )
    fixture = json.loads((V2_ROOT / "schema" / "v2.json").read_text(encoding="utf-8"))
    backend = json.loads(
        (REPO_ROOT / "backend" / "app" / "domain" / "exploration" / "schema" / "v2.json").read_text(
            encoding="utf-8"
        )
    )
    assert fixture == review
    assert backend == review


@pytest.mark.parametrize("case", V2_GOLDEN["documents"], ids=lambda case: case["name"])
def test_v2_reference_documents_are_valid(case: dict[str, Any]) -> None:
    text = (V2_ROOT / case["path"]).read_text(encoding="utf-8")
    result = validate_dual_text(text)
    assert result.valid, _codes(result)
    assert result.document is not None


@pytest.mark.parametrize("case", V2_GOLDEN["normalization"], ids=lambda case: case["name"])
def test_v2_normalization(case: dict[str, Any]) -> None:
    result = validate_dual_document(copy.deepcopy(case["input"]))
    assert result.valid, _codes(result)
    assert result.document == case["expect"]


@pytest.mark.parametrize("case", V2_GOLDEN["invalidDocuments"], ids=lambda case: case["name"])
def test_v2_invalid_diagnostics(case: dict[str, Any]) -> None:
    document = _apply(V2_GOLDEN["invalidBase"], case)
    result = validate_dual_document(document)
    expected = [(error["code"], error["path"]) for error in case["errors"]]
    assert _codes(result) == expected


@pytest.mark.parametrize("case", V2_GOLDEN["versionCompatibility"], ids=lambda case: case["name"])
def test_dual_version_preflight(case: dict[str, Any]) -> None:
    if "path" in case:
        result = validate_dual_text((V2_ROOT / case["path"]).read_text(encoding="utf-8"))
    else:
        result = validate_dual_document(copy.deepcopy(case["document"]))
    expected = [(error["code"], error["path"]) for error in case["errors"]]
    assert _codes(result) == expected


@pytest.mark.parametrize("case", V1_GOLDEN["documents"], ids=lambda case: case["name"])
def test_v1_documents_match_through_dual_entry(case: dict[str, Any]) -> None:
    text = (V1_ROOT / case["path"]).read_text(encoding="utf-8")
    v1 = validate_text(text)
    dual = validate_dual_text(text)
    assert dual.diagnostics == v1.diagnostics
    assert dual.document == v1.document


@pytest.mark.parametrize("case", V1_GOLDEN["normalization"], ids=lambda case: case["name"])
def test_v1_normalization_matches_through_dual_entry(case: dict[str, Any]) -> None:
    v1 = validate_document(copy.deepcopy(case["input"]))
    dual = validate_dual_document(copy.deepcopy(case["input"]))
    assert dual.diagnostics == v1.diagnostics
    assert dual.document == v1.document


V1_COMPATIBLE_INVALID = [
    case
    for case in V1_GOLDEN["invalidDocuments"]
    if case["name"] not in V2_GOLDEN["v1Compatibility"]["excludeInvalidNames"]
]


@pytest.mark.parametrize("case", V1_COMPATIBLE_INVALID, ids=lambda case: case["name"])
def test_v1_invalid_diagnostics_match_through_dual_entry(case: dict[str, Any]) -> None:
    document = _apply(V1_GOLDEN["invalidBase"], case)
    v1 = validate_document(document)
    dual = validate_dual_document(copy.deepcopy(document))
    assert _codes(dual) == _codes(v1)


@pytest.mark.parametrize("case", V1_GOLDEN["rawJson"], ids=lambda case: case["name"])
def test_v1_raw_json_matches_through_dual_entry(case: dict[str, Any]) -> None:
    v1 = validate_text(case["text"])
    dual = validate_dual_text(case["text"])
    assert _codes(dual) == _codes(v1)


def test_early_limits_precede_dual_version_preflight() -> None:
    oversized = validate_dual_text("x" * (MAX_DOCUMENT_BYTES + 1))
    assert _codes(oversized) == [("limit_exceeded", "")]
    nested = '{"schemaVersion":2,"engineVersion":1,"x":' + "[" * 65 + "]" * 65 + "}"
    assert _codes(validate_dual_text(nested)) == [("limit_exceeded", "")]


def test_v1_entry_diagnostics_are_unchanged() -> None:
    assert _codes(validate_document({"schemaVersion": 2, "engineVersion": 1})) == [
        ("unsupported_schema_version", "/schemaVersion")
    ]
    assert _codes(validate_document({"schemaVersion": 3, "engineVersion": 3})) == [
        ("unsupported_engine_version", "/engineVersion"),
        ("unsupported_schema_version", "/schemaVersion"),
    ]
