"""Interactive Exploration Lab —— 文档契约与校验。

包含 v1 冻结入口与 v2 双版本入口：Schema、默认值归一化、结构/语义校验、稳定诊断与严格
原始 JSON 边界。AST 求值、模拟、组件渲染、持久化和 Lab AI 不属于本模块。
"""

from __future__ import annotations

from app.domain.exploration.diagnostics import Diagnostic, json_pointer, sort_diagnostics
from app.domain.exploration.normalize import normalize_document
from app.domain.exploration.raw_json import RawJsonError, parse_raw_json
from app.domain.exploration.validator import (
    MAX_DOCUMENT_BYTES,
    SUPPORTED_ENGINE_VERSION,
    SUPPORTED_ENGINE_VERSIONS,
    SUPPORTED_SCHEMA_VERSION,
    SUPPORTED_SCHEMA_VERSIONS,
    ValidationResult,
    load_schema,
    validate_document,
    validate_dual_document,
    validate_dual_text,
    validate_text,
)

__all__ = [
    "MAX_DOCUMENT_BYTES",
    "SUPPORTED_ENGINE_VERSION",
    "SUPPORTED_ENGINE_VERSIONS",
    "SUPPORTED_SCHEMA_VERSION",
    "SUPPORTED_SCHEMA_VERSIONS",
    "Diagnostic",
    "RawJsonError",
    "ValidationResult",
    "json_pointer",
    "load_schema",
    "normalize_document",
    "parse_raw_json",
    "sort_diagnostics",
    "validate_document",
    "validate_dual_document",
    "validate_dual_text",
    "validate_text",
]
