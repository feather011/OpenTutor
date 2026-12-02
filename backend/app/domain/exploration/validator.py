"""探索文档 v1/v2 的结构与语义校验（Python 权威实现之一）。

与 TypeScript Runtime 共享同一份 JSON Schema、同一套默认值规则、同一组稳定诊断码与
JSON Pointer 路径。分层顺序固定：

    解析 → 版本预检 → JSON Schema → 语义

跨语言契约见 `docs/architecture/interactive-exploration-lab-phase1-contract.md`。
"""

from __future__ import annotations

import json
import math
from collections.abc import Iterable, Mapping, Sequence
from contextvars import ContextVar
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator, validators
from jsonschema.exceptions import ValidationError

from app.domain.exploration.diagnostics import Diagnostic, json_pointer, sort_diagnostics
from app.domain.exploration.normalize import normalize_document, normalize_v2_document
from app.domain.exploration.raw_json import RawJsonError, parse_raw_json

__all__ = [
    "MAX_DOCUMENT_BYTES",
    "SUPPORTED_ENGINE_VERSION",
    "SUPPORTED_ENGINE_VERSIONS",
    "SUPPORTED_SCHEMA_VERSION",
    "SUPPORTED_SCHEMA_VERSIONS",
    "ValidationResult",
    "load_schema",
    "validate_document",
    "validate_dual_document",
    "validate_dual_text",
    "validate_text",
]

SUPPORTED_SCHEMA_VERSION = 1
SUPPORTED_ENGINE_VERSION = 1
SUPPORTED_SCHEMA_VERSIONS = frozenset({1, 2})
SUPPORTED_ENGINE_VERSIONS = frozenset({1, 2})
MAX_DOCUMENT_BYTES = 1024 * 1024
MAX_VARIABLES = 50
MAX_COMPONENTS = 80
MAX_EXPRESSION_NODES = 200
MAX_EXPRESSION_DEPTH = 20
MAX_CHART_POINTS_PER_CHART = 400
MAX_TOTAL_CHART_POINTS = 4000

_SCHEMA_PATH = Path(__file__).parent / "schema" / "v1.json"
_V2_SCHEMA_PATH = Path(__file__).parent / "schema" / "v2.json"
_SCHEMA_VERSION_CTX: ContextVar[int] = ContextVar("exploration_schema_version", default=1)

_FUNCTIONS: dict[str, tuple[int, int]] = {
    "abs": (1, 1),
    "sqrt": (1, 1),
    "exp": (1, 1),
    "ln": (1, 1),
    "log10": (1, 1),
    "sin": (1, 1),
    "cos": (1, 1),
    "tan": (1, 1),
    "min": (2, 8),
    "max": (2, 8),
    "clamp": (3, 3),
}

_COMPONENT_TYPES = {
    "text",
    "numeric_value",
    "slider",
    "toggle",
    "select",
    "formula",
    "table",
    "line_chart",
    "scatter_plot",
    "bar_chart",
}


@dataclass(frozen=True, slots=True)
class ValidationResult:
    """校验结果：归一化文档（结构通过时）与排序后的诊断。"""

    document: dict[str, Any] | None
    diagnostics: tuple[Diagnostic, ...]

    @property
    def valid(self) -> bool:
        return not self.diagnostics


@lru_cache(maxsize=2)
def load_schema(version: int = 1) -> dict[str, Any]:
    path = _V2_SCHEMA_PATH if version == 2 else _SCHEMA_PATH
    schema: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    return schema


# ---------------------------------------------------------------------------
# 通用路径工具
# ---------------------------------------------------------------------------


def _pointer(parts: Iterable[object]) -> str:
    return json_pointer(list(parts))


def _is_component_path(path: Sequence[object]) -> bool:
    return (
        len(path) == 4
        and path[0] == "scenes"
        and isinstance(path[1], int)
        and path[2] == "components"
        and isinstance(path[3], int)
    )


def _get_at(document: object, path: Sequence[object]) -> object:
    current = document
    for token in path:
        if isinstance(current, dict) and isinstance(token, str):
            current = current.get(token)
        elif isinstance(current, list) and isinstance(token, int) and 0 <= token < len(current):
            current = current[token]
        else:
            return None
    return current


# ---------------------------------------------------------------------------
# 版本预检与尺寸
# ---------------------------------------------------------------------------


def _is_integral_number(value: object) -> bool:
    if isinstance(value, bool):
        return False
    if isinstance(value, int):
        return True
    return isinstance(value, float) and value.is_integer()


def _version_preflight(document: Mapping[str, Any]) -> list[Diagnostic]:
    diagnostics: list[Diagnostic] = []
    for key, supported, code in (
        ("schemaVersion", SUPPORTED_SCHEMA_VERSION, "unsupported_schema_version"),
        ("engineVersion", SUPPORTED_ENGINE_VERSION, "unsupported_engine_version"),
    ):
        if key not in document:
            continue
        value = document[key]
        if not _is_integral_number(value):
            diagnostics.append(
                Diagnostic(
                    code="invalid_type",
                    path=f"/{key}",
                    message=f"{key} 必须是整数",
                )
            )
            continue
        if value != supported:
            diagnostics.append(
                Diagnostic(
                    code=code,
                    path=f"/{key}",
                    message=f"不支持的 {key}：{value}",
                    details={"supported": supported},
                )
            )
    return diagnostics


def _utf8_size(value: object) -> int:
    return len(json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))


def _non_finite_paths(document: object) -> list[list[object]]:
    found: list[list[object]] = []
    stack: list[tuple[object, list[object]]] = [(document, [])]
    while stack:
        current, path = stack.pop()
        if isinstance(current, float) and not math.isfinite(current):
            found.append(path)
        elif isinstance(current, dict):
            stack.extend((value, [*path, key]) for key, value in current.items())
        elif isinstance(current, list):
            stack.extend((value, [*path, index]) for index, value in enumerate(current))
    return found


# ---------------------------------------------------------------------------
# 标签联合预选：让 oneOf 的诊断为确定性结果，而不是库的分支噪声
# ---------------------------------------------------------------------------


def _resolve(schema: dict[str, Any]) -> dict[str, Any]:
    seen: set[str] = set()
    current = schema
    while isinstance(current, dict) and "$ref" in current:
        ref = current["$ref"]
        if not isinstance(ref, str) or not ref.startswith("#/$defs/") or ref in seen:
            break
        seen.add(ref)
        name = ref.split("/")[-1]
        definitions = load_schema(_SCHEMA_VERSION_CTX.get()).get("$defs", {})
        if name not in definitions:
            break
        current = definitions[name]
    return current


