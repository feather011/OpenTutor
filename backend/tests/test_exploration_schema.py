"""探索文档 v1 的契约测试：共享 golden vectors + 边界/安全用例。

测试只通过公开入口 `validate_text` / `validate_document` 观察行为，不触碰内部实现。
期望值来自
`docs/architecture/interactive-exploration-lab-phase1-contract.md` 与共享 fixtures，
不是从实现反推。
"""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

import pytest

from app.domain.exploration import (
    MAX_DOCUMENT_BYTES,
    SUPPORTED_ENGINE_VERSION,
    SUPPORTED_SCHEMA_VERSION,
    load_schema,
    validate_document,
    validate_text,
)

FIXTURE_ROOT = Path(__file__).resolve().parents[2] / "fixtures" / "exploration"
GOLDEN = json.loads((FIXTURE_ROOT / "golden-vectors.json").read_text(encoding="utf-8"))


def _split(pointer: str) -> list[str]:
    return [part for part in pointer.split("/") if part]


def _walk(document: Any, pointer: str) -> Any:
    current = document
    for token in _split(pointer):
        current = current[int(token)] if isinstance(current, list) else current[token]
    return current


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


def test_fixture_versions_match_runtime() -> None:
    assert GOLDEN["schemaVersion"] == SUPPORTED_SCHEMA_VERSION
    assert GOLDEN["engineVersion"] == SUPPORTED_ENGINE_VERSION


def test_backend_schema_matches_review_fixture() -> None:
    fixture_schema = json.loads((FIXTURE_ROOT / "schema" / "v1.json").read_text(encoding="utf-8"))
    assert load_schema() == fixture_schema


@pytest.mark.parametrize("case", GOLDEN["documents"], ids=lambda case: case["name"])
def test_reference_documents_are_valid(case: dict[str, Any]) -> None:
    text = (FIXTURE_ROOT / case["path"]).read_text(encoding="utf-8")
    result = validate_text(text)
    assert result.valid, _codes(result)
    assert result.document is not None


@pytest.mark.parametrize("case", GOLDEN["normalization"], ids=lambda case: case["name"])
def test_default_normalization_matches_contract(case: dict[str, Any]) -> None:
    result = validate_document(copy.deepcopy(case["input"]))
    assert result.valid, _codes(result)
    assert result.document == case["expect"]


@pytest.mark.parametrize("case", GOLDEN["invalidDocuments"], ids=lambda case: case["name"])
def test_invalid_document_diagnostics(case: dict[str, Any]) -> None:
    document = _apply(GOLDEN["invalidBase"], case)
    result = validate_document(document)
    expected = [(error["code"], error["path"]) for error in case["errors"]]
    assert _codes(result) == expected


@pytest.mark.parametrize("case", GOLDEN["rawJson"], ids=lambda case: case["name"])
def test_raw_json_boundary(case: dict[str, Any]) -> None:
    result = validate_text(case["text"])
    expected = [(error["code"], error["path"]) for error in case["errors"]]
    assert _codes(result) == expected
    if case["errors"] and "details" in case["errors"][0]:
        assert result.diagnostics[0].details == case["errors"][0]["details"]


def test_duplicate_nested_key_is_rejected() -> None:
    result = validate_text('{"metadata":{"title":"a","title":"b"}}')
    assert _codes(result) == [("duplicate_key", "")]
    assert result.diagnostics[0].details["key"] == "title"


def test_diagnostics_are_sorted_by_path_then_code() -> None:
    case = GOLDEN["diagnostics"][0]
    document = _apply(GOLDEN["invalidBase"], case)
    result = validate_document(document)
    assert [item.path for item in result.diagnostics] == case["order"]


def test_non_object_document_is_rejected() -> None:
    assert _codes(validate_text("[]")) == [("invalid_document", "")]
    assert _codes(validate_document([])) == [("invalid_document", "")]


def test_non_finite_number_is_rejected() -> None:
    document = copy.deepcopy(GOLDEN["normalization"][0]["input"])
    document["derivedVariables"] = [
        {
            "id": "d",
            "label": "D",
            "expression": {"type": "literal", "value": float("nan")},
        }
    ]
    result = validate_document(document)
    assert ("invalid_value", "/derivedVariables/0/expression/value") in _codes(result)


