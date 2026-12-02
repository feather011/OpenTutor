/** 探索文档 v1/v2：Schema、默认值归一化、双端校验、严格 JSON 边界与 AST 求值。 */

export {
	MAX_CHART_POINTS_PER_CHART,
	MAX_COMPONENTS,
	MAX_DOCUMENT_BYTES,
	MAX_EXPRESSION_DEPTH,
	MAX_EXPRESSION_NODES,
	MAX_TOTAL_CHART_POINTS,
	MAX_VARIABLES,
	SUPPORTED_ENGINE_VERSIONS,
	SUPPORTED_ENGINE_VERSION,
	SUPPORTED_SCHEMA_VERSIONS,
	SUPPORTED_SCHEMA_VERSION,
} from './limits';
export {
	validateDocument,
	validateDualDocument,
	validateDualText,
	validateText,
	type ValidationResult,
} from './validator';
export { normalizeDocument, normalizeV2Document } from './normalize';
export { parseRawJson, type RawJsonResult } from './raw-json';
export {
	jsonPointer,
	sortDiagnostics,
	type Diagnostic,
	type DiagnosticDetails,
} from './diagnostics';
export type * from './types';
export {
	evaluateExpression,
	type EvaluationContext,
	type EvaluationOptions,
	type EvaluationResult,
	type EvaluationValue,
} from './evaluator';
export {
	createRuntime,
	ExplorationRuntime,
	type FrameScheduler,
	type HistorySample,
	type RuntimeCommandResult,
	type RuntimeOptions,
	type RuntimeOutput,
	type RuntimeStatus,
} from './simulation';