def _branch_const(branch: dict[str, Any], key: str) -> object:
    properties = _resolve(branch).get("properties")
    if not isinstance(properties, dict):
        return None
    entry = properties.get(key)
    if not isinstance(entry, dict):
        return None
    return entry.get("const")


def _discriminator_key(branches: list[dict[str, Any]], instance: Mapping[str, Any]) -> str | None:
    for key in instance:
        if all(
            isinstance(branch, dict) and _branch_const(branch, key) is not None
            for branch in branches
        ):
            return key
    return None


_BASE_ONE_OF = Draft202012Validator.VALIDATORS["oneOf"]


def _one_of(validator: Any, one_of: Any, instance: Any, schema: Any) -> Any:
    """按判别字段选择 oneOf 分支，避免库对无关分支逐条报错。

    只处理本 Schema 的标签联合（每个分支都有同一个 `const` 判别字段）；
    其他 oneOf（例如 number/boolean 的原始值联合）交回标准实现。
    """
    if isinstance(instance, Mapping) and isinstance(one_of, list):
        branches = [branch for branch in one_of if isinstance(branch, dict)]
        if branches:
            key = _discriminator_key(branches, instance)
            if key is not None:
                if key not in instance:
                    yield ValidationError(
                        f"缺少判别字段 {key}",
                        validator="one_of_discriminator",
                        validator_value={"kind": "missing", "key": key},
                    )
                    return
                value = instance[key]
                if not isinstance(value, str):
                    yield ValidationError(
                        f"{key} 必须是字符串",
                        validator="one_of_discriminator",
                        validator_value={"kind": "type", "key": key},
                    )
                    return
                selected = next(
                    (branch for branch in branches if _branch_const(branch, key) == value), None
                )
                if selected is None:
                    yield ValidationError(
                        f"不支持的 {key}：{value}",
                        validator="one_of_discriminator",
                        validator_value={"kind": "value", "key": key},
                    )
                    return
                yield from validator.descend(instance, selected)
                return
    yield from _BASE_ONE_OF(validator, one_of, instance, schema)


_StructuralValidator = validators.extend(  # type: ignore[no-untyped-call]
    Draft202012Validator, {"oneOf": _one_of}
)


def _collect_properties(schema: dict[str, Any], instance: object = None) -> dict[str, Any]:
    """合并 allOf 与（可按判别字段选中的）oneOf 的 properties。"""
    resolved = _resolve(schema)
    properties: dict[str, Any] = {}
    all_of = resolved.get("allOf")
    if isinstance(all_of, list):
        for branch in all_of:
            if isinstance(branch, dict):
                properties.update(_collect_properties(branch, instance))
    one_of = resolved.get("oneOf")
    if isinstance(one_of, list) and isinstance(instance, Mapping):
        branches = [branch for branch in one_of if isinstance(branch, dict)]
        key = _discriminator_key(branches, instance) if branches else None
        if key is not None and key in instance:
            selected = next(
                (branch for branch in branches if _branch_const(branch, key) == instance[key]),
                None,
            )
            if selected is not None:
                properties.update(_collect_properties(selected, instance))
    own = resolved.get("properties")
    if isinstance(own, dict):
        properties.update(own)
    return properties


def _properties_at(
    schema: dict[str, Any], path: Sequence[object], document: Mapping[str, Any]
) -> dict[str, Any]:
    node: dict[str, Any] | bool = schema
    current: object = document
    for token in path:
        if not isinstance(node, dict):
            return {}
        if isinstance(token, str):
            properties = _collect_properties(node, current)
            if token not in properties or not isinstance(properties[token], dict):
                return {}
            node = properties[token]
            current = current.get(token) if isinstance(current, Mapping) else None
        elif isinstance(token, int):
            items = _resolve(node).get("items")
            if not isinstance(items, dict):
                return {}
            node = items
            current = (
                current[token] if isinstance(current, list) and 0 <= token < len(current) else None
            )
        else:
            return {}
    return _collect_properties(node, current) if isinstance(node, dict) else {}


# ---------------------------------------------------------------------------
# JSON Schema 错误映射
# ---------------------------------------------------------------------------


def _map_structural_errors(
    errors: Iterable[ValidationError],
    document: Mapping[str, Any],
    schema: dict[str, Any],
) -> list[Diagnostic]:
    diagnostics: list[Diagnostic] = []
    error_list = list(errors)
    discriminator_paths = {
        _pointer(list(error.path))
        for error in error_list
        if error.validator == "one_of_discriminator"
    }
    for error in error_list:
        path = list(error.path)
        pointer = _pointer(path)
        validator = error.validator
        instance = _get_at(document, path)

        if validator == "one_of_discriminator":
            info = error.validator_value if isinstance(error.validator_value, dict) else {}
            key = str(info.get("key", "type"))
            kind = info.get("kind")
            if kind == "missing":
                code = "missing_field"
            elif kind == "type":
                code = "invalid_type"
            else:
                code = (
                    "unknown_component"
                    if _is_component_path(path) and key == "type"
                    else "invalid_value"
                )
            diagnostics.append(
                Diagnostic(code=code, path=_pointer([*path, key]), message=error.message)
            )
            continue

        if validator == "required":
            required = error.validator_value
            if isinstance(required, list) and isinstance(instance, Mapping):
                for key in sorted(k for k in required if isinstance(k, str) and k not in instance):
                    diagnostics.append(
                        Diagnostic(
                            code="missing_field",
                            path=_pointer([*path, key]),
                            message=f"缺少必需字段 {key}",
                        )
                    )
                continue

        if validator in ("additionalProperties", "unevaluatedProperties"):
            if pointer in discriminator_paths:
                continue
            if isinstance(instance, Mapping):
                allowed = _properties_at(schema, path, document)
                extras = sorted(str(key) for key in instance if key not in allowed)
                for key in extras:
                    diagnostics.append(
                        Diagnostic(
                            code="unexpected_field",
                            path=_pointer([*path, key]),
                            message=f"不允许的字段 {key}",
                        )
                    )
                continue

        if validator == "type":
            code = "invalid_type"
        elif validator in ("const", "enum"):
            if path and path[-1] == "name" and isinstance(instance, str):
                code = "unknown_function"
            else:
                code = "invalid_value"
        elif validator == "pattern":
            code = "invalid_id" if path and path[-1] == "id" else "invalid_value"
        elif validator in ("minItems", "maxItems"):
            code = "invalid_arity" if path and path[-1] == "args" else "limit_exceeded"
        elif validator == "uniqueItems":
            if path and path[-1] == "options":
                # 由语义校验统一报 duplicate_option_value，避免库与语义重复。
                continue
            code = "invalid_value"
        elif validator in (
            "minimum",
            "maximum",
            "exclusiveMinimum",
            "exclusiveMaximum",
            "minLength",
            "maxLength",
            "oneOf",
            "anyOf",
            "allOf",
            "not",
            "if",
            "then",
            "else",
        ):
            code = "invalid_value"
        else:
            code = "invalid_value"
        diagnostics.append(
            Diagnostic(code=code, path=pointer, message=str(error.message or validator))
        )
    return diagnostics


