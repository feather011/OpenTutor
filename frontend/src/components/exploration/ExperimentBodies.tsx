/**
 * 受控组件体与注册表。
 *
 * 每个组件只读取 Runtime 输出或调用 `setParameter`；没有独立计算逻辑。
 */

import type { ReactNode } from 'react';

import { ExplorationBarChart, ExplorationLineChart, ExplorationScatterPlot } from '@/components/exploration/charts';
import { MarkdownLite } from '@/components/exploration/MarkdownLite';
import { expressionToText } from '@/runtime/exploration/expression-text';
import { decimalsForStep, formatDisplayValue } from '@/runtime/exploration/format';
import type { ExplorationRuntime, RuntimeOutput } from '@/runtime/exploration/simulation';
import type {
	BarChartComponent,
	Component,
	DerivedVariable,
	ExplorationDocument,
	FormulaComponent,
	LineChartComponent,
	NumericValueComponent,
	Parameter,
	ScatterPlotComponent,
	SelectComponent,
	SliderComponent,
	TableComponent,
	TextComponent,
	ToggleComponent,
} from '@/runtime/exploration/types';

function parameterFor(
	document: ExplorationDocument,
	identifier: string,
): Parameter | undefined {
	return (document.parameters ?? []).find((candidate) => candidate.id === identifier);
}

function BindingError({ identifier }: { identifier: string }) {
	return (
		<p data-testid="exploration-error" role="alert" className="text-sm text-destructive">
			未找到变量：{identifier}
		</p>
	);
}

function ParameterMissing({ identifier }: { identifier: string }) {
	return (
		<p data-testid="exploration-error" role="alert" className="text-sm text-destructive">
			未找到参数：{identifier}
		</p>
	);
}

export interface RenderProps {
	document: ExplorationDocument;
	runtime: ExplorationRuntime;
	output: RuntimeOutput;
	component: Component;
}

function ComponentTitle({ title }: { title: string | undefined }) {
	return title ? <h4 className="mb-2 text-sm font-medium">{title}</h4> : null;
}

function TextBody({ text, title }: { text: string; title: string | undefined }) {
	return (
		<>
			<ComponentTitle title={title} />
			<MarkdownLite text={text} />
		</>
	);
}

function NumericBody({
	component,
	runtime,
}: {
	component: NumericValueComponent;
	runtime: ExplorationRuntime;
}) {
	if (!runtime.hasVariable(component.variableId)) {
		return <BindingError identifier={component.variableId} />;
	}
	const value = runtime.getVariableValue(component.variableId);
	return (
		<>
			<ComponentTitle title={component.title} />
			<output aria-live="polite" className="block text-2xl font-semibold tabular-nums">
				{formatDisplayValue(value, component.precision, component.unit)}
			</output>
		</>
	);
}

function SliderBody({
	component,
	document,
	runtime,
	output,
}: {
	component: SliderComponent;
	document: ExplorationDocument;
	runtime: ExplorationRuntime;
	output: RuntimeOutput;
}) {
	const parameter = parameterFor(document, component.parameterId);
	if (parameter === undefined || parameter.type !== 'number') {
		return <ParameterMissing identifier={component.parameterId} />;
	}
	const value = output.parameters[component.parameterId];
	if (typeof value !== 'number') return <ParameterMissing identifier={component.parameterId} />;
	if (typeof parameter.min !== 'number' || typeof parameter.max !== 'number') {
		return (
			<p data-testid="exploration-error" role="alert" className="text-sm text-destructive">
				参数缺少 min/max：{component.parameterId}
			</p>
		);
	}
	const minimum = parameter.min;
	const maximum = parameter.max;
	const step = parameter.step;
	return (
		<div className="space-y-2">
			<div className="flex items-center justify-between text-sm">
				<span>{component.title ?? parameter.label}</span>
				<output className="tabular-nums">
					{formatDisplayValue(value, decimalsForStep(step), parameter.unit)}
				</output>
			</div>
			<input
				type="range"
				aria-label={component.title ?? parameter.label}
				min={minimum}
				max={maximum}
				step={step}
				value={value}
				onChange={(event) => runtime.setParameter(component.parameterId, Number(event.target.value))}
				className="w-full accent-primary"
			/>
		</div>
	);
}

function ToggleBody({
	component,
	document,
	runtime,
	output,
}: {
	component: ToggleComponent;
	document: ExplorationDocument;
	runtime: ExplorationRuntime;
	output: RuntimeOutput;
}) {
	const parameter = parameterFor(document, component.parameterId);
	if (parameter === undefined || parameter.type !== 'boolean') {
		return <ParameterMissing identifier={component.parameterId} />;
	}
	const checked = output.parameters[component.parameterId] === true;
	return (
		<label className="flex items-center gap-2 text-sm">
			<input
				type="checkbox"
				aria-label={component.title ?? parameter.label}
				checked={checked}
				onChange={(event) => runtime.setParameter(component.parameterId, event.target.checked)}
			/>
			<span>{component.title ?? parameter.label}</span>
		</label>
	);
}

