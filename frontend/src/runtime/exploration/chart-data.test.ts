import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { buildBarData, buildChartData, yDomain } from './chart-data';
import { ExplorationRuntime } from './simulation';
import type {
	BarChartComponent,
	ExplorationDocument,
	LineChartComponent,
} from './types';
import { validateDocument, validateText } from './validator';

const FIXTURE_ROOT = fileURLToPath(new URL('../../../../fixtures/exploration/', import.meta.url));

function runtimeFromPath(path: string): ExplorationRuntime {
	const result = validateText(readFileSync(`${FIXTURE_ROOT}${path}`, 'utf8'));
	expect(result.valid, JSON.stringify(result.diagnostics)).toBe(true);
	return new ExplorationRuntime(result.document as unknown as ExplorationDocument);
}

function runtimeDocumentFromPath(path: string): ExplorationDocument {
	const result = validateText(readFileSync(`${FIXTURE_ROOT}${path}`, 'utf8'));
	return result.document as unknown as ExplorationDocument;
}

function runtimeFor(document: Record<string, unknown>): {
	runtime: ExplorationRuntime;
	document: ExplorationDocument;
} {
	const result = validateDocument(document);
	expect(result.valid, JSON.stringify(result.diagnostics)).toBe(true);
	const normalized = result.document as unknown as ExplorationDocument;
	return { runtime: new ExplorationRuntime(normalized), document: normalized };
}

function lineChart(overrides: Partial<LineChartComponent> = {}): LineChartComponent {
	return {
		id: 'chart',
		type: 'line_chart',
		span: 1,
		precision: 2,
		x: { kind: 'parameter', parameterId: 'x', samples: 3 },
		xLabel: 'x',
		yLabel: 'y',
		series: [{ label: 'y', expression: { type: 'variable', id: 'y' } }],
		...overrides,
	};
}

const simpleDocument = (): Record<string, unknown> => ({
	schemaVersion: 1,
	engineVersion: 1,
	metadata: { title: 'Chart' },
	parameters: [
		{ id: 'x', label: 'X', type: 'number', defaultValue: 0, min: -5, max: 5, step: 0.1 },
	],
	derivedVariables: [
		{
			id: 'y',
			label: 'Y',
			expression: {
				type: 'binary',
				op: 'mul',
				left: { type: 'variable', id: 'x' },
				right: { type: 'literal', value: 2 },
			},
		},
	],
	stateVariables: [],
	scenes: [{ id: 'main', components: [{ id: 'text', type: 'text', text: 'chart' }] }],
	simulation: null,
});

function expectCloseArray(actual: readonly number[], expected: readonly number[]): void {
	expect(actual).toHaveLength(expected.length);
	actual.forEach((value, index) => expect(value).toBeCloseTo(expected[index]!, 12));
}

describe('parameter sweep charts', () => {
	it('samples both endpoints and evaluates series in an isolated projection', () => {
		const { runtime, document } = runtimeFor(simpleDocument());
		const data = buildChartData(document, runtime, lineChart());
		expect(data.errors).toEqual([]);
		expect(data.xValues).toEqual([-5, 0, 5]);
		expectCloseArray(data.series[0]?.values ?? [], [-10, 0, 10]);
		expect(runtime.getOutput().parameters.x).toBe(0);
	});

	it('recomputes derived variables for each sample', () => {
		const document = simpleDocument();
		const { runtime } = runtimeFor(document);
		runtime.setParameter('x', 4);
		const data = buildChartData(document as unknown as ExplorationDocument, runtime, lineChart());
		expectCloseArray(data.series[0]?.values ?? [], [-10, 0, 10]);
		expect(runtime.getOutput().parameters.x).toBe(4);
	});

	it('reports evaluation errors and returns no points', () => {
		const { runtime, document } = runtimeFor(simpleDocument());
		const data = buildChartData(
			document,
			runtime,
			lineChart({
				series: [
					{
						label: 'bad',
						expression: {
							type: 'binary',
							op: 'div',
							left: { type: 'literal', value: 1 },
							right: { type: 'literal', value: 0 },
						},
					},
				],
			}),
		);
		expect(data.xValues).toEqual([]);
		expect(data.errors[0]?.code).toBe('division_by_zero');
	});
});