# ---------------------------------------------------------------------------
# 语义校验
# ---------------------------------------------------------------------------


class _SemanticValidator:
    def __init__(self, document: dict[str, Any], version: int = 1) -> None:
        self.document = document
        self.version = version
        self.diagnostics: list[Diagnostic] = []
        self.parameter_types: dict[str, str] = {}
        self.derived_types: dict[str, str] = {}
        self.state_types: dict[str, str] = {}
        self.derived_by_id: dict[str, dict[str, Any]] = {}
        self.parameter_by_id: dict[str, dict[str, Any]] = {}
        self._cycle_members: set[str] = set()

    # -- helpers ---------------------------------------------------------

    def _add(self, code: str, path: list[object], message: str, **details: Any) -> None:
        self.diagnostics.append(
            Diagnostic(
                code=code,
                path=_pointer(path),
                message=message,
                details=details,
            )
        )

    def _record_duplicates(
        self, ids: Iterable[tuple[list[object], str | None]], code: str = "duplicate_id"
    ) -> None:
        seen: set[str] = set()
        for path, identifier in ids:
            if not isinstance(identifier, str):
                continue
            if identifier in seen:
                self._add(code, [*path, "id"], f"重复的 id：{identifier}", id=identifier)
            else:
                seen.add(identifier)

    def _create_type_map(self) -> None:
        parameters = self.document.get("parameters")
        if isinstance(parameters, list):
            for parameter in parameters:
                if not isinstance(parameter, dict):
                    continue
                identifier = parameter.get("id")
                if isinstance(identifier, str):
                    self.parameter_by_id.setdefault(identifier, parameter)
                    parameter_type = parameter.get("type")
                    self.parameter_types.setdefault(
                        identifier, parameter_type if isinstance(parameter_type, str) else "unknown"
                    )
        states = self.document.get("stateVariables")
        if isinstance(states, list):
            for state in states:
                if not isinstance(state, dict):
                    continue
                identifier = state.get("id")
                if isinstance(identifier, str):
                    initial = state.get("initial")
                    if isinstance(initial, bool):
                        self.state_types.setdefault(identifier, "boolean")
                    elif isinstance(initial, (int, float)) and not isinstance(initial, bool):
                        self.state_types.setdefault(identifier, "number")
                    else:
                        self.state_types.setdefault(identifier, "unknown")
        derived = self.document.get("derivedVariables")
        if isinstance(derived, list):
            for variable in derived:
                if isinstance(variable, dict):
                    identifier = variable.get("id")
                    if isinstance(identifier, str):
                        self.derived_by_id.setdefault(identifier, variable)

    def _variable_type(self, identifier: str, allow_dt: bool) -> str | None:
        if identifier == "dt":
            return "number" if allow_dt else None
        if identifier in self.parameter_types:
            return self.parameter_types[identifier]
        if identifier in self.state_types:
            return self.state_types[identifier]
        if identifier in self.derived_by_id:
            if identifier not in self.derived_types:
                self.derived_types[identifier] = self._infer(
                    self.derived_by_id[identifier].get("expression"),
                    ["derivedVariables", identifier, "expression"],
                    allow_dt=False,
                    visiting={identifier},
                )
            return self.derived_types[identifier]
        return None

    # -- expressions -----------------------------------------------------

    def _check_expression_shape(self, expression: object, path: list[object]) -> None:
        count = 0
        stack: list[tuple[object, int]] = [(expression, 1)]
        deepest = 0
        while stack:
            node, depth = stack.pop()
            if not isinstance(node, dict):
                continue
            count += 1
            deepest = max(deepest, depth)
            for key in ("operand", "left", "right", "condition", "then", "else"):
                child = node.get(key)
                if isinstance(child, dict):
                    stack.append((child, depth + 1))
            args = node.get("args")
            if isinstance(args, list):
                stack.extend((child, depth + 1) for child in args if isinstance(child, dict))
        if deepest > MAX_EXPRESSION_DEPTH:
            self._add(
                "expression_too_deep",
                path,
                f"表达式深度 {deepest} 超过 {MAX_EXPRESSION_DEPTH}",
            )
        if count > MAX_EXPRESSION_NODES:
            self._add(
                "expression_too_large",
                path,
                f"表达式节点数 {count} 超过 {MAX_EXPRESSION_NODES}",
            )

    def _infer(
        self,
        expression: object,
        path: list[object],
        *,
        allow_dt: bool,
        visiting: set[str] | None = None,
    ) -> str:
        if not isinstance(expression, dict):
            return "unknown"
        node_type = expression.get("type")
        if node_type == "literal":
            value = expression.get("value")
            if isinstance(value, bool):
                return "boolean"
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                return "number"
            if isinstance(value, str):
                return "string"
            return "unknown"
        if node_type == "variable":
            identifier = expression.get("id")
            if not isinstance(identifier, str):
                return "unknown"
            if identifier == "dt":
                if allow_dt:
                    return "number"
                self._add(
                    "unknown_variable",
                    [*path, "id"],
                    "dt 只能在 stateVariables.update 中使用",
                )
                return "unknown"
            if identifier in self.derived_by_id:
                if identifier in self.derived_types:
                    return self.derived_types[identifier]
                if visiting is not None and identifier in visiting:
                    return "unknown"
                derived_expression = self.derived_by_id[identifier].get("expression")
                nested = set(visiting or ())
                nested.add(identifier)
                inferred = self._infer(
                    derived_expression,
                    [*path, "id"],
                    allow_dt=False,
                    visiting=nested,
                )
                self.derived_types[identifier] = inferred
                return inferred
            if identifier in self.parameter_types:
                return self.parameter_types[identifier]
            if identifier in self.state_types:
                return self.state_types[identifier]
            self._add("unknown_variable", [*path, "id"], f"未声明的变量：{identifier}")
            return "unknown"
        if node_type == "unary":
            operand_type = self._infer(
                expression.get("operand"), [*path, "operand"], allow_dt=allow_dt, visiting=visiting
            )
            expected = "number" if expression.get("op") == "neg" else "boolean"
            if operand_type not in (expected, "unknown"):
                self._add("type_mismatch", path, f"一元运算需要 {expected}")
                return "unknown"
            return expected
        if node_type == "binary":
            op = expression.get("op")
            left_type = self._infer(
                expression.get("left"), [*path, "left"], allow_dt=allow_dt, visiting=visiting
            )
            right_type = self._infer(
                expression.get("right"), [*path, "right"], allow_dt=allow_dt, visiting=visiting
            )
            if op in ("and", "or"):
                expected = "boolean"
                result = "boolean"
            elif op in ("eq", "neq"):
                if left_type != right_type and "unknown" not in (left_type, right_type):
                    self._add("type_mismatch", path, "相等比较要求两侧类型相同")
                    return "unknown"
                return "boolean"
            elif op in ("lt", "lte", "gt", "gte"):
                expected = "number"
                result = "boolean"
            else:
                expected = "number"
                result = "number"
            if left_type not in (expected, "unknown") or right_type not in (expected, "unknown"):
                self._add("type_mismatch", path, f"运算符 {op} 需要 {expected} 操作数")
                return "unknown"
            return result
        if node_type == "call":
            name = expression.get("name")
            args = expression.get("args")
            if not isinstance(name, str) or name not in _FUNCTIONS:
                self._add("unknown_function", [*path, "name"], f"不支持的函数：{name}")
                return "unknown"
            if isinstance(args, list):
                low, high = _FUNCTIONS[name]
                if not low <= len(args) <= high:
                    self._add(
                        "invalid_arity",
                        path,
                        f"{name} 需要 {low}..{high} 个参数，实际 {len(args)}",
                    )
                for index, argument in enumerate(args):
                    argument_type = self._infer(
                        argument,
                        [*path, "args", index],
                        allow_dt=allow_dt,
                        visiting=visiting,
                    )
                    if argument_type not in ("number", "unknown"):
                        self._add("type_mismatch", [*path, "args", index], "函数参数必须是数字")
            return "number"
        if node_type == "conditional":
            condition_type = self._infer(
                expression.get("condition"),
                [*path, "condition"],
                allow_dt=allow_dt,
                visiting=visiting,
            )
            if condition_type not in ("boolean", "unknown"):
                self._add("type_mismatch", [*path, "condition"], "条件必须是布尔值")
            then_type = self._infer(
                expression.get("then"), [*path, "then"], allow_dt=allow_dt, visiting=visiting
            )
            else_type = self._infer(
                expression.get("else"), [*path, "else"], allow_dt=allow_dt, visiting=visiting
            )
            if "unknown" in (then_type, else_type):
                return "unknown"
            if then_type != else_type:
                self._add("type_mismatch", path, "条件分支类型必须一致")
                return "unknown"
            return then_type
        return "unknown"

    # -- references and cycles ------------------------------------------

    def _references(self, expression: object) -> list[str]:
        names: list[str] = []
        stack = [expression]
        while stack:
            node = stack.pop()
            if not isinstance(node, dict):
                continue
            if node.get("type") == "variable" and isinstance(node.get("id"), str):
                names.append(node["id"])
            for key in ("operand", "left", "right", "condition", "then", "else"):
                child = node.get(key)
                if isinstance(child, dict):
                    stack.append(child)
            args = node.get("args")
            if isinstance(args, list):
                stack.extend(arg for arg in args if isinstance(arg, dict))
        return names

    def _detect_cycles(self) -> None:
        graph: dict[str, list[str]] = {}
        for identifier, variable in self.derived_by_id.items():
            graph[identifier] = [
                name
                for name in self._references(variable.get("expression"))
                if name in self.derived_by_id
            ]
        visiting: set[str] = set()
        visited: set[str] = set()
        stack_members: list[str] = []

        def visit(node: str) -> None:
            if node in visited:
                return
            if node in visiting:
                if node in stack_members:
                    start = stack_members.index(node)
                    self._cycle_members.update(stack_members[start:])
                else:
                    self._cycle_members.add(node)
                return
            visiting.add(node)
            stack_members.append(node)
            for neighbour in graph.get(node, []):
                visit(neighbour)
            stack_members.pop()
            visiting.discard(node)
            visited.add(node)

        for identifier in graph:
            visit(identifier)

        derived = self.document.get("derivedVariables")
        if not isinstance(derived, list):
            return
        for index, variable in enumerate(derived):
            if isinstance(variable, dict) and variable.get("id") in self._cycle_members:
                self._add(
                    "dependency_cycle",
                    ["derivedVariables", index, "expression"],
                    "派生变量存在循环依赖",
                )

    # -- parameters ------------------------------------------------------

    def _check_parameters(self) -> None:
        parameters = self.document.get("parameters")
        if not isinstance(parameters, list):
            return
        for index, parameter in enumerate(parameters):
            if not isinstance(parameter, dict):
                continue
            path: list[object] = ["parameters", index]
            parameter_type = parameter.get("type")
            if parameter_type == "number":
                minimum = parameter.get("min")
                maximum = parameter.get("max")
                if (
                    isinstance(minimum, (int, float))
                    and not isinstance(minimum, bool)
                    and isinstance(maximum, (int, float))
                    and not isinstance(maximum, bool)
                    and minimum > maximum
                ):
                    self._add(
                        "invalid_parameter_range",
                        [*path, "min"],
                        "min 不能大于 max",
                    )
                default = parameter.get("defaultValue")
                if isinstance(default, (int, float)) and not isinstance(default, bool):
                    if isinstance(minimum, (int, float)) and default < minimum:
                        self._add(
                            "invalid_parameter_range",
                            [*path, "defaultValue"],
                            "默认值小于 min",
                        )
                    if isinstance(maximum, (int, float)) and default > maximum:
                        self._add(
                            "invalid_parameter_range",
                            [*path, "defaultValue"],
                            "默认值大于 max",
                        )
            if parameter_type == "enum":
                options = parameter.get("options")
                values: list[str] = []
                if isinstance(options, list):
                    for option_index, option in enumerate(options):
                        if isinstance(option, dict) and isinstance(option.get("value"), str):
                            value = option["value"]
                            if value in values:
                                self._add(
                                    "duplicate_option_value",
                                    [*path, "options", option_index, "value"],
                                    f"重复的选项值：{value}",
                                )
                            values.append(value)
                default = parameter.get("defaultValue")
                if isinstance(default, str) and values and default not in values:
                    self._add(
                        "default_not_in_options",
                        [*path, "defaultValue"],
                        "默认值不在选项中",
                    )

    # -- components ------------------------------------------------------

    def _binding(
        self, component: dict[str, Any], field: str, path: list[object]
    ) -> tuple[str | None, str | None]:
        identifier = component.get(field)
        if not isinstance(identifier, str):
            return None, None
        return identifier, _pointer([*path, field])

    def _check_component(self, component: dict[str, Any], path: list[object]) -> None:
        component_type = component.get("type")
        if component_type == "numeric_value":
            identifier, pointer = self._binding(component, "variableId", path)
            if identifier is not None and pointer is not None:
                kind = self._variable_kind(identifier)
                if kind is None:
                    self._add("invalid_binding", [*path, "variableId"], "绑定的变量不存在")
                else:
                    inferred = self._variable_type(identifier, False)
                    if inferred not in ("number", "unknown"):
                        self._add("wrong_variable_kind", [*path, "variableId"], "必须绑定数字变量")
        elif component_type in ("slider", "toggle", "select"):
            identifier, _ = self._binding(component, "parameterId", path)
            expected = {
                "slider": "number",
                "toggle": "boolean",
                "select": "enum",
            }[component_type]
            if identifier is not None:
                if identifier not in self.parameter_by_id:
                    self._add("invalid_binding", [*path, "parameterId"], "绑定的参数不存在")
                elif self.parameter_types.get(identifier) != expected:
                    self._add(
                        "wrong_variable_kind",
                        [*path, "parameterId"],
                        f"{component_type} 需要 {expected} 参数",
                    )
                elif component_type == "slider":
                    parameter = self.parameter_by_id.get(identifier, {})
                    minimum = parameter.get("min")
                    maximum = parameter.get("max")
                    if not (
                        isinstance(minimum, (int, float))
                        and not isinstance(minimum, bool)
                        and isinstance(maximum, (int, float))
                        and not isinstance(maximum, bool)
                    ):
                        self._add(
                            "missing_min_max",
                            [*path, "parameterId"],
                            "slider 绑定的数字参数必须有 min 和 max",
                        )
        elif component_type == "formula":
            identifier, _ = self._binding(component, "variableId", path)
            if identifier is not None:
                if identifier not in self.derived_by_id:
                    if self._variable_kind(identifier) is None:
                        self._add("invalid_binding", [*path, "variableId"], "绑定的变量不存在")
                    else:
                        self._add(
                            "wrong_variable_kind",
                            [*path, "variableId"],
                            "formula 只能绑定派生变量",
                        )
        elif component_type == "table":
            rows = component.get("rows")
            if isinstance(rows, list):
                for row_index, row in enumerate(rows):
                    if not isinstance(row, dict):
                        continue
                    identifier, _ = self._binding(row, "variableId", [*path, "rows", row_index])
                    if identifier is not None:
                        kind = self._variable_kind(identifier)
                        if kind is None:
                            self._add(
                                "invalid_binding",
                                [*path, "rows", row_index, "variableId"],
                                "绑定的变量不存在",
                            )
                        else:
                            inferred = self._variable_type(identifier, False)
                            if inferred not in ("number", "unknown"):
                                self._add(
                                    "wrong_variable_kind",
                                    [*path, "rows", row_index, "variableId"],
                                    "表格只能绑定数字变量",
                                )
        elif component_type in ("line_chart", "scatter_plot"):
            x_axis = component.get("x")
            if isinstance(x_axis, dict):
                if x_axis.get("kind") == "parameter":
                    identifier = x_axis.get("parameterId")
                    if isinstance(identifier, str):
                        if identifier not in self.parameter_by_id:
                            self._add(
                                "invalid_binding",
                                [*path, "x", "parameterId"],
                                "扫描参数不存在",
                            )
                        else:
                            parameter = self.parameter_by_id[identifier]
                            minimum = parameter.get("min")
                            maximum = parameter.get("max")
                            if self.parameter_types.get(identifier) != "number":
                                self._add(
                                    "invalid_chart_sampling",
                                    [*path, "x", "parameterId"],
                                    "扫描参数必须是数字",
                                )
                            elif not (
                                isinstance(minimum, (int, float))
                                and not isinstance(minimum, bool)
                                and isinstance(maximum, (int, float))
                                and not isinstance(maximum, bool)
                                and minimum < maximum
                            ):
                                self._add(
                                    "invalid_chart_sampling",
                                    [*path, "x"],
                                    "扫描参数需要有限的 min < max",
                                )
                elif x_axis.get("kind") == "step" and self.document.get("simulation") is None:
                    self._add(
                        "invalid_chart_sampling",
                        [*path, "x"],
                        "按步数采样需要 simulation",
                    )
            self._check_series(component, path)
        elif component_type == "bar_chart":
            bars = component.get("bars")
            if isinstance(bars, list):
                for bar_index, bar in enumerate(bars):
                    if not isinstance(bar, dict):
                        continue
                    series_path = [*path, "bars", bar_index, "expression"]
                    inferred = self._infer(bar.get("expression"), series_path, allow_dt=False)
                    if inferred not in ("number", "unknown"):
                        self._add("type_mismatch", series_path, "柱状图表达式必须是数字")

    def _variable_kind(self, identifier: str) -> str | None:
        if identifier in self.parameter_types:
            return "parameter"
        if identifier in self.derived_by_id:
            return "derived"
        if identifier in self.state_types:
            return "state"
        return None

    def _check_series(self, component: dict[str, Any], path: list[object]) -> None:
        series = component.get("series")
        if not isinstance(series, list):
            return
        for series_index, entry in enumerate(series):
            if not isinstance(entry, dict):
                continue
            series_path = [*path, "series", series_index, "expression"]
            inferred = self._infer(entry.get("expression"), series_path, allow_dt=False)
            if inferred not in ("number", "unknown"):
                self._add("type_mismatch", series_path, "图表表达式必须是数字")
        x_axis = component.get("x")
        points: int | None = None
        if isinstance(x_axis, dict):
            if x_axis.get("kind") == "parameter":
                samples = x_axis.get("samples")
                if isinstance(samples, int):
                    points = samples
            elif x_axis.get("kind") == "step":
                window = x_axis.get("window", 100)
                if isinstance(window, int):
                    points = window
        if points is not None and points * len(series) > MAX_CHART_POINTS_PER_CHART:
            self._add(
                "chart_budget_exceeded",
                [*path, "series"],
                "单图表采样点超过预算",
            )

    # -- document-level --------------------------------------------------

    def _check_limits(self) -> None:
        parameters = self.document.get("parameters")
        derived = self.document.get("derivedVariables")
        states = self.document.get("stateVariables")
        total_variables = sum(
            len(value) for value in (parameters, derived, states) if isinstance(value, list)
        )
        if total_variables > MAX_VARIABLES:
            self._add(
                "limit_exceeded",
                [],
                f"变量总数 {total_variables} 超过 {MAX_VARIABLES}",
            )

        scenes = self.document.get("scenes")
        total_components = 0
        total_chart_points = 0
        if isinstance(scenes, list):
            for scene in scenes:
                if not isinstance(scene, dict):
                    continue
                components = scene.get("components")
                if isinstance(components, list):
                    total_components += len(components)
                    for component in components:
                        if not isinstance(component, dict):
                            continue
                        x_axis = component.get("x")
                        series = component.get("series")
                        if isinstance(x_axis, dict) and isinstance(series, list):
                            cases = component.get("cases")
                            case_count = (
                                len(cases) if self.version == 2 and isinstance(cases, list) else 1
                            )
                            if x_axis.get("kind") == "step":
                                window = x_axis.get("window", 100)
                                if isinstance(window, int):
                                    total_chart_points += window * len(series) * case_count
                            elif x_axis.get("kind") == "parameter":
                                samples = x_axis.get("samples")
                                if isinstance(samples, int):
                                    total_chart_points += samples * len(series) * case_count
        if total_components > MAX_COMPONENTS:
            self._add(
                "limit_exceeded",
                [],
                f"组件总数 {total_components} 超过 {MAX_COMPONENTS}",
            )
        if total_chart_points > MAX_TOTAL_CHART_POINTS:
            self._add(
                "chart_budget_exceeded",
                [],
                f"图表采样点总数 {total_chart_points} 超过 {MAX_TOTAL_CHART_POINTS}",
            )

    def _check_scene_structure(self) -> None:
        scenes = self.document.get("scenes")
        if not isinstance(scenes, list):
            return
        for scene_index, scene in enumerate(scenes):
            if not isinstance(scene, dict):
                continue
            layout = scene.get("layout")
            columns = 4
            if isinstance(layout, dict) and layout.get("type") == "grid":
                value = layout.get("columns")
                if isinstance(value, int) and not isinstance(value, bool):
                    columns = value
            components = scene.get("components")
            if isinstance(components, list):
                for component_index, component in enumerate(components):
                    if not isinstance(component, dict):
                        continue
                    span = component.get("span", 1)
                    if (
                        isinstance(layout, dict)
                        and layout.get("type") == "grid"
                        and isinstance(span, int)
                        and span > columns
                    ):
                        self._add(
                            "span_exceeds_columns",
                            ["scenes", scene_index, "components", component_index, "span"],
                            f"span {span} 超过网格列数 {columns}",
                        )
                    self._check_component(
                        component,
                        ["scenes", scene_index, "components", component_index],
                    )

    def _check_expressions(self) -> None:
        derived = self.document.get("derivedVariables")
        if isinstance(derived, list):
            for index, variable in enumerate(derived):
                if not isinstance(variable, dict):
                    continue
                path: list[object] = ["derivedVariables", index, "expression"]
                expression = variable.get("expression")
                self._check_expression_shape(expression, path)
                inferred = self._infer(expression, path, allow_dt=False)
                identifier = variable.get("id")
                if isinstance(identifier, str):
                    self.derived_types[identifier] = inferred
                if inferred == "string":
                    self._add("type_mismatch", path, "派生变量不能是字符串")
        states = self.document.get("stateVariables")
        if isinstance(states, list):
            simulation_missing = self.document.get("simulation") is None
            for index, state in enumerate(states):
                if not isinstance(state, dict):
                    continue
                update = state.get("update")
                if not isinstance(update, dict):
                    continue
                path = ["stateVariables", index, "update"]
                if simulation_missing:
                    self._add(
                        "simulation_missing",
                        path,
                        "存在状态更新但没有 simulation 配置",
                    )
                self._check_expression_shape(update, path)
                inferred = self._infer(update, path, allow_dt=True)
                expected = self.state_types.get(str(state.get("id")))
                if expected is not None and inferred not in (expected, "unknown"):
                    self._add(
                        "state_update_type_mismatch",
                        path,
                        f"状态更新类型 {inferred} 与初始类型 {expected} 不一致",
                    )

    def _check_ids(self) -> None:
        parameters = self.document.get("parameters")
        derived = self.document.get("derivedVariables")
        states = self.document.get("stateVariables")
        identifiers: list[tuple[list[object], str | None]] = []
        for key, values in (
            ("parameters", parameters),
            ("derivedVariables", derived),
            ("stateVariables", states),
        ):
            if isinstance(values, list):
                for index, value in enumerate(values):
                    if isinstance(value, dict):
                        identifier = value.get("id")
                        identifiers.append(
                            ([key, index], identifier if isinstance(identifier, str) else None)
                        )
        self._record_duplicates(identifiers)
        for variable_path, identifier in identifiers:
            if identifier == "dt":
                self._add("invalid_id", [*variable_path, "id"], "dt 是保留标识符，不能声明为变量")

        scenes = self.document.get("scenes")
        if isinstance(scenes, list):
            scene_ids: list[tuple[list[object], str | None]] = []
            component_ids: list[tuple[list[object], str | None]] = []
            for scene_index, scene in enumerate(scenes):
                if not isinstance(scene, dict):
                    continue
                scene_id = scene.get("id")
                scene_ids.append(
                    (["scenes", scene_index], scene_id if isinstance(scene_id, str) else None)
                )
                components = scene.get("components")
                if isinstance(components, list):
                    for component_index, component in enumerate(components):
                        if isinstance(component, dict):
                            component_id = component.get("id")
                            component_ids.append(
                                (
                                    ["scenes", scene_index, "components", component_index],
                                    component_id if isinstance(component_id, str) else None,
                                )
                            )
            self._record_duplicates(scene_ids)
            self._record_duplicates(component_ids)

    def _preset_value_valid(self, parameter: dict[str, Any], value: object) -> bool:
        parameter_type = parameter.get("type")
        if parameter_type == "number":
            if not isinstance(value, (int, float)) or isinstance(value, bool):
                return False
            if not math.isfinite(value):
                return False
            minimum = parameter.get("min")
            maximum = parameter.get("max")
            if isinstance(minimum, (int, float)) and value < minimum:
                return False
            if isinstance(maximum, (int, float)) and value > maximum:
                return False
            return True
        if parameter_type == "boolean":
            return isinstance(value, bool)
        if parameter_type == "enum":
            if not isinstance(value, str):
                return False
            options = parameter.get("options")
            return isinstance(options, list) and any(
                isinstance(option, dict) and option.get("value") == value for option in options
            )
        return False

    def _check_v2_presets(self) -> set[str]:
        presets = self.document.get("parameterPresets")
        if not isinstance(presets, list):
            return set()
        identifiers: list[tuple[list[object], str | None]] = []
        preset_ids: set[str] = set()
        for index, preset in enumerate(presets):
            if not isinstance(preset, dict):
                continue
            identifier = preset.get("id")
            path: list[object] = ["parameterPresets", index]
            identifiers.append((path, identifier if isinstance(identifier, str) else None))
            if isinstance(identifier, str):
                preset_ids.add(identifier)
            values = preset.get("values")
            if not isinstance(values, dict):
                continue
            if len(values) == 0:
                self._add("invalid_preset", [*path, "values"], "预设至少需要一个参数值")
                continue
            for key, value in values.items():
                parameter = self.parameter_by_id.get(key) if isinstance(key, str) else None
                if parameter is None:
                    self._add(
                        "invalid_preset",
                        [*path, "values", key],
                        f"预设引用了未声明的参数：{key}",
                    )
                    continue
                if not self._preset_value_valid(parameter, value):
                    self._add(
                        "invalid_preset",
                        [*path, "values", key],
                        f"预设值与参数 {key} 不兼容",
                    )
        self._record_duplicates(identifiers)
        return preset_ids

    def _check_v2_charts(self, preset_ids: set[str]) -> None:
        scenes = self.document.get("scenes")
        if not isinstance(scenes, list):
            return
        simulation_present = self.document.get("simulation") is not None
        for scene_index, scene in enumerate(scenes):
            if not isinstance(scene, dict):
                continue
            components = scene.get("components")
            if not isinstance(components, list):
                continue
            for component_index, component in enumerate(components):
                if not isinstance(component, dict):
                    continue
                component_type = component.get("type")
                path: list[object] = ["scenes", scene_index, "components", component_index]
                y_axis = component.get("y")
                if isinstance(y_axis, dict) and y_axis.get("domain") == "fixed":
                    minimum = y_axis.get("min")
                    maximum = y_axis.get("max")
                    invalid = not (
                        isinstance(minimum, (int, float))
                        and not isinstance(minimum, bool)
                        and isinstance(maximum, (int, float))
                        and not isinstance(maximum, bool)
                        and minimum < maximum
                    )
                    if not invalid and component_type == "bar_chart":
                        if isinstance(minimum, (int, float)) and isinstance(maximum, (int, float)):
                            invalid = not (minimum <= 0 <= maximum)
                        else:
                            invalid = True
                    if invalid:
                        self._add(
                            "invalid_axis_domain",
                            [*path, "y"],
                            "固定 Y 轴范围必须有限、有序"
                            + ("且包含 0" if component_type == "bar_chart" else ""),
                        )
                if component_type not in ("line_chart", "scatter_plot"):
                    continue
                cases = component.get("cases")
                if not isinstance(cases, list):
                    continue
                x_axis = component.get("x")
                step_axis = isinstance(x_axis, dict) and x_axis.get("kind") == "step"
                if simulation_present or step_axis:
                    self._add(
                        "invalid_case_reference",
                        [*path, "cases"],
                        "case 对比只允许静态文档的参数扫描图",
                    )
                for case_id in cases:
                    if case_id not in preset_ids:
                        self._add(
                            "invalid_case_reference",
                            [*path, "cases"],
                            f"未知的预设：{case_id}",
                        )
                series = component.get("series")
                if not isinstance(series, list):
                    continue
                if len(cases) * len(series) > 8:
                    self._add(
                        "chart_budget_exceeded",
                        [*path, "cases"],
                        "cases × series 超过 8",
                    )
                samples = x_axis.get("samples") if isinstance(x_axis, dict) else None
                if (
                    not step_axis
                    and isinstance(samples, int)
                    and samples * len(series) * len(cases) > MAX_CHART_POINTS_PER_CHART
                ):
                    self._add(
                        "chart_budget_exceeded",
                        [*path, "cases"],
                        "samples × series × cases 超过单图表预算",
                    )

    def run(self) -> list[Diagnostic]:
        self._create_type_map()
        self._check_ids()
        self._check_parameters()
        self._detect_cycles()
        self._check_expressions()
        self._check_scene_structure()
        self._check_limits()
        if self.version == 2:
            preset_ids = self._check_v2_presets()
            self._check_v2_charts(preset_ids)
        return self.diagnostics


