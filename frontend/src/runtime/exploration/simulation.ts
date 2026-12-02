/**
 * 确定性 Simulation Runtime。
 *
 * 契约要点：
 * - 一步是原子事务：同时计算所有 state.update，再计算步后 derived；任一失败都不提交
 *   state / stepIndex / history。
 * - HistorySample 保存该时刻完整的 parameters/state/derived，参数修改不会重写历史。
 * - calculation_error 阻止 step/play，但允许修改参数或 reset；恢复后可继续。
 * - 不使用时钟、随机数或环境输入决定计算结果。
 */

import { jsonPointer, sortDiagnostics, type Diagnostic } from './diagnostics';
import { evaluateExpression, type EvaluationValue } from './evaluator';
import { expressionChildren } from './expression-spec';
import { SUPPORTED_ENGINE_VERSION, SUPPORTED_SCHEMA_VERSION } from './limits';
import type { DerivedVariable, ExplorationDocument, Parameter } from './types';

export type RuntimeStatus = 'ok' | 'calculation_error' | 'step_limit' | 'unsupported_engine';

export interface HistorySample {
	readonly stepIndex: number;
	readonly time: number;
	readonly parameters: Readonly<Record<string, EvaluationValue>>;
	readonly state: Readonly<Record<string, EvaluationValue>>;
	readonly derived: Readonly<Record<string, EvaluationValue>>;
}

export interface RuntimeOutput {
	readonly schemaVersion: number;
	readonly engineVersion: number;
	readonly status: RuntimeStatus;
	readonly stepIndex: number;
	readonly time: number;
	readonly parameters: Readonly<Record<string, EvaluationValue>>;
	readonly state: Readonly<Record<string, EvaluationValue>>;
	readonly derived: Readonly<Record<string, EvaluationValue>>;
	readonly errors: readonly Diagnostic[];
}

export interface RuntimeCommandResult {
	readonly accepted: boolean;
	readonly output: RuntimeOutput;
	readonly errors: readonly Diagnostic[];
}

export interface RuntimeProjection {
	readonly parameters: Readonly<Record<string, EvaluationValue>>;
	readonly state: Readonly<Record<string, EvaluationValue>>;
	readonly derived: Readonly<Record<string, EvaluationValue>>;
	readonly errors: readonly Diagnostic[];
}

export interface FrameScheduler {
	schedule(callback: () => void): unknown;
	cancel(handle: unknown): void;
}

export interface RuntimeOptions {
	/** 每帧最多推进的步数，默认 50。 */
	readonly maxStepsPerFrame?: number;
	/** 测试注入的帧调度器；默认 requestAnimationFrame / setTimeout。 */
	readonly scheduler?: FrameScheduler;
	/** 测试注入的时钟；默认 performance.now / Date.now。 */
	readonly now?: () => number;
}

const DEFAULT_MAX_STEPS_PER_FRAME = 50;
const FRAME_BUDGET_MS = 8;
const MAX_HISTORY_SAMPLES = 500;

const defaultScheduler: FrameScheduler = {
	schedule(callback) {
		if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(callback);
		return setTimeout(callback, 16);
	},
	cancel(handle) {
		if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(handle as number);
		else clearTimeout(handle as ReturnType<typeof setTimeout>);
	},
};