describe('step history charts', () => {
	const stepChart: LineChartComponent = {
		id: 'history',
		type: 'line_chart',
		span: 1,
		precision: 3,
		x: { kind: 'step', window: 500 },
		xLabel: 'step',
		yLabel: 'value',
		series: [
			{ label: 'position', expression: { type: 'variable', id: 'position' } },
			{ label: 'velocity', expression: { type: 'variable', id: 'velocity' } },
		],
	};

	it('uses each HistorySample snapshot and ignores later parameter changes', () => {
		const runtime = runtimeFromPath('documents/physics-projectile.json');
		runtime.step();
		runtime.step();
		const document = runtimeDocumentFromPath('documents/physics-projectile.json');
		const before = buildChartData(document, runtime, stepChart);
		runtime.setParameter('gravity', 3.6);
		const after = buildChartData(document, runtime, stepChart);
		expect(before.errors).toEqual([]);
		expect(after).toEqual(before);
		expect(after.xValues).toEqual([0, 1, 2]);
		expectCloseArray(after.series[0]?.values ?? [], [0, 0, 0.098]);
		expectCloseArray(after.series[1]?.values ?? [], [0, 0.98, 1.96]);
	});

	it('reports simulation_missing for a step chart without a simulation', () => {
		const { runtime, document } = runtimeFor(simpleDocument());
		const data = buildChartData(document, runtime, {
			...stepChart,
			x: { kind: 'step', window: 10 },
		});
		expect(data.errors[0]?.code).toBe('simulation_missing');
	});

	it('reports the runtime error when step 0 could not be recorded', () => {
		const document = {
			...simpleDocument(),
			parameters: [
				{ id: 'x', label: 'X', type: 'number', defaultValue: 0, min: 0, max: 5, step: 1 },
			],
			derivedVariables: [
				{
					id: 'd',
					label: 'D',
					expression: {
						type: 'binary',
						op: 'div',
						left: { type: 'literal', value: 1 },
						right: { type: 'variable', id: 'x' },
					},
				},
			],
			stateVariables: [
				{
					id: 's',
					label: 'S',
					initial: 0,
					update: { type: 'variable', id: 's' },
				},
			],
			simulation: { dt: 1, maxSteps: 10 },
		};
		const { runtime, document: normalized } = runtimeFor(document);
		expect(runtime.getHistory()).toHaveLength(0);
		const data = buildChartData(normalized, runtime, {
			id: 'history',
			type: 'line_chart',
			span: 1,
			precision: 2,
			x: { kind: 'step', window: 10 },
			xLabel: 'step',
			yLabel: 'd',
			series: [{ label: 'd', expression: { type: 'variable', id: 'd' } }],
		});
		expect(data.xValues).toEqual([]);
		expect(data.errors[0]?.code).toBe('division_by_zero');
	});

	it('limits the window to the most recent samples', () => {
		const runtime = runtimeFromPath('documents/physics-projectile.json');
		runtime.step();
		runtime.step();
		const data = buildChartData(runtimeDocumentFromPath('documents/physics-projectile.json'), runtime, {
			...stepChart,
			x: { kind: 'step', window: 2 },
		});
		expect(data.xValues).toEqual([1, 2]);
	});
});

describe('bar charts', () => {
	it('evaluates bars in the current runtime context', () => {
		const { runtime } = runtimeFor(simpleDocument());
		runtime.setParameter('x', 3);
		const component: BarChartComponent = {
			id: 'bars',
			type: 'bar_chart',
			span: 1,
			precision: 1,
			yLabel: 'value',
			bars: [
				{ label: 'double', expression: { type: 'variable', id: 'y' } },
				{ label: 'x', expression: { type: 'variable', id: 'x' } },
			],
		};
		const data = buildBarData(runtime, component);
		expect(data.labels).toEqual(['double', 'x']);
		expect(data.values).toEqual([6, 3]);
		expect(data.errors).toEqual([]);
	});

	it('reports errors and returns no bars', () => {
		const { runtime } = runtimeFor(simpleDocument());
		const component: BarChartComponent = {
			id: 'bars',
			type: 'bar_chart',
			span: 1,
			precision: 1,
			yLabel: 'value',
			bars: [
				{
					label: 'bad',
					expression: {
						type: 'binary',
						op: 'div',
						left: { type: 'literal', value: 1 },
						right: { type: 'literal', value: 0 },
					},
				},
			],
		};
		const data = buildBarData(runtime, component);
		expect(data.values).toEqual([]);
		expect(data.errors[0]?.code).toBe('division_by_zero');
	});
});

describe('y domain', () => {
	it('pads a zero range', () => {
		expect(yDomain([2, 2])).toEqual([1.8, 2.2]);
		expect(yDomain([0, 0])).toEqual([-0.1, 0.1]);
	});

	it('includes zero for bars', () => {
		expect(yDomain([2, 4], true)).toEqual([0, 4]);
		expect(yDomain([-2, -4], true)).toEqual([-4, 0]);
	});

	it('falls back to a unit domain without values', () => {
		expect(yDomain([])).toEqual([0, 1]);
	});
});