# ---------------------------------------------------------------------------
# 入口
# ---------------------------------------------------------------------------


def _validate_normalized(document: dict[str, Any], version: int = 1) -> tuple[Diagnostic, ...]:
    token = _SCHEMA_VERSION_CTX.set(version)
    try:
        schema = load_schema(version)
        validator = _StructuralValidator(schema)
        diagnostics: list[Diagnostic] = list(
            _map_structural_errors(validator.iter_errors(document), document, schema)
        )
        semantic = _SemanticValidator(document, version=version).run()
        diagnostics.extend(semantic)
        return sort_diagnostics(diagnostics)
    finally:
        _SCHEMA_VERSION_CTX.reset(token)


def validate_document(document: object) -> ValidationResult:
    """校验已解析的 JSON 值；结构通过时返回归一化文档。"""
    if not isinstance(document, dict):
        return ValidationResult(
            document=None,
            diagnostics=(
                Diagnostic(
                    code="invalid_document",
                    path="",
                    message="文档必须是 JSON 对象",
                ),
            ),
        )

    preflight = _version_preflight(document)
    if preflight:
        return ValidationResult(document=None, diagnostics=sort_diagnostics(preflight))

    diagnostics: list[Diagnostic] = [
        Diagnostic(code="invalid_value", path=_pointer(path), message="数值必须是有限数")
        for path in _non_finite_paths(document)
    ]

    if _utf8_size(document) > MAX_DOCUMENT_BYTES:
        return ValidationResult(
            document=None,
            diagnostics=sort_diagnostics(
                [
                    *diagnostics,
                    Diagnostic(
                        code="limit_exceeded",
                        path="",
                        message="文档超过 1 MiB",
                    ),
                ]
            ),
        )

    schema = load_schema()
    validator = _StructuralValidator(schema)
    diagnostics.extend(_map_structural_errors(validator.iter_errors(document), document, schema))
    if sort_diagnostics(diagnostics):
        return ValidationResult(document=None, diagnostics=sort_diagnostics(diagnostics))

    normalized = normalize_document(document)
    if _utf8_size(normalized) > MAX_DOCUMENT_BYTES:
        return ValidationResult(
            document=None,
            diagnostics=(
                Diagnostic(code="limit_exceeded", path="", message="归一化文档超过 1 MiB"),
            ),
        )

    diagnostics.extend(_validate_normalized(normalized))
    return ValidationResult(document=normalized, diagnostics=sort_diagnostics(diagnostics))