function defaultNow(): number {
	return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function cloneMap<T>(map: Readonly<Record<string, T>>): Record<string, T> {
	return { ...map };
}

function valueType(value: EvaluationValue): 'number' | 'boolean' | 'string' {
	return typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'string';
}

function parameterError(
	parameter: Parameter,
	value: EvaluationValue,
	path: readonly (string | number)[],
): Diagnostic | null {
	const pointer = jsonPointer(path);
	if (parameter.type === 'number') {
		if (typeof value !== 'number' || !Number.isFinite(value)) {
			return {
				code: 'invalid_parameter_value',
				path: pointer,
				message: '数字参数需要有限数值',
			};
		}
		if (parameter.min !== undefined && value < parameter.min) {
			return { code: 'invalid_parameter_value', path: pointer, message: '参数低于 min' };
		}
		if (parameter.max !== undefined && value > parameter.max) {
			return { code: 'invalid_parameter_value', path: pointer, message: '参数高于 max' };
		}
		return null;
	}
	if (parameter.type === 'boolean') {
		return typeof value === 'boolean'
			? null
			: { code: 'invalid_parameter_value', path: pointer, message: '布尔参数需要布尔值' };
	}
	const options = parameter.options ?? [];
	return typeof value === 'string' && options.some((option) => option.value === value)
		? null
		: {
				code: 'invalid_parameter_value',
				path: pointer,
				message: '枚举参数值不在选项中',
			};
}

function referencedVariables(expression: unknown): string[] {
	const names: string[] = [];
	const stack: unknown[] = [expression];
	while (stack.length > 0) {
		const node = stack.pop();
		if (node === null || typeof node !== 'object' || Array.isArray(node)) continue;
		const record = node as Record<string, unknown>;
		if (record.type === 'variable' && typeof record.id === 'string') names.push(record.id);
		stack.push(...expressionChildren(record));
	}
	return names;
}

interface DerivedEntry {
	readonly variable: DerivedVariable;
	readonly index: number;
}

export class ExplorationRuntime {
	private readonly document: ExplorationDocument;
	private readonly maxStepsPerFrame: number;
	private readonly scheduler: FrameScheduler;
	private readonly now: () => number;

	private parameters: Record<string, EvaluationValue> = {};
	private state: Record<string, EvaluationValue> = {};
	private derived: Record<string, EvaluationValue> = {};
	private status: RuntimeStatus = 'ok';
	private errors: Diagnostic[] = [];
	private stepIndex = 0;
	private time = 0;
	private history: HistorySample[] = [];
	private order: DerivedEntry[] = [];
	private readonly listeners = new Set<(output: RuntimeOutput) => void>();
	private playing = false;
	private frameHandle: unknown;

	constructor(document: ExplorationDocument, options: RuntimeOptions = {}) {
		this.document = document;
		this.maxStepsPerFrame = options.maxStepsPerFrame ?? DEFAULT_MAX_STEPS_PER_FRAME;
		this.scheduler = options.scheduler ?? defaultScheduler;
		this.now = options.now ?? defaultNow;

		if (
			document.schemaVersion !== SUPPORTED_SCHEMA_VERSION ||
			document.engineVersion !== SUPPORTED_ENGINE_VERSION
		) {
			this.status = 'unsupported_engine';
			this.errors = [this.unsupportedDiagnostic()];
			return;
		}

		for (const parameter of document.parameters ?? []) {
			this.parameters[parameter.id] = parameter.defaultValue;
		}
		for (const stateVariable of document.stateVariables ?? []) {
			this.state[stateVariable.id] = stateVariable.initial;
		}

		const cycleErrors = this.buildDerivedOrder();
		if (cycleErrors.length > 0) {
			this.status = 'calculation_error';
			this.errors = sortDiagnostics(cycleErrors);
			return;
		}

		const initial = this.computeDerived(this.state);
		this.derived = initial.values;
		if (initial.errors.length > 0) {
			this.status = 'calculation_error';
			this.errors = sortDiagnostics(initial.errors);
			return;
		}
		this.status = 'ok';
		this.recordStepZero();
	}

	private unsupportedDiagnostic(): Diagnostic {
		return this.document.schemaVersion !== SUPPORTED_SCHEMA_VERSION
			? {
					code: 'unsupported_schema_version',
					path: '/schemaVersion',
					message: '当前 Runtime 不支持该文档版本',
				}
			: {
					code: 'unsupported_engine_version',
					path: '/engineVersion',
					message: '当前 Runtime 不支持该文档版本',
				};
	}

	private buildDerivedOrder(): Diagnostic[] {
		const derived = this.document.derivedVariables ?? [];
		const entries = new Map<string, DerivedEntry>();
		derived.forEach((variable, index) => {
			if (!entries.has(variable.id)) entries.set(variable.id, { variable, index });
		});
		const state = new Map<string, 0 | 1 | 2>();
		const order: DerivedEntry[] = [];
		const errors: Diagnostic[] = [];

		const visit = (identifier: string): void => {
			const entry = entries.get(identifier);
			if (entry === undefined) return;
			const current = state.get(identifier) ?? 0;
			if (current === 2) return;
			if (current === 1) {
				errors.push({
					code: 'dependency_cycle',
					path: `/derivedVariables/${entry.index}/expression`,
					message: `派生变量存在循环依赖：${identifier}`,
				});
				return;
			}
			state.set(identifier, 1);
			for (const reference of referencedVariables(entry.variable.expression)) {
				if (entries.has(reference)) visit(reference);
			}
			state.set(identifier, 2);
			order.push(entry);
		};

		for (const variable of derived) visit(variable.id);
		this.order = order;
		return errors;
	}

	private computeDerived(
		state: Readonly<Record<string, EvaluationValue>>,
		parameters: Readonly<Record<string, EvaluationValue>> = this.parameters,
	): {
		values: Record<string, EvaluationValue>;
		errors: Diagnostic[];
	} {
		const variables: Record<string, EvaluationValue> = { ...parameters, ...state };
		const computed: Record<string, EvaluationValue> = {};
		const errors: Diagnostic[] = [];
		for (const entry of this.order) {
			const result = evaluateExpression(
				entry.variable.expression,
				{ variables },
				{
					allowDt: false,
					path: ['derivedVariables', entry.index, 'expression'],
				},
			);
			if (!result.ok) {
				errors.push(result.diagnostic);
				continue;
			}
			variables[entry.variable.id] = result.value;
			computed[entry.variable.id] = result.value;
		}
		const ordered: Record<string, EvaluationValue> = {};
		for (const variable of this.document.derivedVariables ?? []) {
			if (Object.hasOwn(computed, variable.id)) ordered[variable.id] = computed[variable.id]!;
		}
		return { values: ordered, errors };
	}

	private sample(): HistorySample {
		return {
			stepIndex: this.stepIndex,
			time: this.time,
			parameters: cloneMap(this.parameters),
			state: cloneMap(this.state),
			derived: cloneMap(this.derived),
		};
	}

	private recordStepZero(): void {
		if (this.history.length === 0) this.history.push(this.sample());
	}

	private pushSample(): void {
		this.history.push(this.sample());
		if (this.history.length > MAX_HISTORY_SAMPLES) {
			this.history.splice(0, this.history.length - MAX_HISTORY_SAMPLES);
		}
	}

	private stepLimitReached(): boolean {
		const simulation = this.document.simulation;
		return simulation !== null && this.stepIndex >= simulation.maxSteps;
	}

	hasVariable(identifier: string): boolean {
		return (
			(this.document.parameters ?? []).some((parameter) => parameter.id === identifier) ||
			(this.document.derivedVariables ?? []).some((variable) => variable.id === identifier) ||
			(this.document.stateVariables ?? []).some((variable) => variable.id === identifier)
		);
	}

	getVariableValue(identifier: string): EvaluationValue | undefined {
		if (Object.hasOwn(this.derived, identifier)) return this.derived[identifier];
		if (Object.hasOwn(this.state, identifier)) return this.state[identifier];
		if (Object.hasOwn(this.parameters, identifier)) return this.parameters[identifier];
		return undefined;
	}

	project(
		overrides: Readonly<Record<string, EvaluationValue>> = {},
	): RuntimeProjection {
		const parameters = { ...this.parameters, ...overrides };
		const derived = this.computeDerived(this.state, parameters);
		return {
			parameters,
			state: cloneMap(this.state),
			derived: derived.values,
			errors: sortDiagnostics(derived.errors),
		};
	}

	private evaluateWithVariables(
		expression: unknown,
		variables: Readonly<Record<string, EvaluationValue>>,
	): ReturnType<typeof evaluateExpression> {
		return evaluateExpression(expression, { variables });
	}

	evaluateInProjection(
		expression: unknown,
		projection: RuntimeProjection,
	): ReturnType<typeof evaluateExpression> {
		return this.evaluateWithVariables(expression, {
			...projection.parameters,
			...projection.state,
			...projection.derived,
		});
	}

	evaluateOnSample(
		expression: unknown,
		sample: HistorySample,
	): ReturnType<typeof evaluateExpression> {
		return this.evaluateWithVariables(expression, {
			...sample.parameters,
			...sample.state,
			...sample.derived,
		});
	}

	evaluateCurrent(expression: unknown): ReturnType<typeof evaluateExpression> {
		return this.evaluateWithVariables(expression, {
			...this.parameters,
			...this.state,
			...this.derived,
		});
	}

	getOutput(): RuntimeOutput {
		return {
			schemaVersion: this.document.schemaVersion,
			engineVersion: this.document.engineVersion,
			status: this.status,
			stepIndex: this.stepIndex,
			time: this.time,
			parameters: cloneMap(this.parameters),
			state: cloneMap(this.state),
			derived: cloneMap(this.derived),
			errors:
				this.status === 'calculation_error' || this.status === 'unsupported_engine'
					? [...this.errors]
					: [],
		};
	}

	getHistory(): readonly HistorySample[] {
		return this.history.map((sample) => ({
			stepIndex: sample.stepIndex,
			time: sample.time,
			parameters: cloneMap(sample.parameters),
			state: cloneMap(sample.state),
			derived: cloneMap(sample.derived),
		}));
	}

	isPlaying(): boolean {
		return this.playing;
	}

	subscribe(listener: (output: RuntimeOutput) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private emit(): void {
		const output = this.getOutput();
		for (const listener of this.listeners) listener(output);
	}

	private rejected(diagnostic: Diagnostic): RuntimeCommandResult {
		return { accepted: false, output: this.getOutput(), errors: [diagnostic] };
	}

	setParameter(identifier: string, value: EvaluationValue): RuntimeCommandResult {
		if (this.status === 'unsupported_engine') {
			return this.rejected(this.unsupportedDiagnostic());
		}
		const parameters = this.document.parameters ?? [];
		const index = parameters.findIndex((parameter) => parameter.id === identifier);
		if (index < 0) {
			return this.rejected({
				code: 'unknown_parameter',
				path: '',
				message: `未声明的参数：${identifier}`,
			});
		}
		const parameter = parameters[index]!;
		const path = ['parameters', index];
		const invalid = parameterError(parameter, value, path);
		if (invalid !== null) {
			return { accepted: false, output: this.getOutput(), errors: [invalid] };
		}

		this.parameters[identifier] = value;
		const recalculated = this.computeDerived(this.state);
		this.derived = recalculated.values;
		if (recalculated.errors.length > 0) {
			this.pause();
			this.status = 'calculation_error';
			this.errors = sortDiagnostics(recalculated.errors);
			this.emit();
			return { accepted: true, output: this.getOutput(), errors: [...this.errors] };
		}

		this.errors = [];
		this.status = this.stepLimitReached() ? 'step_limit' : 'ok';
		this.recordStepZero();
		this.emit();
		return { accepted: true, output: this.getOutput(), errors: [] };
	}

	private advance(): { accepted: boolean; errors: Diagnostic[] } {
		if (this.status === 'unsupported_engine') {
			return { accepted: false, errors: [this.unsupportedDiagnostic()] };
		}
		if (this.status === 'calculation_error') {
			return { accepted: false, errors: [...this.errors] };
		}
		if (this.status === 'step_limit') {
			return { accepted: false, errors: [] };
		}
		const simulation = this.document.simulation;
		if (simulation === null) {
			return { accepted: false, errors: [] };
		}
		if (this.stepIndex >= simulation.maxSteps) {
			this.status = 'step_limit';
			return { accepted: false, errors: [] };
		}

		const variables: Record<string, EvaluationValue> = {
			...this.parameters,
			...this.state,
			...this.derived,
			dt: simulation.dt,
		};
		const candidateState: Record<string, EvaluationValue> = { ...this.state };
		const updateErrors: Diagnostic[] = [];
		for (const [index, stateVariable] of (this.document.stateVariables ?? []).entries()) {
			if (stateVariable.update === undefined) continue;
			const result = evaluateExpression(
				stateVariable.update,
				{ variables },
				{ allowDt: true, path: ['stateVariables', index, 'update'] },
			);
			if (!result.ok) {
				updateErrors.push(result.diagnostic);
				continue;
			}
			if (valueType(result.value) !== valueType(stateVariable.initial)) {
				updateErrors.push({
					code: 'state_update_type_mismatch',
					path: `/stateVariables/${index}/update`,
					message: '状态更新类型与初始类型不一致',
				});
				continue;
			}
			candidateState[stateVariable.id] = result.value;
		}
		if (updateErrors.length > 0) {
			this.status = 'calculation_error';
			this.errors = sortDiagnostics(updateErrors);
			return { accepted: false, errors: [...this.errors] };
		}

		const candidateDerived = this.computeDerived(candidateState);
		if (candidateDerived.errors.length > 0) {
			this.status = 'calculation_error';
			this.errors = sortDiagnostics(candidateDerived.errors);
			return { accepted: false, errors: [...this.errors] };
		}

		this.state = candidateState;
		this.derived = candidateDerived.values;
		this.stepIndex += 1;
		this.time = this.stepIndex * simulation.dt;
		this.errors = [];
		this.pushSample();
		this.status = this.stepIndex >= simulation.maxSteps ? 'step_limit' : 'ok';
		return { accepted: true, errors: [] };
	}

	step(): RuntimeCommandResult {
		const result = this.advance();
		if (result.accepted || this.status === 'calculation_error') this.emit();
		return { accepted: result.accepted, output: this.getOutput(), errors: result.errors };
	}

	reset(): RuntimeCommandResult {
		if (this.status === 'unsupported_engine') {
			return this.rejected(this.unsupportedDiagnostic());
		}
		this.pause();
		this.state = {};
		for (const stateVariable of this.document.stateVariables ?? []) {
			this.state[stateVariable.id] = stateVariable.initial;
		}
		this.stepIndex = 0;
		this.time = 0;
		this.history = [];
		const recalculated = this.computeDerived(this.state);
		this.derived = recalculated.values;
		if (recalculated.errors.length > 0) {
			this.status = 'calculation_error';
			this.errors = sortDiagnostics(recalculated.errors);
			this.emit();
			return { accepted: true, output: this.getOutput(), errors: [...this.errors] };
		}
		this.errors = [];
		this.status = 'ok';
		this.recordStepZero();
		this.emit();
		return { accepted: true, output: this.getOutput(), errors: [] };
	}

	play(): void {
		if (this.playing || this.status !== 'ok' || this.document.simulation === null) return;
		this.playing = true;
		this.emit();
		this.scheduleNextFrame();
	}

	pause(): void {
		const wasPlaying = this.playing;
		this.playing = false;
		if (this.frameHandle !== undefined) {
			this.scheduler.cancel(this.frameHandle);
			this.frameHandle = undefined;
		}
		if (wasPlaying) this.emit();
	}

	private scheduleNextFrame(): void {
		this.frameHandle = this.scheduler.schedule(() => this.runFrame());
	}

	private runFrame(): void {
		this.frameHandle = undefined;
		if (!this.playing) return;
		const start = this.now();
		let stepped = 0;
		while (this.playing && this.status === 'ok' && stepped < this.maxStepsPerFrame) {
			const result = this.advance();
			if (!result.accepted) {
				this.playing = false;
				break;
			}
			stepped += 1;
			if (this.status !== 'ok') break;
			if (this.now() - start >= FRAME_BUDGET_MS) break;
		}
		if (this.status !== 'ok') this.playing = false;
		this.emit();
		if (this.playing) this.scheduleNextFrame();
	}
}

export function createRuntime(
	document: ExplorationDocument,
	options?: RuntimeOptions,
): ExplorationRuntime {
	return new ExplorationRuntime(document, options);
}
