/**
 * 受控 SVG 图表。无图表库、无动画、无远程资源。
 *
 * 数据来自 chart-data（Runtime 投影 / HistorySample 快照）；组件只负责几何与可访问性。
 */

import {
	buildBarData,
	buildChartData,
	yDomain,
	type BarData,
	type ChartData,
} from '@/runtime/exploration/chart-data';
import type { Diagnostic } from '@/runtime/exploration/diagnostics';
import { formatDisplayValue } from '@/runtime/exploration/format';
import type { ExplorationRuntime } from '@/runtime/exploration/simulation';
import type { BarChartComponent, ExplorationDocument, LineChartComponent, ScatterPlotComponent } from '@/runtime/exploration/types';

const WIDTH = 480;
const HEIGHT = 280;
const MARGIN = { left: 56, right: 16, top: 16, bottom: 42 };

const SERIES_COLORS = [
	'var(--chart-2)',
	'var(--chart-3)',
	'var(--chart-4)',
	'var(--chart-5)',
	'var(--chart-1)',
];
const SERIES_DASHES = ['', '6 4', '2 3', '8 3 2 3', '1 4', '10 2 2 2', '12 4', '4 2 1 2'];

function scale(value: number, min: number, max: number, from: number, to: number): number {
	if (min === max) return (from + to) / 2;
	return from + ((value - min) / (max - min)) * (to - from);
}

function ticks(min: number, max: number, count = 5): number[] {
	if (min === max) return [min];
	return Array.from({ length: count }, (_, index) => min + ((max - min) * index) / (count - 1));
}

function paddedX(values: readonly number[]): [number, number] {
	if (values.length === 0) return [0, 1];
	const minimum = Math.min(...values);
	const maximum = Math.max(...values);
	if (minimum !== maximum) return [minimum, maximum];
	const padding = Math.max(Math.abs(minimum), 1) * 0.1;
	return [minimum - padding, maximum + padding];
}

interface Range {
	min: number;
	max: number;
}

function plotRect() {
	return {
		left: MARGIN.left,
		right: WIDTH - MARGIN.right,
		top: MARGIN.top,
		bottom: HEIGHT - MARGIN.bottom,
	};
}

function SeriesMarker({
	index,
	x,
	y,
}: {
	index: number;
	x: number;
	y: number;
}) {
	const size = 4;
	const shape = index % 8;
	if (shape === 1) return <rect x={x - size} y={y - size} width={size * 2} height={size * 2} fill={SERIES_COLORS[index % SERIES_COLORS.length]} />;
	if (shape === 2) return <polygon points={`${x},${y - size - 1} ${x - size},${y + size} ${x + size},${y + size}`} fill={SERIES_COLORS[index % SERIES_COLORS.length]} />;
	if (shape === 3) return <polygon points={`${x},${y - size - 1} ${x + size + 1},${y} ${x},${y + size + 1} ${x - size - 1},${y}`} fill={SERIES_COLORS[index % SERIES_COLORS.length]} />;
	if (shape === 4) return <path d={`M ${x - size} ${y} H ${x + size} M ${x} ${y - size} V ${y + size}`} stroke={SERIES_COLORS[index % SERIES_COLORS.length]} strokeWidth="2" />;
	if (shape === 5) return <path d={`M ${x - size} ${y - size} L ${x + size} ${y + size} M ${x + size} ${y - size} L ${x - size} ${y + size}`} stroke={SERIES_COLORS[index % SERIES_COLORS.length]} strokeWidth="2" />;
	if (shape === 6) return <rect x={x - size} y={y - size} width={size * 2} height={size * 2} transform={`rotate(45 ${x} ${y})`} fill={SERIES_COLORS[index % SERIES_COLORS.length]} />;
	if (shape === 7) return <polygon points={`${x},${y - size - 1} ${x + size},${y + size} ${x - size},${y + size}`} fill="none" stroke={SERIES_COLORS[index % SERIES_COLORS.length]} strokeWidth="2" />;
	return <circle cx={x} cy={y} r={size} fill={SERIES_COLORS[index % SERIES_COLORS.length]} />;
}

function ChartError({ title, errors }: { title: string | undefined; errors: readonly Diagnostic[] }) {
	return (
		<figure className="space-y-2">
			{title ? <figcaption className="text-sm font-medium">{title}</figcaption> : null}
			<p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
				图表无法计算：{errors.map((error) => error.code).join('、')}
			</p>
		</figure>
	);
}

function EmptyChart({ title }: { title: string | undefined }) {
	return (
		<figure className="space-y-2">
			{title ? <figcaption className="text-sm font-medium">{title}</figcaption> : null}
			<p className="text-sm text-muted-foreground">暂无数据</p>
		</figure>
	);
}