def _dual_version_preflight(document: Mapping[str, Any]) -> list[Diagnostic]:
    diagnostics: list[Diagnostic] = []
    values: dict[str, int] = {}
    for key, supported, code in (
        ("schemaVersion", SUPPORTED_SCHEMA_VERSIONS, "unsupported_schema_version"),
        ("engineVersion", SUPPORTED_ENGINE_VERSIONS, "unsupported_engine_version"),
    ):
        if key not in document:
            continue
        value = document[key]
        if not _is_integral_number(value):
            diagnostics.append(
                Diagnostic(code="invalid_type", path=f"/{key}", message=f"{key} 必须是整数")
            )
            continue
        values[key] = int(value)
        if value not in supported:
            diagnostics.append(
                Diagnostic(
                    code=code,
                    path=f"/{key}",
                    message=f"不支持的 {key}：{value}",
                    details={"supported": sorted(supported)},
                )
            )
    if diagnostics:
        return diagnostics
    if "schemaVersion" not in values:
        return [
            Diagnostic(
                code="missing_field",
                path="/schemaVersion",
                message="缺少必需字段 schemaVersion",
            )
        ]
    if "engineVersion" not in values:
        return []
    if (values["schemaVersion"], values["engineVersion"]) not in {(1, 1), (2, 2)}:
        return [
            Diagnostic(
                code="incompatible_version_pair",
                path="/engineVersion",
                message="schemaVersion 与 engineVersion 组合不受支持",
                details={"pair": [values["schemaVersion"], values["engineVersion"]]},
            )
        ]
    return []


