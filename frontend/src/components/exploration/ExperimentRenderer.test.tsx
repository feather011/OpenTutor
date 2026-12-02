// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ExperimentRenderer } from '@/components/exploration/ExperimentRenderer';
import { ExplorationRuntime } from '@/runtime/exploration/simulation';
import type { ExplorationDocument } from '@/runtime/exploration/types';
import { validateDocument } from '@/runtime/exploration/validator';

function fixture(): Record<string, unknown> {
	return {
		schemaVersion: 1,
		engineVersion: 1,
		metadata: { title: '渲染器夹具' },
		parameters: [
			{ id: 'x', label: 'X', type: 'number', defaultValue: 1, min: 0, max: 10, step: 1 },
			{ id: 'flag', label: 'Flag', type: 'boolean', defaultValue: true },
			{
				id: 'mode',
				label: 'Mode',
				type: 'enum',
				defaultValue: 'a',
				options: [
					{ value: 'a', label: '选项 A' },
					{ value: 'b', label: '选项 B' },
				],
			},
		],
		derivedVariables: [
			{
				id: 'd',
				label: 'D',
				expression: {
					type: 'binary',
					op: 'mul',
					left: { type: 'variable', id: 'x' },
					right: { type: 'literal', value: 2 },
				},
			},
		],
		stateVariables: [{ id: 's', label: 'S', initial: 0 }],
		scenes: [
			{
				id: 'main',
				title: '主场景',
				layout: { type: 'grid', columns: 2, gap: 12 },
				components: [
					{ id: 'text', type: 'text', text: '说明 **重点**' },
					{ id: 'numeric', type: 'numeric_value', variableId: 'd', precision: 2, unit: '' },
					{ id: 'slider', type: 'slider', parameterId: 'x', title: 'X 滑块' },
					{ id: 'toggle', type: 'toggle', parameterId: 'flag', title: '开关' },
					{ id: 'select', type: 'select', parameterId: 'mode', title: '模式' },
					{ id: 'formula', type: 'formula', variableId: 'd', title: '公式' },
					{
						id: 'table',
						type: 'table',
						rows: [{ label: 'D', variableId: 'd', precision: 1 }],
					},
					{
						id: 'line',
						type: 'line_chart',
						span: 2,
						x: { kind: 'parameter', parameterId: 'x', samples: 3 },
						xLabel: 'x',
						yLabel: 'd',
						series: [{ label: 'D', expression: { type: 'variable', id: 'd' } }],
					},
					{
						id: 'scatter',
						type: 'scatter_plot',
						x: { kind: 'parameter', parameterId: 'x', samples: 3 },
						xLabel: 'x',
						yLabel: 'd',
						series: [{ label: 'D', expression: { type: 'variable', id: 'd' } }],
					},
					{
						id: 'bar',
						type: 'bar_chart',
						bars: [{ label: 'D', expression: { type: 'variable', id: 'd' } }],
					},
				],
			},
		],
		simulation: null,
	};
}

function setup(document: Record<string, unknown> = fixture()) {
	const result = validateDocument(document);
	expect(result.valid, JSON.stringify(result.diagnostics)).toBe(true);
	const normalized = result.document as unknown as ExplorationDocument;
	const runtime = new ExplorationRuntime(normalized);
	const view = render(<ExperimentRenderer document={normalized} runtime={runtime} />);
	return { document: normalized, runtime, ...view };
}

afterEach(() => {
	cleanup();
});

