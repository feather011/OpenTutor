/**
 * 探索文档契约的共享上限与版本号。
 *
 * 校验器与运行时求值器必须使用同一组常量，避免两端漂移。
 */

export const SUPPORTED_SCHEMA_VERSION = 1;
export const SUPPORTED_ENGINE_VERSION = 1;
export const SUPPORTED_SCHEMA_VERSIONS = new Set([1, 2]);
export const SUPPORTED_ENGINE_VERSIONS = new Set([1, 2]);
export const MAX_DOCUMENT_BYTES = 1024 * 1024;
export const MAX_VARIABLES = 50;
export const MAX_COMPONENTS = 80;
export const MAX_EXPRESSION_NODES = 200;
export const MAX_EXPRESSION_DEPTH = 20;
export const MAX_CHART_POINTS_PER_CHART = 400;
export const MAX_TOTAL_CHART_POINTS = 4000;