def validate_dual_document(document: object) -> ValidationResult:
    """双版本入口：支持 (1,1)/(2,2)；v1 走原 v1 管线。"""
    if not isinstance(document, dict):
        return ValidationResult(
            document=None,
            diagnostics=(
                Diagnostic(code="invalid_document", path="", message="文档必须是 JSON 对象"),
            ),
        )

    preflight = _dual_version_preflight(document)
    if preflight:
        return ValidationResult(document=None, diagnostics=sort_diagnostics(preflight))

    if document.get("schemaVersion") == 1:
        return validate_document(document)

    token = _SCHEMA_VERSION_CTX.set(2)
    try:
        diagnostics: list[Diagnostic] = [
            Diagnostic(code="invalid_value", path=_pointer(path), message="数值必须是有限数")
            for path in _non_finite_paths(document)
        ]
        if _utf8_size(document) > MAX_DOCUMENT_BYTES:
            return ValidationResult(
                document=None,
                diagnostics=sort_diagnostics(
                    [
                        *diagnostics,
                        Diagnostic(code="limit_exceeded", path="", message="文档超过 1 MiB"),
                    ]
                ),
            )

        schema = load_schema(2)
        validator = _StructuralValidator(schema)
        diagnostics.extend(
            _map_structural_errors(validator.iter_errors(document), document, schema)
        )
        if sort_diagnostics(diagnostics):
            return ValidationResult(document=None, diagnostics=sort_diagnostics(diagnostics))

        normalized = normalize_v2_document(document)
        if _utf8_size(normalized) > MAX_DOCUMENT_BYTES:
            return ValidationResult(
                document=None,
                diagnostics=(
                    Diagnostic(code="limit_exceeded", path="", message="归一化文档超过 1 MiB"),
                ),
            )

        diagnostics.extend(_validate_normalized(normalized, version=2))
        return ValidationResult(document=normalized, diagnostics=sort_diagnostics(diagnostics))
    finally:
        _SCHEMA_VERSION_CTX.reset(token)


def validate_dual_text(text: str) -> ValidationResult:
    """双版本入口的原始文本管线；早期大小/解析/嵌套检查与 v1 一致。"""
    if len(text.encode("utf-8")) > MAX_DOCUMENT_BYTES:
        return ValidationResult(
            document=None,
            diagnostics=(Diagnostic(code="limit_exceeded", path="", message="原始文本超过 1 MiB"),),
        )
    try:
        document = parse_raw_json(text)
    except RawJsonError as error:
        return ValidationResult(document=None, diagnostics=(error.diagnostic,))
    return validate_dual_document(document)


def validate_text(text: str) -> ValidationResult:
    """从原始 JSON 文本开始执行完整 v1 流水线。"""
    if len(text.encode("utf-8")) > MAX_DOCUMENT_BYTES:
        return ValidationResult(
            document=None,
            diagnostics=(Diagnostic(code="limit_exceeded", path="", message="原始文本超过 1 MiB"),),
        )
    try:
        document = parse_raw_json(text)
    except RawJsonError as error:
        return ValidationResult(document=None, diagnostics=(error.diagnostic,))
    return validate_document(document)