function SelectBody({
	component,
	document,
	runtime,
	output,
}: {
	component: SelectComponent;
	document: ExplorationDocument;
	runtime: ExplorationRuntime;
	output: RuntimeOutput;
}) {
	const parameter = parameterFor(document, component.parameterId);
	if (parameter === undefined || parameter.type !== 'enum') {
		return <ParameterMissing identifier={component.parameterId} />;
	}
	const value = output.parameters[component.parameterId];
	return (
		<label className="flex flex-col gap-1 text-sm">
			<span>{component.title ?? parameter.label}</span>
			<select
				aria-label={component.title ?? parameter.label}
				className="rounded-md border bg-background px-2 py-1"
				value={typeof value === 'string' ? value : ''}
				onChange={(event) => runtime.setParameter(component.parameterId, event.target.value)}
			>
				{(parameter.options ?? []).map((option) => (
					<option key={option.value} value={option.value}>
						{option.label}
					</option>
				))}
			</select>
		</label>
	);
}

function FormulaBody({
	component,
	document,
}: {
	component: FormulaComponent;
	document: ExplorationDocument;
}) {
	const variable: DerivedVariable | undefined = (document.derivedVariables ?? []).find(
		(candidate) => candidate.id === component.variableId,
	);
	if (variable === undefined) return <BindingError identifier={component.variableId} />;
	return (
		<>
			<ComponentTitle title={component.title} />
			<code className="block rounded bg-muted px-2 py-1 font-mono text-sm">
				{variable.label} = {expressionToText(variable.expression)}
			</code>
		</>
	);
}

function TableBody({
	component,
	runtime,
}: {
	component: TableComponent;
	runtime: ExplorationRuntime;
}) {
	return (
		<>
			<ComponentTitle title={component.title} />
			<table className="w-full text-sm">
				{component.title ? <caption className="sr-only">{component.title}</caption> : null}
			<tbody>
				{component.rows.map((row, rowIndex) => {
					if (!runtime.hasVariable(row.variableId)) {
						return (
							<tr key={`${row.label}-${rowIndex}`}>
								<th scope="row" className="text-left font-normal">
									{row.label}
								</th>
								<td>
									<BindingError identifier={row.variableId} />
								</td>
							</tr>
						);
					}
					return (
						<tr key={`${row.label}-${rowIndex}`} className="border-t">
							<th scope="row" className="py-1 text-left font-normal text-muted-foreground">
								{row.label}
							</th>
							<td className="py-1 text-right tabular-nums">
								{formatDisplayValue(runtime.getVariableValue(row.variableId), row.precision)}
							</td>
						</tr>
					);
				})}
				</tbody>
			</table>
		</>
	);
}

export function UnknownComponent({ type }: { type: string }) {
	return (
		<p data-testid="exploration-component-error" role="alert" className="text-sm text-destructive">
			不支持的组件：{type}
		</p>
	);
}

export type BodyRenderer = (props: RenderProps) => ReactNode;

// eslint-disable-next-line react-refresh/only-export-components
export const EXPLORATION_COMPONENT_REGISTRY: Readonly<Record<string, BodyRenderer>> = {
	text: ({ component }) => (
		<TextBody
			text={(component as TextComponent).text}
			title={(component as TextComponent).title}
		/>
	),
	numeric_value: ({ component, runtime }) => (
		<NumericBody component={component as NumericValueComponent} runtime={runtime} />
	),
	slider: ({ component, document, runtime, output }) => (
		<SliderBody
			component={component as SliderComponent}
			document={document}
			runtime={runtime}
			output={output}
		/>
	),
	toggle: ({ component, document, runtime, output }) => (
		<ToggleBody
			component={component as ToggleComponent}
			document={document}
			runtime={runtime}
			output={output}
		/>
	),
	select: ({ component, document, runtime, output }) => (
		<SelectBody
			component={component as SelectComponent}
			document={document}
			runtime={runtime}
			output={output}
		/>
	),
	formula: ({ component, document }) => (
		<FormulaBody component={component as FormulaComponent} document={document} />
	),
	table: ({ component, runtime }) => (
		<TableBody component={component as TableComponent} runtime={runtime} />
	),
	line_chart: ({ component, document, runtime }) => (
		<ExplorationLineChart
			component={component as LineChartComponent}
			document={document}
			runtime={runtime}
		/>
	),
	scatter_plot: ({ component, document, runtime }) => (
		<ExplorationScatterPlot
			component={component as ScatterPlotComponent}
			document={document}
			runtime={runtime}
		/>
	),
	bar_chart: ({ component, document, runtime }) => (
		<ExplorationBarChart
			component={component as BarChartComponent}
			document={document}
			runtime={runtime}
		/>
	),
};