function Legend({ labels, markers }: { labels: readonly string[]; markers: boolean }) {
	return (
		<ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
			{labels.map((label, index) => (
				<li key={`${label}-${index}`} className="flex items-center gap-1.5">
					<svg aria-hidden="true" width="24" height="10" viewBox="0 0 24 10">
						{markers ? (
							<SeriesMarker index={index} x={12} y={5} />
						) : (
							<line
								x1="0"
								y1="5"
								x2="24"
								y2="5"
								stroke={SERIES_COLORS[index % SERIES_COLORS.length]}
								strokeWidth="2"
								strokeDasharray={SERIES_DASHES[index % SERIES_DASHES.length]}
							/>
						)}
					</svg>
					<span>{label}</span>
				</li>
			))}
		</ul>
	);
}

function summaryOf(data: ChartData): string {
	const parts = data.series.map((series) => {
		const first = series.values[0];
		const last = series.values[series.values.length - 1];
		return `${series.label}：${formatDisplayValue(first, data.precision)} → ${formatDisplayValue(last, data.precision)}`;
	});
	return `图表共 ${data.xValues.length} 个点。${parts.join('；')}`;
}

interface CartesianProps {
	document: ExplorationDocument;
	runtime: ExplorationRuntime;
	component: LineChartComponent | ScatterPlotComponent;
	scatter: boolean;
}

function Axes({
	xRange,
	yRange,
	xPrecision,
	precision,
	xLabel,
	yLabel,
	showXTicks = true,
}: {
	xRange: Range;
	yRange: Range;
	xPrecision: number;
	precision: number;
	xLabel: string;
	yLabel: string;
	showXTicks?: boolean;
}) {
	const { left, right, top, bottom } = plotRect();
	return (
		<>
			<line x1={left} y1={bottom} x2={right} y2={bottom} stroke="var(--border)" />
			<line x1={left} y1={top} x2={left} y2={bottom} stroke="var(--border)" />
			{ticks(yRange.min, yRange.max).map((value) => {
				const y = scale(value, yRange.min, yRange.max, bottom, top);
				return (
					<g key={`y-${value}`}>
						<line x1={left - 4} y1={y} x2={left} y2={y} stroke="var(--border)" />
						<text x={left - 8} y={y + 3} textAnchor="end" fontSize="10" fill="var(--muted-foreground)">
							{formatDisplayValue(value, precision)}
						</text>
					</g>
				);
			})}
			{(showXTicks ? ticks(xRange.min, xRange.max) : []).map((value) => {
				const x = scale(value, xRange.min, xRange.max, left, right);
				return (
					<g key={`x-${value}`}>
						<line x1={x} y1={bottom} x2={x} y2={bottom + 4} stroke="var(--border)" />
						<text x={x} y={bottom + 16} textAnchor="middle" fontSize="10" fill="var(--muted-foreground)">
							{formatDisplayValue(value, xPrecision)}
						</text>
					</g>
				);
			})}
			<text x={(left + right) / 2} y={HEIGHT - 6} textAnchor="middle" fontSize="11" fill="var(--muted-foreground)">
				{xLabel}
			</text>
			<text x={12} y={(top + bottom) / 2} textAnchor="middle" fontSize="11" fill="var(--muted-foreground)" transform={`rotate(-90 12 ${(top + bottom) / 2})`}>
				{yLabel}
			</text>
		</>
	);
}