describe('ExperimentRenderer', () => {
	it('renders all declared component types through the registry', () => {
		const { container } = setup();
		expect(screen.getByText('重点').tagName).toBe('STRONG');
		expect(
			within(container.querySelector('[data-component-id="numeric"]') as HTMLElement).getByText('2.00'),
		).toBeTruthy();
		expect(screen.getByRole('slider', { name: 'X 滑块' })).toBeTruthy();
		expect(screen.getByRole('checkbox', { name: '开关' })).toBeTruthy();
		expect(screen.getByRole('combobox', { name: '模式' })).toBeTruthy();
		expect(screen.getByText('D = (x × 2)')).toBeTruthy();
		expect(
			within(container.querySelector('[data-component-id="table"]') as HTMLElement).getByRole(
				'rowheader',
				{ name: 'D' },
			),
		).toBeTruthy();
		expect(screen.getAllByRole('img')).toHaveLength(3);
	});

	it('drives parameter changes through the runtime', () => {
		const { runtime, container } = setup();
		fireEvent.change(screen.getByRole('slider', { name: 'X 滑块' }), {
			target: { value: '3' },
		});
		expect(runtime.getOutput().parameters.x).toBe(3);
		expect(
			within(container.querySelector('[data-component-id="numeric"]') as HTMLElement).getByText('6.00'),
		).toBeTruthy();
		expect(
			within(container.querySelector('[data-component-id="table"]') as HTMLElement).getByText('6.0'),
		).toBeTruthy();
	});

	it('updates toggle and select parameters', () => {
		const { runtime } = setup();
		fireEvent.click(screen.getByRole('checkbox', { name: '开关' }));
		expect(runtime.getOutput().parameters.flag).toBe(false);
		fireEvent.change(screen.getByRole('combobox', { name: '模式' }), {
			target: { value: 'b' },
		});
		expect(runtime.getOutput().parameters.mode).toBe('b');
	});

	it('uses grid layout and component spans', () => {
		const { container } = setup();
		const grid = container.querySelector('[data-layout="grid"]') as HTMLElement;
		expect(grid.dataset.columns).toBe('2');
		expect(grid.dataset.gap).toBe('12');
		const line = container.querySelector('[data-component-id="line"]') as HTMLElement;
		expect(line.dataset.span).toBe('2');
	});

	it('renders line, scatter and bar geometry', () => {
		const { container } = setup();
		expect(container.querySelector('[data-component-id="line"] polyline')).toBeTruthy();
		expect(container.querySelector('[data-component-id="scatter"] circle')).toBeTruthy();
		expect(container.querySelector('[data-component-id="bar"] rect')).toBeTruthy();
	});

	it('distinguishes up to eight chart series without relying on color alone', () => {
		const document = fixture();
		(document.scenes as Array<Record<string, unknown>>)[0]!.components = [
			{
				id: 'line',
				type: 'line_chart',
				x: { kind: 'parameter', parameterId: 'x', samples: 3 },
				xLabel: 'x',
				yLabel: 'd',
				series: Array.from({ length: 8 }, (_, index) => ({
					label: `S${index}`,
					expression: { type: 'variable', id: 'd' },
				})),
			},
			{
				id: 'scatter',
				type: 'scatter_plot',
				x: { kind: 'parameter', parameterId: 'x', samples: 3 },
				xLabel: 'x',
				yLabel: 'd',
				series: Array.from({ length: 8 }, (_, index) => ({
					label: `S${index}`,
					expression: { type: 'variable', id: 'd' },
				})),
			},
		];
		const { container } = setup(document);
		const lines = [...container.querySelectorAll('[data-component-id="line"] svg[role="img"] polyline')];
		const dashes = new Set(lines.map((line) => line.getAttribute('stroke-dasharray')));
		expect(lines).toHaveLength(8);
		expect(dashes.size).toBe(8);
		const scatter = container.querySelector('[data-component-id="scatter"] svg[role="img"]');
		const shapes = new Set([...(scatter?.children ?? [])].map((child) => child.tagName));
		expect(shapes.has('circle')).toBe(true);
		expect(shapes.has('polygon')).toBe(true);
		expect(shapes.has('rect')).toBe(true);
	});

	it('provides accessible chart summaries and tables', () => {
		const { container } = setup();
		const line = container.querySelector('[data-component-id="line"]') as HTMLElement;
		expect(within(line).getByText(/图表共 3 个点/)).toBeTruthy();
		const bar = container.querySelector('[data-component-id="bar"]') as HTMLElement;
		expect(within(bar).getByRole('table')).toBeTruthy();
		expect(within(bar).getByRole('rowheader', { name: 'D' })).toBeTruthy();
	});

	it('renders negative bars and includes zero in the domain', () => {
		const document = fixture();
		(document.scenes as Array<Record<string, unknown>>)[0]!.layout = { type: 'stack' };
		(document.scenes as Array<Record<string, unknown>>)[0]!.components = [
			{
				id: 'bars',
				type: 'bar_chart',
				precision: 1,
				yLabel: 'value',
				bars: [
					{ label: 'negative', expression: { type: 'literal', value: -2 } },
					{ label: 'positive', expression: { type: 'literal', value: 3 } },
				],
			},
		];
		const { container } = setup(document);
		const layout = container.querySelector('[data-layout="stack"]') as HTMLElement;
		expect(layout.dataset.columns).toBeUndefined();
		expect(container.querySelectorAll('[data-component-id="bars"] rect')).toHaveLength(2);
		expect(within(container).getByRole('cell', { name: '-2.0' })).toBeTruthy();
	});

	it('shows an error for an unknown component type instead of rendering it', () => {
		const document = fixture();
		(document.scenes as Array<Record<string, unknown>>)[0]!.components = [
			{ id: 'bad', type: 'panel' },
		];
		const result = validateDocument(document);
		const normalized = (result.document ?? document) as unknown as ExplorationDocument;
		const runtime = new ExplorationRuntime(normalized);
		render(<ExperimentRenderer document={normalized} runtime={runtime} />);
		expect(screen.getByTestId('exploration-component-error').textContent).toContain('panel');
	});

	it('does not invent slider bounds for an invalid document', () => {
		const document = fixture();
		const parameters = document.parameters as Array<Record<string, unknown>>;
		delete parameters[0]!.min;
		delete parameters[0]!.max;
		(document.scenes as Array<Record<string, unknown>>)[0]!.components = [
			{ id: 'slider', type: 'slider', parameterId: 'x' },
		];
		const normalized = document as unknown as ExplorationDocument;
		const runtime = new ExplorationRuntime(normalized);
		render(<ExperimentRenderer document={normalized} runtime={runtime} />);
		expect(screen.getByTestId('exploration-error').textContent).toContain('min/max');
		expect(screen.queryByRole('slider')).toBeNull();
	});

	it('does not silently clamp an out-of-range span', () => {
		const document = fixture();
		const scene = (document.scenes as Array<Record<string, unknown>>)[0]!;
		scene.components = [{ id: 'wide', type: 'text', text: 'wide', span: 3 }];
		const normalized = document as unknown as ExplorationDocument;
		const runtime = new ExplorationRuntime(normalized);
		const { container } = render(
			<ExperimentRenderer document={normalized} runtime={runtime} />,
		);
		expect(
			(container.querySelector('[data-component-id="wide"]') as HTMLElement).dataset.span,
		).toBe('3');
	});

	it('shows a binding error for an undeclared variable', () => {
		const document = fixture();
		(document.scenes as Array<Record<string, unknown>>)[0]!.components = [
			{ id: 'bad', type: 'numeric_value', variableId: 'missing', precision: 2, unit: '' },
		];
		const result = validateDocument(document);
		const normalized = (result.document ?? document) as unknown as ExplorationDocument;
		const runtime = new ExplorationRuntime(normalized);
		render(<ExperimentRenderer document={normalized} runtime={runtime} />);
		expect(screen.getByTestId('exploration-error').textContent).toContain('missing');
	});

	it('shows chart errors without fabricating geometry', () => {
		const document = fixture();
		(document.scenes as Array<Record<string, unknown>>)[0]!.components = [
			{
				id: 'bad',
				type: 'bar_chart',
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
			},
		];
		const result = validateDocument(document);
		const normalized = (result.document ?? document) as unknown as ExplorationDocument;
		const runtime = new ExplorationRuntime(normalized);
		const { container } = render(
			<ExperimentRenderer document={normalized} runtime={runtime} />,
		);
		expect(within(container).getByRole('alert').textContent).toContain('division_by_zero');
		expect(container.querySelector('rect')).toBeNull();
	});

	it('shows the runtime calculation error banner', () => {
		const document = fixture();
		(document.parameters as Array<Record<string, unknown>>)[0]!.defaultValue = 0;
		(document.derivedVariables as Array<Record<string, unknown>>)[0]!.expression = {
			type: 'binary',
			op: 'div',
			left: { type: 'literal', value: 1 },
			right: { type: 'variable', id: 'x' },
		};
		const { runtime } = setup(document);
		expect(runtime.getOutput().status).toBe('calculation_error');
		expect(screen.getByText('计算错误')).toBeTruthy();
		expect(screen.getAllByText(/division_by_zero/).length).toBeGreaterThan(0);
	});

	it('does not mutate runtime state when rendering charts', () => {
		const { runtime } = setup();
		expect(runtime.getOutput().parameters.x).toBe(1);
		expect(runtime.getOutput().derived.d).toBe(2);
	});
});
