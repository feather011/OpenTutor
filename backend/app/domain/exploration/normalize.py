"""默认值归一化（与 TypeScript 端逐条一致）。

JSON Schema 的 `default` 只是注释；两端都必须在**结构校验通过后**显式补全。规则：

* 只在键**缺失**时补默认值，绝不覆盖显式 `null`（`simulation` 缺失补 `null`）；
* 不进入未知或非法结构；
* 数组顺序保持不变。
"""

from __future__ import annotations

from copy import deepcopy
from typing import Any

__all__ = ["normalize_document", "normalize_v2_document"]


def _set_default(container: dict[str, Any], key: str, value: Any) -> None:
    if key not in container:
        container[key] = deepcopy(value)


def _normalize_variables(document: dict[str, Any]) -> None:
    for key in ("parameters", "derivedVariables", "stateVariables"):
        _set_default(document, key, [])
    for variable in document.get("parameters", []):
        if isinstance(variable, dict):
            _set_default(variable, "unit", "")
    for key in ("derivedVariables", "stateVariables"):
        for variable in document.get(key, []):
            if isinstance(variable, dict):
                _set_default(variable, "unit", "")


def _normalize_metadata(document: dict[str, Any]) -> None:
    metadata = document.get("metadata")
    if not isinstance(metadata, dict):
        return
    _set_default(metadata, "summary", "")
    _set_default(metadata, "domain", "general")
    _set_default(metadata, "assumptions", [])
    _set_default(metadata, "limitations", [])
    _set_default(metadata, "sourceStatus", "none")
    _set_default(metadata, "sources", [])


def _normalize_component(component: dict[str, Any]) -> None:
    _set_default(component, "span", 1)
    component_type = component.get("type")
    if component_type == "numeric_value":
        _set_default(component, "precision", 2)
        _set_default(component, "unit", "")
    elif component_type == "table":
        rows = component.get("rows")
        if isinstance(rows, list):
            for row in rows:
                if isinstance(row, dict):
                    _set_default(row, "precision", 2)
    elif component_type in ("line_chart", "scatter_plot"):
        _set_default(component, "precision", 2)
        _set_default(component, "xLabel", "")
        _set_default(component, "yLabel", "")
        x_axis = component.get("x")
        if isinstance(x_axis, dict) and x_axis.get("kind") == "step":
            _set_default(x_axis, "window", 100)
    elif component_type == "bar_chart":
        _set_default(component, "precision", 2)
        _set_default(component, "yLabel", "")


def _normalize_scenes(document: dict[str, Any]) -> None:
    scenes = document.get("scenes")
    if not isinstance(scenes, list):
        return
    for scene in scenes:
        if not isinstance(scene, dict):
            continue
        layout = scene.get("layout")
        if layout is None and "layout" not in scene:
            scene["layout"] = {"type": "stack"}
            layout = scene["layout"]
        if isinstance(layout, dict) and layout.get("type") == "grid":
            _set_default(layout, "gap", 16)
        components = scene.get("components")
        if isinstance(components, list):
            for component in components:
                if isinstance(component, dict):
                    _normalize_component(component)


def _normalize_simulation(document: dict[str, Any]) -> None:
    if "simulation" not in document:
        document["simulation"] = None
        return
    simulation = document.get("simulation")
    if isinstance(simulation, dict):
        _set_default(simulation, "maxSteps", 1000)


def _normalize_v2_interactions(normalized: dict[str, Any]) -> None:
    _set_default(normalized, "parameterPresets", [])
    scenes = normalized.get("scenes")
    if not isinstance(scenes, list):
        return
    for scene in scenes:
        if not isinstance(scene, dict):
            continue
        components = scene.get("components")
        if not isinstance(components, list):
            continue
        for component in components:
            if not isinstance(component, dict):
                continue
            if component.get("type") in ("line_chart", "scatter_plot", "bar_chart"):
                _set_default(component, "y", {"domain": "auto"})


def normalize_document(document: dict[str, Any]) -> dict[str, Any]:
    """返回补全默认值后的 v1 文档，不修改入参。"""
    normalized = deepcopy(document)
    _normalize_variables(normalized)
    _normalize_metadata(normalized)
    _normalize_scenes(normalized)
    _normalize_simulation(normalized)
    return normalized


def normalize_v2_document(document: dict[str, Any]) -> dict[str, Any]:
    """返回补全默认值后的 v2 文档；v1 默认值 + v2 交互默认值。"""
    normalized = normalize_document(document)
    _normalize_v2_interactions(normalized)
    return normalized