function CartesianChart({ document, runtime, component, scatter }: CartesianProps) {
	const data = buildChartData(document, runtime, component);
	if (data.errors.length > 0) return <ChartError title={component.title} errors={data.errors} />;
	if (data.xValues.length === 0) return <EmptyChart title={component.title} />;
	const allValues = data.series.flatMap((series) => series.values);
	const [xMin, xMax] = paddedX(data.xValues);
	const [yMin, yMax] = yDomain(allValues);
	const { left, right, top, bottom } = plotRect();
	const xPrecision = data.xValues.every(Number.isInteger) ? 0 : data.precision;
	const label = `${component.title ?? (scatter ? '散点图' : '折线图')}：${data.series.map((series) => series.label).join('、')}`;

	return (
		<figure className="space-y-2">
			{component.title ? <figcaption className="text-sm font-medium">{component.title}</figcaption> : null}
			<svg
				viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
				role="img"
				aria-label={label}
				className="h-auto w-full"
			>
				<Axes
					xRange={{ min: xMin, max: xMax }}
					yRange={{ min: yMin, max: yMax }}
					xPrecision={xPrecision}
					precision={data.precision}
					xLabel={data.xLabel}
					yLabel={data.yLabel}
				/>
				{scatter
					? data.series.map((series, seriesIndex) =>
							series.values.map((value, index) => (
								<SeriesMarker
									key={`${seriesIndex}-${index}`}
									index={seriesIndex}
									x={scale(data.xValues[index]!, xMin, xMax, left, right)}
									y={scale(value, yMin, yMax, bottom, top)}
								/>
							)),
						)
					: data.series.map((series, seriesIndex) => (
							<polyline
								key={`${series.label}-${seriesIndex}`}
								fill="none"
								stroke={SERIES_COLORS[seriesIndex % SERIES_COLORS.length]}
								strokeWidth="2"
								strokeDasharray={SERIES_DASHES[seriesIndex % SERIES_DASHES.length]}
								points={series.values
									.map(
										(value, index) =>
											`${scale(data.xValues[index]!, xMin, xMax, left, right)},${scale(value, yMin, yMax, bottom, top)}`,
									)
									.join(' ')}
							/>
						))}
			</svg>
			<Legend labels={data.series.map((series) => series.label)} markers={scatter} />
			<p className="sr-only">{summaryOf(data)}</p>
		</figure>
	);
}

export function ExplorationLineChart(props: {
	document: ExplorationDocument;
	runtime: ExplorationRuntime;
	component: LineChartComponent;
}) {
	return <CartesianChart {...props} scatter={false} />;
}

export function ExplorationScatterPlot(props: {
	document: ExplorationDocument;
	runtime: ExplorationRuntime;
	component: ScatterPlotComponent;
}) {
	return <CartesianChart {...props} scatter />;
}

function BarSummary({ data }: { data: BarData }) {
	return (
		<table className="sr-only">
			<caption>{data.yLabel || '柱状图数据'}</caption>
			<thead>
				<tr>
					<th scope="col">类别</th>
					<th scope="col">数值</th>
				</tr>
			</thead>
			<tbody>
				{data.labels.map((label, index) => (
					<tr key={`${label}-${index}`}>
						<th scope="row">{label}</th>
						<td>{formatDisplayValue(data.values[index], data.precision)}</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

export function ExplorationBarChart(props: {
	document: ExplorationDocument;
	runtime: ExplorationRuntime;
	component: BarChartComponent;
}) {
	const { component, runtime } = props;
	const data = buildBarData(runtime, component);
	if (data.errors.length > 0) return <ChartError title={component.title} errors={data.errors} />;
	if (data.values.length === 0) return <EmptyChart title={component.title} />;
	const [yMin, yMax] = yDomain(data.values, true);
	const { left, right, top, bottom } = plotRect();
	const zero = scale(0, yMin, yMax, bottom, top);
	const band = (right - left) / data.values.length;
	const barWidth = band * 0.6;
	return (
		<figure className="space-y-2">
			{component.title ? <figcaption className="text-sm font-medium">{component.title}</figcaption> : null}
			<svg
				viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
				role="img"
				aria-label={`${component.title ?? '柱状图'}：${data.labels.join('、')}`}
				className="h-auto w-full"
			>
				<Axes
					xRange={{ min: 0, max: Math.max(data.values.length - 1, 1) }}
					yRange={{ min: yMin, max: yMax }}
					xPrecision={0}
					precision={data.precision}
					xLabel=""
					yLabel={data.yLabel}
					showXTicks={false}
				/>
				<line
					x1={left}
					y1={zero}
					x2={right}
					y2={zero}
					stroke="var(--muted-foreground)"
					strokeWidth="1"
				/>
				{data.values.map((value, index) => {
					const x = left + band * index + (band - barWidth) / 2;
					const y = scale(value, yMin, yMax, bottom, top);
					const height = Math.abs(zero - y);
					return (
						<g key={`${data.labels[index]}-${index}`}>
							<rect
								x={x}
								y={Math.min(y, zero)}
								width={barWidth}
								height={height}
								fill={SERIES_COLORS[index % SERIES_COLORS.length]}
							/>
							<text
								x={x + barWidth / 2}
								y={value >= 0 ? y - 4 : y + 12}
								textAnchor="middle"
								fontSize="10"
								fill="var(--muted-foreground)"
							>
								{formatDisplayValue(value, data.precision)}
							</text>
							<text
								x={x + barWidth / 2}
								y={bottom + 16}
								textAnchor="middle"
								fontSize="10"
								fill="var(--muted-foreground)"
							>
								{data.labels[index]}
							</text>
						</g>
					);
				})}
			</svg>
			<BarSummary data={data} />
		</figure>
	);
}