def test_integral_float_version_is_accepted() -> None:
    document = copy.deepcopy(GOLDEN["normalization"][0]["input"])
    document["schemaVersion"] = 1.0
    document["engineVersion"] = 1.0
    assert validate_document(document).valid


def test_unsupported_engine_version() -> None:
    document = copy.deepcopy(GOLDEN["normalization"][0]["input"])
    document["engineVersion"] = 2
    assert _codes(validate_document(document)) == [("unsupported_engine_version", "/engineVersion")]


def test_unicode_length_counts_code_points() -> None:
    document = copy.deepcopy(GOLDEN["normalization"][0]["input"])
    document["metadata"]["title"] = "😀" * 200
    assert validate_document(document).valid
    document["metadata"]["title"] = "😀" * 201
    assert _codes(validate_document(document)) == [("invalid_value", "/metadata/title")]


def test_raw_text_size_limit() -> None:
    result = validate_text(" " * (MAX_DOCUMENT_BYTES + 1))
    assert _codes(result) == [("limit_exceeded", "")]


def test_nesting_depth_limit() -> None:
    text = "[" * 65 + "]" * 65
    result = validate_text(text)
    assert _codes(result) == [("limit_exceeded", "")]


def test_property_access_node_is_rejected() -> None:
    document = copy.deepcopy(GOLDEN["invalidBase"])
    document["derivedVariables"][0]["expression"] = {
        "type": "member",
        "object": {"type": "literal", "value": 1},
        "property": "x",
    }
    assert _codes(validate_document(document)) == [
        ("invalid_value", "/derivedVariables/0/expression/type")
    ]


def test_dt_is_only_available_in_state_update() -> None:
    document = copy.deepcopy(GOLDEN["invalidBase"])
    document["derivedVariables"][0]["expression"] = {"type": "variable", "id": "dt"}
    assert _codes(validate_document(document)) == [
        ("unknown_variable", "/derivedVariables/0/expression/id")
    ]


def test_formula_must_bind_derived_variable() -> None:
    document = copy.deepcopy(GOLDEN["invalidBase"])
    document["scenes"][0]["components"].append({"id": "f", "type": "formula", "variableId": "p"})
    assert _codes(validate_document(document)) == [
        ("wrong_variable_kind", "/scenes/0/components/3/variableId")
    ]


def test_numeric_component_rejects_boolean_variable() -> None:
    document = copy.deepcopy(GOLDEN["invalidBase"])
    document["parameters"].append(
        {"id": "flag", "label": "F", "type": "boolean", "defaultValue": True}
    )
    document["scenes"][0]["components"][0]["variableId"] = "flag"
    assert _codes(validate_document(document)) == [
        ("wrong_variable_kind", "/scenes/0/components/0/variableId")
    ]


def test_two_variable_cycle_reports_both_expressions() -> None:
    document = copy.deepcopy(GOLDEN["invalidBase"])
    document["derivedVariables"] = [
        {"id": "d", "label": "D", "expression": {"type": "variable", "id": "e"}},
        {"id": "e", "label": "E", "expression": {"type": "variable", "id": "d"}},
    ]
    assert _codes(validate_document(document)) == [
        ("dependency_cycle", "/derivedVariables/0/expression"),
        ("dependency_cycle", "/derivedVariables/1/expression"),
    ]


def test_total_chart_point_budget() -> None:
    document = copy.deepcopy(GOLDEN["invalidBase"])
    document["scenes"][0]["components"] = [
        {
            "id": f"chart_{index}",
            "type": "line_chart",
            "x": {"kind": "parameter", "parameterId": "p", "samples": 101},
            "series": [
                {"label": "A", "expression": {"type": "variable", "id": "d"}},
                {"label": "B", "expression": {"type": "variable", "id": "d"}},
            ],
        }
        for index in range(20)
    ]
    assert _codes(validate_document(document)) == [("chart_budget_exceeded", "")]


def test_validation_does_not_mutate_input() -> None:
    document = copy.deepcopy(GOLDEN["normalization"][0]["input"])
    snapshot = copy.deepcopy(document)
    validate_document(document)
    assert document == snapshot
