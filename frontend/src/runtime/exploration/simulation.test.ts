/**
 * Simulation Runtime：共享 simulation golden vectors + 原子性/历史/错误恢复/调度用例。
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import type { EvaluationValue } from './evaluator';
import { SUPPORTED_ENGINE_VERSION, SUPPORTED_SCHEMA_VERSION } from './limits';
import {
	ExplorationRuntime,
	type FrameScheduler,
	type HistorySample,
	type RuntimeOptions,
	type RuntimeOutput,
} from './simulation';
import type { ExplorationDocument } from './types';
import { validateDocument, validateText } from './validator';

const FIXTURE_ROOT = fileURLToPath(new URL('../../../../fixtures/exploration/', import.meta.url));
const GOLDEN = JSON.parse(readFileSync(`${FIXTURE_ROOT}golden-vectors.json`, 'utf8')) as Record<
	string,
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	any
>;

type JsonObject = Record<string, unknown>;

function closeEnough(actual: number, expected: number): boolean {
	const difference = Math.abs(actual - expected);
	return (
		difference <= 1e-9 || difference <= 1e-9 * Math.max(Math.abs(actual), Math.abs(expected), 1)
	);
}

function expectMap(actual: Record<string, EvaluationValue>, expected: Record<string, number>) {
	for (const [key, value] of Object.entries(expected)) {
		expect(typeof actual[key]).toBe('number');
		expect(closeEnough(actual[key] as number, value)).toBe(true);
	}
}

function runtimeFor(document: unknown, options?: RuntimeOptions): ExplorationRuntime {
	const result = validateDocument(document as JsonObject);
	expect(result.valid, JSON.stringify(result.diagnostics)).toBe(true);
	return new ExplorationRuntime(result.document as unknown as ExplorationDocument, options);
}

function runtimeFromPath(relativePath: string, options?: RuntimeOptions): ExplorationRuntime {
	const text = readFileSync(`${FIXTURE_ROOT}${relativePath}`, 'utf8');
	const result = validateText(text);
	expect(result.valid, JSON.stringify(result.diagnostics)).toBe(true);
	return new ExplorationRuntime(result.document as unknown as ExplorationDocument, options);
}

function expectHistorySample(sample: HistorySample, expected: JsonObject) {
	if (expected.stepIndex !== undefined) expect(sample.stepIndex).toBe(expected.stepIndex);
	if (expected.time !== undefined) {
		expect(closeEnough(sample.time, expected.time as number)).toBe(true);
	}
	if (expected.parameters !== undefined) {
		expectMap(sample.parameters, expected.parameters as Record<string, number>);
	}
	if (expected.state !== undefined) {
		expectMap(sample.state, expected.state as Record<string, number>);
	}
	if (expected.derived !== undefined) {
		expectMap(sample.derived, expected.derived as Record<string, number>);
	}
}

function applyOperation(runtime: ExplorationRuntime, operation: JsonObject) {
	const kind = operation.kind;
	if (kind === 'step') {
		const count = typeof operation.count === 'number' ? operation.count : 1;
		for (let index = 0; index < count; index += 1) runtime.step();
		return;
	}
	if (kind === 'setParameter') {
		runtime.setParameter(String(operation.id), operation.value as EvaluationValue);
		return;
	}
	if (kind === 'reset') {
		runtime.reset();
		return;
	}
	throw new Error(`unknown operation ${String(kind)}`);
}

function expectOutput(
	output: RuntimeOutput,
	expected: JsonObject,
	historyLength: number,
) {
	if (expected.status !== undefined) expect(output.status).toBe(expected.status);
	if (expected.stepIndex !== undefined) expect(output.stepIndex).toBe(expected.stepIndex);
	if (expected.time !== undefined) {
		expect(closeEnough(output.time, expected.time as number)).toBe(true);
	}
	if (expected.parameters !== undefined) {
		expectMap(output.parameters, expected.parameters as Record<string, number>);
	}
	if (expected.state !== undefined) expectMap(output.state, expected.state as Record<string, number>);
	if (expected.derived !== undefined) {
		expectMap(output.derived, expected.derived as Record<string, number>);
	}
	if (expected.historyLength !== undefined) {
		expect(historyLength).toBe(expected.historyLength);
	}
	if (expected.errors !== undefined) {
		expect(output.errors.map((error) => error.code)).toEqual(
			(expected.errors as Array<{ code: string }>).map((error) => error.code),
		);
	}
}

describe('golden simulation vectors', () => {
	it('fixture versions match the runtime', () => {
		expect(GOLDEN.schemaVersion).toBe(SUPPORTED_SCHEMA_VERSION);
		expect(GOLDEN.engineVersion).toBe(SUPPORTED_ENGINE_VERSION);
		expect(GOLDEN.fixtureVersion).toBe(3);
	});

	it.each(GOLDEN.simulations as JsonObject[])('$name', (testCase) => {
		const runtime =
			testCase.path !== undefined
				? runtimeFromPath(String(testCase.path))
				: runtimeFor(testCase.document);
		if (testCase.initialExpect !== undefined) {
			expectOutput(
				runtime.getOutput(),
				testCase.initialExpect as JsonObject,
				runtime.getHistory().length,
			);
		}
		const operations = testCase.operations as JsonObject[];
		for (const [index, operation] of operations.entries()) {
			applyOperation(runtime, operation);
			for (const check of (testCase.operationChecks as JsonObject[]) ?? []) {
				if (check.after === index + 1) {
					expectOutput(runtime.getOutput(), check, runtime.getHistory().length);
				}
			}
		}
		const output = runtime.getOutput();
		const expected = testCase.expect as JsonObject;
		expectOutput(output, expected, runtime.getHistory().length);
		if (expected.historyLength !== undefined) {
			expect(runtime.getHistory()).toHaveLength(expected.historyLength as number);
		}
		for (const expectedSample of (expected.history as JsonObject[]) ?? []) {
			const stepIndex = expectedSample.stepIndex as number;
			const sample = runtime
				.getHistory()
				.find((entry) => entry.stepIndex === stepIndex) as HistorySample;
			expectHistorySample(sample, expectedSample);
		}
	});
});

class ManualScheduler implements FrameScheduler {
	private queue: Array<{ id: number; callback: () => void }> = [];
	private nextId = 1;

	schedule(callback: () => void): unknown {
		const id = this.nextId;
		this.nextId += 1;
		this.queue.push({ id, callback });
		return id;
	}

	cancel(handle: unknown): void {
		this.queue = this.queue.filter((item) => item.id !== handle);
	}

	runNext(): void {
		const item = this.queue.shift();
		item?.callback();
	}

	get pending(): number {
		return this.queue.length;
	}
}

function dependentDocument(): JsonObject {
	return {
		schemaVersion: 1,
		engineVersion: 1,
		metadata: { title: 'Dependencies' },
		parameters: [
			{ id: 'p', label: 'P', type: 'number', defaultValue: 2, min: 0, max: 10, step: 1 },
		],
		derivedVariables: [
			{
				id: 'b',
				label: 'B',
				expression: {
					type: 'binary',
					op: 'add',
					left: { type: 'variable', id: 'a' },
					right: { type: 'literal', value: 1 },
				},
			},
			{
				id: 'a',
				label: 'A',
				expression: {
					type: 'binary',
					op: 'mul',
					left: { type: 'variable', id: 'p' },
					right: { type: 'literal', value: 2 },
				},
			},
		],
		stateVariables: [],
		scenes: [
			{
				id: 'main',
				components: [
					{ id: 'text', type: 'text', text: 'deps' },
					{ id: 'out', type: 'numeric_value', variableId: 'b' },
				],
			},
		],
		simulation: null,
	};
}

function numericParameterDocument(defaultValue: number, max = 10): JsonObject {
	return {
		schemaVersion: 1,
		engineVersion: 1,
		metadata: { title: 'Parameter failure' },
		parameters: [
			{ id: 'p', label: 'P', type: 'number', defaultValue, min: 0, max, step: 0.1 },
		],
		derivedVariables: [
			{
				id: 'd',
				label: 'D',
				expression: {
					type: 'binary',
					op: 'div',
					left: { type: 'literal', value: 1 },
					right: { type: 'variable', id: 'p' },
				},
			},
		],
		stateVariables: [{ id: 'x', label: 'X', initial: 0 }],
		scenes: [
			{ id: 'main', components: [{ id: 'out', type: 'numeric_value', variableId: 'd' }] },
		],
		simulation: { dt: 1, maxSteps: 10 },
	};
}

describe('initialization and derived dependencies', () => {
	it('computes derived variables in dependency order', () => {
		const runtime = runtimeFor(dependentDocument());
		expectMap(runtime.getOutput().derived, { a: 4, b: 5 });
	});

	it('records a complete step-0 sample', () => {
		const runtime = runtimeFromPath('documents/physics-projectile.json');
		const history = runtime.getHistory();
		expect(history).toHaveLength(1);
		expect(history[0]).toMatchObject({ stepIndex: 0, time: 0 });
		expectMap(history[0]?.parameters ?? {}, { gravity: 9.8 });
		expectMap(history[0]?.state ?? {}, { position: 0, velocity: 0 });
		expectMap(history[0]?.derived ?? {}, { speed: 0 });
	});

	it('does not execute when the engine version is unsupported', () => {
		const text = readFileSync(`${FIXTURE_ROOT}documents/physics-projectile.json`, 'utf8');
		const document = JSON.parse(text) as JsonObject;
		document.engineVersion = 2;
		const unsupported = new ExplorationRuntime(document as unknown as ExplorationDocument);
		expect(unsupported.getOutput().status).toBe('unsupported_engine');
		expect(unsupported.getOutput().errors[0]?.code).toBe('unsupported_engine_version');
		const result = unsupported.step();
		expect(result.accepted).toBe(false);
		expect(unsupported.getHistory()).toHaveLength(0);
	});
});

describe('parameter updates', () => {
	it('rejects invalid values without touching output or history', () => {
		const runtime = runtimeFromPath('documents/physics-projectile.json');
		runtime.step();
		const before = runtime.getOutput();
		const historyBefore = runtime.getHistory();

		const outOfRange = runtime.setParameter('gravity', 100);
		expect(outOfRange.accepted).toBe(false);
		expect(outOfRange.errors[0]?.code).toBe('invalid_parameter_value');
		const unknown = runtime.setParameter('missing', 1);
		expect(unknown.accepted).toBe(false);
		expect(unknown.errors[0]?.code).toBe('unknown_parameter');

		expect(runtime.getOutput()).toEqual(before);
		expect(runtime.getHistory()).toEqual(historyBefore);
	});

	it('validates boolean and enum parameter values', () => {
		const runtime = runtimeFor({
			schemaVersion: 1,
			engineVersion: 1,
			metadata: { title: 'Types' },
			parameters: [
				{ id: 'flag', label: 'Flag', type: 'boolean', defaultValue: true },
				{
					id: 'mode',
					label: 'Mode',
					type: 'enum',
					defaultValue: 'a',
					options: [
						{ value: 'a', label: 'A' },
						{ value: 'b', label: 'B' },
					],
				},
			],
			derivedVariables: [],
			stateVariables: [],
			scenes: [{ id: 'main', components: [{ id: 'text', type: 'text', text: 'types' }] }],
			simulation: null,
		});
		expect(runtime.setParameter('flag', false).accepted).toBe(true);
		expect(runtime.setParameter('mode', 'b').accepted).toBe(true);
		expect(runtime.setParameter('flag', 1).errors[0]?.code).toBe('invalid_parameter_value');
		expect(runtime.setParameter('mode', 'c').errors[0]?.code).toBe('invalid_parameter_value');
		expect(runtime.getOutput().parameters).toEqual({ flag: false, mode: 'b' });
	});

	it('keeps history unchanged and applies the new parameter to later steps', () => {
		const runtime = runtimeFromPath('documents/physics-projectile.json');
		runtime.step();
		runtime.step();
		const historyBefore = runtime.getHistory();
		const result = runtime.setParameter('gravity', 3.6);
		expect(result.accepted).toBe(true);
		expect(runtime.getHistory()).toEqual(historyBefore);
		expect(runtime.getOutput().parameters.gravity).toBe(3.6);
		runtime.step();
		expectMap(runtime.getOutput().state, { position: 0.294, velocity: 2.32 });
	});

	it('retains a valid parameter whose derived recomputation fails', () => {
		const runtime = runtimeFor(numericParameterDocument(1));
		const before = runtime.getOutput();
		const result = runtime.setParameter('p', 0);
		expect(result.accepted).toBe(true);
		expect(runtime.getOutput().status).toBe('calculation_error');
		expect(runtime.getOutput().parameters.p).toBe(0);
		expect(runtime.getOutput().stepIndex).toBe(before.stepIndex);
		expect(runtime.getHistory()).toHaveLength(before.stepIndex + 1);
		expect(result.errors[0]?.code).toBe('division_by_zero');

		const recovered = runtime.setParameter('p', 2);
		expect(recovered.accepted).toBe(true);
		expect(runtime.getOutput().status).toBe('ok');
		expect(runtime.getHistory()).toHaveLength(1);
	});
});

describe('atomic stepping', () => {
	it('does not commit state, step or history when an update fails', () => {
		const runtime = runtimeFor({
			...numericParameterDocument(1),
			derivedVariables: [],
			parameters: [
				{ id: 'denominator', label: 'D', type: 'number', defaultValue: 1, min: 0, max: 10 },
			],
			stateVariables: [
				{
					id: 'x',
					label: 'X',
					initial: 0,
					update: {
						type: 'binary',
						op: 'add',
						left: { type: 'variable', id: 'x' },
						right: {
							type: 'binary',
							op: 'div',
							left: { type: 'literal', value: 1 },
							right: { type: 'variable', id: 'denominator' },
						},
					},
				},
			],
			scenes: [{ id: 'main', components: [{ id: 'out', type: 'numeric_value', variableId: 'x' }] }],
		});
		runtime.setParameter('denominator', 0);
		const beforeOutput = runtime.getOutput();
		const beforeHistory = runtime.getHistory();
		const result = runtime.step();
		expect(result.accepted).toBe(false);
		expect(runtime.getOutput().status).toBe('calculation_error');
		expect(result.errors[0]?.code).toBe('division_by_zero');
		expect(runtime.getOutput().state).toEqual(beforeOutput.state);
		expect(runtime.getOutput().stepIndex).toBe(beforeOutput.stepIndex);
		expect(runtime.getHistory()).toEqual(beforeHistory);
	});

	it('rolls back a step when post-step derived computation fails', () => {
		const runtime = runtimeFor({
			...numericParameterDocument(1),
			parameters: [
				{ id: 'offset', label: 'O', type: 'number', defaultValue: 1, min: 0, max: 5 },
			],
			derivedVariables: [
				{
					id: 'd',
					label: 'D',
					expression: {
						type: 'binary',
						op: 'div',
						left: { type: 'literal', value: 1 },
						right: {
							type: 'binary',
							op: 'sub',
							left: { type: 'variable', id: 'x' },
							right: { type: 'variable', id: 'offset' },
						},
					},
				},
			],
			stateVariables: [
				{
					id: 'x',
					label: 'X',
					initial: 0,
					update: {
						type: 'binary',
						op: 'add',
						left: { type: 'variable', id: 'x' },
						right: { type: 'literal', value: 1 },
					},
				},
			],
		});
		const before = runtime.getOutput();
		const result = runtime.step();
		expect(result.accepted).toBe(false);
		expect(runtime.getOutput().status).toBe('calculation_error');
		expect(runtime.getOutput().state).toEqual(before.state);
		expect(runtime.getOutput().derived).toEqual(before.derived);
		expect(runtime.getHistory()).toHaveLength(1);
	});

	it('stops at maxSteps and blocks further steps until reset', () => {
		const runtime = runtimeFor({
			...numericParameterDocument(1),
			derivedVariables: [],
			stateVariables: [
				{
					id: 'x',
					label: 'X',
					initial: 0,
					update: {
						type: 'binary',
						op: 'add',
						left: { type: 'variable', id: 'x' },
						right: { type: 'literal', value: 1 },
					},
				},
			],
			simulation: { dt: 0.5, maxSteps: 2 },
			scenes: [{ id: 'main', components: [{ id: 'out', type: 'numeric_value', variableId: 'x' }] }],
		});
		runtime.step();
		runtime.step();
		expect(runtime.getOutput().status).toBe('step_limit');
		const blocked = runtime.step();
		expect(blocked.accepted).toBe(false);
		expect(runtime.getOutput().stepIndex).toBe(2);
		const changed = runtime.setParameter('p', 1);
		expect(changed.accepted).toBe(true);
		expect(runtime.getOutput().status).toBe('step_limit');
		runtime.reset();
		expect(runtime.getOutput().status).toBe('ok');
	});

	it('keeps at most 500 history samples', () => {
		const runtime = runtimeFor({
			...numericParameterDocument(1),
			derivedVariables: [],
			parameters: [],
			stateVariables: [
				{
					id: 'x',
					label: 'X',
					initial: 0,
					update: {
						type: 'binary',
						op: 'add',
						left: { type: 'variable', id: 'x' },
						right: { type: 'literal', value: 1 },
					},
				},
			],
			simulation: { dt: 1, maxSteps: 600 },
			scenes: [{ id: 'main', components: [{ id: 'out', type: 'numeric_value', variableId: 'x' }] }],
		});
		for (let index = 0; index < 501; index += 1) runtime.step();
		const history = runtime.getHistory();
		expect(history).toHaveLength(500);
		expect(history[0]?.stepIndex).toBe(2);
		expect(history[499]?.stepIndex).toBe(501);
	});
});

describe('play scheduling', () => {
	it('runs at most maxStepsPerFrame steps per frame and stops on pause', () => {
		const scheduler = new ManualScheduler();
		const runtime = runtimeFor(
			{
				...numericParameterDocument(1),
				derivedVariables: [],
				parameters: [],
				stateVariables: [
					{
						id: 'x',
						label: 'X',
						initial: 0,
						update: {
							type: 'binary',
							op: 'add',
							left: { type: 'variable', id: 'x' },
							right: { type: 'literal', value: 1 },
						},
					},
				],
				simulation: { dt: 1, maxSteps: 1000 },
				scenes: [
					{ id: 'main', components: [{ id: 'out', type: 'numeric_value', variableId: 'x' }] },
				],
			},
			{ scheduler, maxStepsPerFrame: 3, now: () => 0 },
		);
		runtime.play();
		scheduler.runNext();
		expect(runtime.getOutput().stepIndex).toBe(3);
		expect(runtime.isPlaying()).toBe(true);
		scheduler.runNext();
		expect(runtime.getOutput().stepIndex).toBe(6);
		runtime.pause();
		expect(runtime.isPlaying()).toBe(false);
		expect(scheduler.pending).toBe(0);
	});

	it('does not play while in calculation_error', () => {
		const scheduler = new ManualScheduler();
		const runtime = runtimeFor(
			{
				...numericParameterDocument(1),
				derivedVariables: [],
				parameters: [],
				stateVariables: [
					{
						id: 'x',
						label: 'X',
						initial: 0,
						update: { type: 'binary', op: 'div', left: { type: 'literal', value: 1 }, right: { type: 'literal', value: 0 } },
					},
				],
				scenes: [
					{ id: 'main', components: [{ id: 'out', type: 'numeric_value', variableId: 'x' }] },
				],
			},
			{ scheduler, now: () => 0 },
		);
		runtime.step();
		expect(runtime.getOutput().status).toBe('calculation_error');
		runtime.play();
		expect(runtime.isPlaying()).toBe(false);
		expect(scheduler.pending).toBe(0);
	});

	it('stops playing when a step is rejected', () => {
		const scheduler = new ManualScheduler();
		const runtime = runtimeFor(
			{
				...numericParameterDocument(1),
				derivedVariables: [],
				parameters: [
					{ id: 'denominator', label: 'D', type: 'number', defaultValue: 1, min: 0, max: 10 },
				],
				stateVariables: [
					{
						id: 'x',
						label: 'X',
						initial: 0,
						update: {
							type: 'binary',
							op: 'div',
							left: { type: 'literal', value: 1 },
							right: { type: 'variable', id: 'denominator' },
						},
					},
				],
				scenes: [
					{ id: 'main', components: [{ id: 'out', type: 'numeric_value', variableId: 'x' }] },
				],
			},
			{ scheduler, maxStepsPerFrame: 3, now: () => 0 },
		);
		runtime.setParameter('denominator', 0);
		runtime.play();
		scheduler.runNext();
		expect(runtime.getOutput().status).toBe('calculation_error');
		expect(runtime.isPlaying()).toBe(false);
		expect(scheduler.pending).toBe(0);
	});
});

describe('recovery', () => {
	it('reset clears a calculation error and rebuilds step 0', () => {
		const runtime = runtimeFor({
			...numericParameterDocument(1),
			parameters: [
				{ id: 'offset', label: 'O', type: 'number', defaultValue: 1, min: 0, max: 5 },
			],
			derivedVariables: [
				{
					id: 'd',
					label: 'D',
					expression: {
						type: 'binary',
						op: 'div',
						left: { type: 'literal', value: 1 },
						right: {
							type: 'binary',
							op: 'sub',
							left: { type: 'variable', id: 'x' },
							right: { type: 'variable', id: 'offset' },
						},
					},
				},
			],
			stateVariables: [
				{
					id: 'x',
					label: 'X',
					initial: 0,
					update: {
						type: 'binary',
						op: 'add',
						left: { type: 'variable', id: 'x' },
						right: { type: 'literal', value: 1 },
					},
				},
			],
		});
		runtime.step();
		expect(runtime.getOutput().status).toBe('calculation_error');
		runtime.reset();
		expect(runtime.getOutput().status).toBe('ok');
		expect(runtime.getOutput().stepIndex).toBe(0);
		expect(runtime.getHistory()).toHaveLength(1);
		expectMap(runtime.getOutput().state, { x: 0 });
	});
});

describe('determinism and immutability', () => {
	it('same document and operations produce identical output and history', () => {
		const build = () => {
			const runtime = runtimeFromPath('documents/physics-projectile.json');
			runtime.step();
			runtime.setParameter('gravity', 3.6);
			runtime.step();
			return runtime;
		};
		const left = build();
		const right = build();
		expect(left.getOutput()).toEqual(right.getOutput());
		expect(left.getHistory()).toEqual(right.getHistory());
	});

	it('returns copies so callers cannot mutate runtime state', () => {
		const runtime = runtimeFromPath('documents/physics-projectile.json');
		const output = runtime.getOutput() as unknown as {
			parameters: Record<string, EvaluationValue>;
			state: Record<string, EvaluationValue>;
		};
		output.parameters.gravity = 0;
		output.state.position = 999;
		const history = runtime.getHistory() as unknown as Array<{
			state: Record<string, EvaluationValue>;
		}>;
		history[0]!.state.position = 999;
		expect(runtime.getOutput().parameters.gravity).toBe(9.8);
		expect(runtime.getOutput().state.position).toBe(0);
		expect(runtime.getHistory()[0]?.state.position).toBe(0);
	});

	it('does not step a document without a simulation', () => {
		const runtime = runtimeFromPath('documents/mathematics-quadratic.json');
		const before = runtime.getOutput();
		const result = runtime.step();
		expect(result.accepted).toBe(false);
		expect(result.errors).toEqual([]);
		expect(runtime.getOutput()).toEqual(before);
		expect(runtime.getHistory()).toHaveLength(1);
	});
});
