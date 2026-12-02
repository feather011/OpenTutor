"""探索文档 v1/v2 的 Python 类型契约。

这些 TypedDict 描述**归一化后的文档**。字段类型直接对应
`docs/architecture/interactive-exploration-lab-phase1-contract.md` 的 Schema v1；
运行期仍以共享 JSON Schema 与语义校验器为准，类型只服务静态检查与调用方。
"""

from __future__ import annotations

from typing import Literal, NotRequired, TypedDict

__all__ = [
    "BarChartComponent",
    "BarSeries",
    "BinaryExpression",
    "CallExpression",
    "ChartAxis",
    "ChartSeries",
    "ConditionalExpression",
    "DerivedVariable",
    "ExplorationDocument",
    "FormulaComponent",
    "GridLayout",
    "Layout",
    "LineChartComponent",
    "LiteralExpression",
    "Metadata",
    "NumericValueComponent",
    "Parameter",
    "ParameterOption",
    "ParameterPreset",
    "ScatterPlotComponent",
    "Scene",
    "SelectComponent",
    "Simulation",
    "SliderComponent",
    "Source",
    "StackLayout",
    "StateVariable",
    "TableComponent",
    "TableRow",
    "TextComponent",
    "ToggleComponent",
    "UnaryExpression",
    "VariableExpression",
    "YAxis",
]

VariableType = Literal["number", "boolean", "enum"]
BindingVariableType = Literal["number", "boolean"]


class Source(TypedDict, total=False):
    label: str
    url: str
    note: str


class Metadata(TypedDict, total=False):
    title: str
    summary: str
    domain: str
    assumptions: list[str]
    limitations: list[str]
    sourceStatus: Literal["none", "template", "user", "ai_unverified"]
    sources: list[Source]


class ParameterOption(TypedDict):
    value: str
    label: str


class ParameterPreset(TypedDict):
    id: str
    label: str
    values: dict[str, float | str | bool]
    description: NotRequired[str]


class YAxis(TypedDict):
    domain: Literal["auto", "fixed"]
    min: NotRequired[float]
    max: NotRequired[float]


class Parameter(TypedDict, total=False):
    id: str
    label: str
    type: VariableType
    defaultValue: float | str | bool
    min: float
    max: float
    step: float
    unit: str
    description: str
    options: list[ParameterOption]


class LiteralExpression(TypedDict):
    type: Literal["literal"]
    value: float | str | bool


class VariableExpression(TypedDict):
    type: Literal["variable"]
    id: str


class UnaryExpression(TypedDict):
    type: Literal["unary"]
    op: Literal["neg", "not"]
    operand: Expression


class BinaryExpression(TypedDict):
    type: Literal["binary"]
    op: Literal[
        "add",
        "sub",
        "mul",
        "div",
        "pow",
        "lt",
        "lte",
        "gt",
        "gte",
        "eq",
        "neq",
        "and",
        "or",
    ]
    left: Expression
    right: Expression


class CallExpression(TypedDict):
    type: Literal["call"]
    name: Literal[
        "abs",
        "min",
        "max",
        "sqrt",
        "exp",
        "ln",
        "log10",
        "sin",
        "cos",
        "tan",
        "clamp",
    ]
    args: list[Expression]


ConditionalExpression = TypedDict(
    "ConditionalExpression",
    {
        "type": Literal["conditional"],
        "condition": "Expression",
        "then": "Expression",
        "else": "Expression",
    },
)


Expression = (
    LiteralExpression
    | VariableExpression
    | UnaryExpression
    | BinaryExpression
    | CallExpression
    | ConditionalExpression
)


class DerivedVariable(TypedDict, total=False):
    id: str
    label: str
    unit: str
    description: str
    expression: Expression


class StateVariable(TypedDict, total=False):
    id: str
    label: str
    unit: str
    description: str
    initial: float | bool
    update: Expression


class StackLayout(TypedDict):
    type: Literal["stack"]


class GridLayout(TypedDict):
    type: Literal["grid"]
    columns: int
    gap: float


Layout = StackLayout | GridLayout


class TextComponent(TypedDict, total=False):
    id: str
    title: str
    span: int
    type: Literal["text"]
    text: str


class NumericValueComponent(TypedDict, total=False):
    id: str
    title: str
    span: int
    type: Literal["numeric_value"]
    variableId: str
    precision: int
    unit: str


class SliderComponent(TypedDict, total=False):
    id: str
    title: str
    span: int
    type: Literal["slider"]
    parameterId: str


class ToggleComponent(TypedDict, total=False):
    id: str
    title: str
    span: int
    type: Literal["toggle"]
    parameterId: str


class SelectComponent(TypedDict, total=False):
    id: str
    title: str
    span: int
    type: Literal["select"]
    parameterId: str


class FormulaComponent(TypedDict, total=False):
    id: str
    title: str
    span: int
    type: Literal["formula"]
    variableId: str


class TableRow(TypedDict, total=False):
    label: str
    variableId: str
    precision: int


class TableComponent(TypedDict, total=False):
    id: str
    title: str
    span: int
    type: Literal["table"]
    rows: list[TableRow]


class ChartAxisParameter(TypedDict):
    kind: Literal["parameter"]
    parameterId: str
    samples: int


class ChartAxisStep(TypedDict, total=False):
    kind: Literal["step"]
    window: int


ChartAxis = ChartAxisParameter | ChartAxisStep


class ChartSeries(TypedDict):
    label: str
    expression: Expression


class LineChartComponent(TypedDict, total=False):
    id: str
    title: str
    span: int
    type: Literal["line_chart"]
    precision: int
    y: YAxis
    cases: list[str]
    x: ChartAxis
    xLabel: str
    yLabel: str
    series: list[ChartSeries]


class ScatterPlotComponent(TypedDict, total=False):
    id: str
    title: str
    span: int
    type: Literal["scatter_plot"]
    precision: int
    y: YAxis
    cases: list[str]
    x: ChartAxis
    xLabel: str
    yLabel: str
    series: list[ChartSeries]


class BarSeries(TypedDict):
    label: str
    expression: Expression


class BarChartComponent(TypedDict, total=False):
    id: str
    title: str
    span: int
    type: Literal["bar_chart"]
    precision: int
    y: YAxis
    yLabel: str
    bars: list[BarSeries]


Component = (
    TextComponent
    | NumericValueComponent
    | SliderComponent
    | ToggleComponent
    | SelectComponent
    | FormulaComponent
    | TableComponent
    | LineChartComponent
    | ScatterPlotComponent
    | BarChartComponent
)


class Scene(TypedDict, total=False):
    id: str
    title: str
    layout: Layout
    components: list[Component]


class Simulation(TypedDict, total=False):
    dt: float
    maxSteps: int


class ExplorationDocument(TypedDict, total=False):
    schemaVersion: int
    engineVersion: int
    metadata: Metadata
    parameterPresets: list[ParameterPreset]
    parameters: list[Parameter]
    derivedVariables: list[DerivedVariable]
    stateVariables: list[StateVariable]
    scenes: list[Scene]
    simulation: Simulation | None
