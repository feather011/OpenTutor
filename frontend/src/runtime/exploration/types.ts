/**
 * 探索文档 v1/v2 的 TypeScript 类型契约（归一化后的文档）。
 *
 * 运行期以共享 JSON Schema 与语义校验器为准；这些类型只服务调用方与静态检查。
 */

export type VariableType = 'number' | 'boolean' | 'enum';

export interface Source {
	label: string;
	url?: string;
	note?: string;
}

export interface Metadata {
	title: string;
	summary: string;
	domain: string;
	assumptions: string[];
	limitations: string[];
	sourceStatus: 'none' | 'template' | 'user' | 'ai_unverified';
	sources: Source[];
}

export interface ParameterOption {
	value: string;
	label: string;
}

export interface ParameterPreset {
	id: string;
	label: string;
	description?: string;
	values: Record<string, number | boolean | string>;
}

export interface YAxis {
	domain: 'auto' | 'fixed';
	min?: number;
	max?: number;
}

export interface Parameter {
	id: string;
	label: string;
	type: VariableType;
	defaultValue: number | boolean | string;
	min?: number;
	max?: number;
	step?: number;
	unit: string;
	description?: string;
	options?: ParameterOption[];
}

export interface LiteralExpression {
	type: 'literal';
	value: number | boolean | string;
}

export interface VariableExpression {
	type: 'variable';
	id: string;
}

export interface UnaryExpression {
	type: 'unary';
	op: 'neg' | 'not';
	operand: Expression;
}

export type BinaryOperator =
	| 'add'
	| 'sub'
	| 'mul'
	| 'div'
	| 'pow'
	| 'lt'
	| 'lte'
	| 'gt'
	| 'gte'
	| 'eq'
	| 'neq'
	| 'and'
	| 'or';

export interface BinaryExpression {
	type: 'binary';
	op: BinaryOperator;
	left: Expression;
	right: Expression;
}

export type FunctionName =
	| 'abs'
	| 'min'
	| 'max'
	| 'sqrt'
	| 'exp'
	| 'ln'
	| 'log10'
	| 'sin'
	| 'cos'
	| 'tan'
	| 'clamp';

export interface CallExpression {
	type: 'call';
	name: FunctionName;
	args: Expression[];
}

export interface ConditionalExpression {
	type: 'conditional';
	condition: Expression;
	then: Expression;
	else: Expression;
}

export type Expression =
	| LiteralExpression
	| VariableExpression
	| UnaryExpression
	| BinaryExpression
	| CallExpression
	| ConditionalExpression;

export interface DerivedVariable {
	id: string;
	label: string;
	unit: string;
	description?: string;
	expression: Expression;
}

export interface StateVariable {
	id: string;
	label: string;
	unit: string;
	description?: string;
	initial: number | boolean;
	update?: Expression;
}

export interface StackLayout {
	type: 'stack';
}

export interface GridLayout {
	type: 'grid';
	columns: number;
	gap: number;
}

export type Layout = StackLayout | GridLayout;

interface ComponentBase {
	id: string;
	title?: string;
	span: number;
}

export interface TextComponent extends ComponentBase {
	type: 'text';
	text: string;
}

export interface NumericValueComponent extends ComponentBase {
	type: 'numeric_value';
	variableId: string;
	precision: number;
	unit: string;
}

export interface SliderComponent extends ComponentBase {
	type: 'slider';
	parameterId: string;
}

export interface ToggleComponent extends ComponentBase {
	type: 'toggle';
	parameterId: string;
}

export interface SelectComponent extends ComponentBase {
	type: 'select';
	parameterId: string;
}

export interface FormulaComponent extends ComponentBase {
	type: 'formula';
	variableId: string;
}

export interface TableRow {
	label: string;
	variableId: string;
	precision: number;
}

export interface TableComponent extends ComponentBase {
	type: 'table';
	rows: TableRow[];
}

export interface ChartAxisParameter {
	kind: 'parameter';
	parameterId: string;
	samples: number;
}

export interface ChartAxisStep {
	kind: 'step';
	window: number;
}

export type ChartAxis = ChartAxisParameter | ChartAxisStep;

export interface ChartSeries {
	label: string;
	expression: Expression;
}

export interface LineChartComponent extends ComponentBase {
	type: 'line_chart';
	precision: number;
	y?: YAxis;
	cases?: string[];
	x: ChartAxis;
	xLabel: string;
	yLabel: string;
	series: ChartSeries[];
}

export interface ScatterPlotComponent extends ComponentBase {
	type: 'scatter_plot';
	precision: number;
	y?: YAxis;
	cases?: string[];
	x: ChartAxis;
	xLabel: string;
	yLabel: string;
	series: ChartSeries[];
}

export interface BarSeries {
	label: string;
	expression: Expression;
}

export interface BarChartComponent extends ComponentBase {
	type: 'bar_chart';
	precision: number;
	y?: YAxis;
	yLabel: string;
	bars: BarSeries[];
}

export type Component =
	| TextComponent
	| NumericValueComponent
	| SliderComponent
	| ToggleComponent
	| SelectComponent
	| FormulaComponent
	| TableComponent
	| LineChartComponent
	| ScatterPlotComponent
	| BarChartComponent;

export interface Scene {
	id: string;
	title?: string;
	layout: Layout;
	components: Component[];
}

export interface Simulation {
	dt: number;
	maxSteps: number;
}

export interface ExplorationDocument {
	schemaVersion: number;
	engineVersion: number;
	metadata: Metadata;
	parameterPresets?: ParameterPreset[];
	parameters: Parameter[];
	derivedVariables: DerivedVariable[];
	stateVariables: StateVariable[];
	scenes: Scene[];
	simulation: Simulation | null;
}
