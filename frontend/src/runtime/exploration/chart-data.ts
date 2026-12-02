/**
 * 图表数据构建（纯函数，不渲染 SVG）。
 *
 * - 参数扫描：通过 Runtime 的隔离投影逐点重算派生变量，不修改用户参数/状态。
 * - 步数历史：逐条使用 HistorySample 自己的 parameters/state/derived 求值。
 * - 柱状图：在当前 Runtime 上下文求值。
 * 任一点或系列失败时返回错误且不产生任何点。
 */

import { sortDiagnostics, type Diagnostic } from './diagnostics';
import type { ExplorationRuntime, HistorySample } from './simulation';
import type {
	BarChartComponent,
	ExplorationDocument,
	LineChartComponent,
	ScatterPlotComponent,
} from './types';

export interface ChartSeriesData {
	readonly label: string;
	readonly values: number[];
}

export interface ChartData {
	readonly xValues: number[];
	readonly series: ChartSeriesData[];
	readonly xLabel: string;
	readonly yLabel: string;
	readonly precision: number;
	readonly errors: Diagnostic[];
}

export interface BarData {
	readonly labels: string[];
	readonly values: number[];
	readonly yLabel: string;
	readonly precision: number;
	readonly errors: Diagnostic[];
}

function typeError(): Diagnostic {
	return { code: 'type_mismatch', path: '', message: '图表表达式必须是数字' };
}

export function buildChartData(
	document: ExplorationDocument,
	runtime: ExplorationRuntime,
	component: LineChartComponent | ScatterPlotComponent,
): ChartData {
	const base: ChartData = {
		xValues: [],
		series: [],
		xLabel: component.xLabel,
		yLabel: component.yLabel,
		precision: component.precision,
		errors: [],
	};
	const axis = component.x;
	if (axis.kind === 'parameter') {
		const parameter = (document.parameters ?? []).find(
			(candidate) => candidate.id === axis.parameterId,
		);
		if (
			parameter === undefined ||
			parameter.type !== 'number' ||
			typeof parameter.min !== 'number' ||
			typeof parameter.max !== 'number' ||
			parameter.min >= parameter.max
		) {
			return {
				...base,
				errors: [
					{
						code: 'invalid_chart_sampling',
						path: '/x',
						message: '扫描参数需要有限的 min < max',
					},
				],
			};
		}
		const samples = axis.samples;
		const xValues = Array.from({ length: samples }, (_, index) =>
			samples === 1
				? parameter.min!
				: parameter.min! + ((parameter.max! - parameter.min!) * index) / (samples - 1),
		);
		const seriesValues = component.series.map(() => [] as number[]);
		for (const x of xValues) {
			const projection = runtime.project({ [axis.parameterId]: x });
			if (projection.errors.length > 0) {
				return { ...base, errors: sortDiagnostics(projection.errors) };
			}
			for (const [seriesIndex, entry] of component.series.entries()) {
				const result = runtime.evaluateInProjection(entry.expression, projection);
				if (!result.ok) return { ...base, errors: [result.diagnostic] };
				if (typeof result.value !== 'number') return { ...base, errors: [typeError()] };
				seriesValues[seriesIndex]!.push(result.value);
			}
		}
		return {
			...base,
			xValues,
			series: component.series.map((entry, index) => ({
				label: entry.label,
				values: seriesValues[index]!,
			})),
		};
	}

	if (document.simulation === null) {
		return {
			...base,
			errors: [
				{
					code: 'simulation_missing',
					path: '/x',
					message: '按步数采样需要 simulation',
				},
			],
		};
	}
	const window = axis.window;
	const history = runtime.getHistory().slice(-window);
	if (history.length === 0) {
		const runtimeErrors = runtime.getOutput().errors;
		return runtimeErrors.length > 0 ? { ...base, errors: [...runtimeErrors] } : base;
	}
	const seriesValues = component.series.map(() => [] as number[]);
	for (const sample of history) {
		for (const [seriesIndex, entry] of component.series.entries()) {
			const result = runtime.evaluateOnSample(entry.expression, sample);
			if (!result.ok) return { ...base, errors: [result.diagnostic] };
			if (typeof result.value !== 'number') return { ...base, errors: [typeError()] };
			seriesValues[seriesIndex]!.push(result.value);
		}
	}
	return {
		...base,
		xValues: history.map((sample: HistorySample) => sample.stepIndex),
		series: component.series.map((entry, index) => ({
			label: entry.label,
			values: seriesValues[index]!,
		})),
	};
}

export function buildBarData(
	runtime: ExplorationRuntime,
	component: BarChartComponent,
): BarData {
	const labels: string[] = [];
	const values: number[] = [];
	for (const bar of component.bars) {
		const result = runtime.evaluateCurrent(bar.expression);
		if (!result.ok) {
			return {
				labels: [],
				values: [],
				yLabel: component.yLabel,
				precision: component.precision,
				errors: [result.diagnostic],
			};
		}
		if (typeof result.value !== 'number') {
			return {
				labels: [],
				values: [],
				yLabel: component.yLabel,
				precision: component.precision,
				errors: [typeError()],
			};
		}
		labels.push(bar.label);
		values.push(result.value);
	}
	return { labels, values, yLabel: component.yLabel, precision: component.precision, errors: [] };
}

export function yDomain(values: readonly number[], includeZero = false): [number, number] {
	const finite = values.filter((value) => Number.isFinite(value));
	if (finite.length === 0) return [0, 1];
	let minimum = Math.min(...finite);
	let maximum = Math.max(...finite);
	if (includeZero) {
		minimum = Math.min(minimum, 0);
		maximum = Math.max(maximum, 0);
	}
	if (minimum === maximum) {
		const padding = Math.max(Math.abs(minimum), 1) * 0.1;
		return [minimum - padding, maximum + padding];
	}
	return [minimum, maximum];
}
