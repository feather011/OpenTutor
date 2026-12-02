/**
 * 探索文档 v1/v2 的 TypeScript 结构与语义校验。
 *
 * 与 Python 端共享 JSON Schema、默认值规则、稳定诊断码与 JSON Pointer。
 * 分层顺序：解析 → 版本预检 → JSON Schema → 语义。
 */

import Ajv2020, { type ErrorObject } from 'ajv/dist/2020.js';

import { jsonPointer, sortDiagnostics, type Diagnostic } from './diagnostics';
import { expressionChildren, FUNCTION_ARITIES } from './expression-spec';
import {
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
import { normalizeDocument, normalizeV2Document } from './normalize';
import { parseRawJson } from './raw-json';
import rawSchema from './schema-v1.json';
import rawV2Schema from './schema-v2.json';

type JsonObject = Record<string, unknown>;
type JsonValue = unknown;

export interface ValidationResult {
	readonly document: JsonObject | null;
	readonly diagnostics: readonly Diagnostic[];
	readonly valid: boolean;
}

// ---------------------------------------------------------------------------
// 通用工具
// ---------------------------------------------------------------------------

function isObject(value: unknown): value is JsonObject {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isArray(value: unknown): value is unknown[] {
	return Array.isArray(value);
}

function isIntegralNumber(value: unknown): value is number {
	return typeof value === 'number' && Number.isInteger(value);
}

function utf8Size(value: unknown): number {
	return new TextEncoder().encode(JSON.stringify(value)).length;
}

function nonFinitePaths(document: JsonValue): Array<Array<string | number>> {
	const found: Array<Array<string | number>> = [];
	const stack: Array<{ value: JsonValue; path: Array<string | number> }> = [
		{ value: document, path: [] },
	];
	while (stack.length > 0) {
		const current = stack.pop();
		if (current === undefined) break;
		if (typeof current.value === 'number' && !Number.isFinite(current.value)) {
			found.push(current.path);
		} else if (isArray(current.value)) {
			current.value.forEach((child, index) =>
				stack.push({ value: child, path: [...current.path, index] }),
			);
		} else if (isObject(current.value)) {
			for (const [key, child] of Object.entries(current.value)) {
				stack.push({ value: child, path: [...current.path, key] });
			}
		}
	}
	return found;
}

// ---------------------------------------------------------------------------
// Schema 编译：为标签联合补充 discriminator，避免 oneOf 分支噪声
// ---------------------------------------------------------------------------

function resolveRef(branch: JsonObject, rootSchema: JsonObject): JsonObject {
	const ref = branch.$ref;
	if (typeof ref !== 'string' || !ref.startsWith('#/$defs/')) return branch;
	const definitions = rootSchema.$defs;
	if (!isObject(definitions)) return branch;
	const target = definitions[ref.split('/').pop() ?? ''];
	return isObject(target) ? target : branch;
}

function branchConst(branch: JsonObject, key: string, rootSchema: JsonObject): unknown {
	const properties = resolveRef(branch, rootSchema).properties;
	if (!isObject(properties)) return undefined;
	const entry = properties[key];
	if (!isObject(entry)) return undefined;
	return entry.const;
}

function addDiscriminators(node: JsonValue, rootSchema: JsonObject): void {
	if (Array.isArray(node)) {
		node.forEach((child) => addDiscriminators(child, rootSchema));
		return;
	}
	if (!isObject(node)) return;
	const oneOf = node.oneOf;
	if (Array.isArray(oneOf)) {
		const branches = oneOf.filter(isObject);
		for (const key of ['type', 'kind']) {
			if (
				branches.length > 0 &&
				branches.every((branch) => branchConst(branch, key, rootSchema) !== undefined)
			) {
				node.discriminator = { propertyName: key };
				break;
			}
		}
	}
	for (const [key, value] of Object.entries(node)) {
		if (key !== 'oneOf' && key !== 'discriminator') addDiscriminators(value, rootSchema);
	}
}

const ajv = new Ajv2020({
	allErrors: true,
	strict: false,
	discriminator: true,
	validateFormats: false,
});

function compileExplorationSchema(raw: JsonObject): {
	schema: JsonObject;
	validate: ReturnType<typeof ajv.compile>;
} {
	const schema = structuredClone(raw) as JsonObject;
	addDiscriminators(schema, raw);
	return { schema, validate: ajv.compile(schema) };
}

const v1Compiled = compileExplorationSchema(rawSchema as JsonObject);
const v2Compiled = compileExplorationSchema(rawV2Schema as JsonObject);

function compiledFor(version: number) {
	return version === 2 ? v2Compiled : v1Compiled;
}

function escapePointerToken(token: string | number): string {
	return String(token).replaceAll('~', '~0').replaceAll('/', '~1');
}

function appendPointer(base: string, token: string | number): string {
	return `${base}/${escapePointerToken(token)}`;
}

function isComponentPointer(pointer: string): boolean {
	return /^\/scenes\/\d+\/components\/\d+$/.test(pointer);
}

function diagnostic(
	code: string,
	path: string,
	message: string,
	details?: Readonly<Record<string, unknown>>,
): Diagnostic {
	return details === undefined ? { code, path, message } : { code, path, message, details };
}

function mapStructuralErrors(errors: readonly ErrorObject[]): Diagnostic[] {
	const discriminatorPaths = new Set(
		errors.filter((error) => error.keyword === 'discriminator').map((error) => error.instancePath),
	);
	const primitiveUnionPaths = new Set(
		errors.filter((error) => error.keyword === 'oneOf').map((error) => error.instancePath),
	);
	const diagnostics: Diagnostic[] = [];
	for (const error of errors) {
		const base = error.instancePath;
		const params = (error.params ?? {}) as Record<string, unknown>;
		const keyword = error.keyword;

		// 非标签联合（如 number|boolean 原始值）只保留一个 union 级错误；
		// if/then 的聚合错误不单独上报，具体字段错误已经给出。
		if (
			keyword !== 'oneOf' &&
			primitiveUnionPaths.has(base) &&
			error.schemaPath.includes('/oneOf/')
		) {
			continue;
		}
		if (keyword === 'if') continue;

		if (keyword === 'discriminator') {
			const tag = String(params.tag ?? 'type');
			const tagValue = params.tagValue;
			if (params.error === 'tag') {
				diagnostics.push(
					diagnostic(
						tagValue === undefined ? 'missing_field' : 'invalid_type',
						appendPointer(base, tag),
						error.message ?? '标签字段无效',
					),
				);
			} else {
				diagnostics.push(
					diagnostic(
						isComponentPointer(base) && tag === 'type'
							? 'unknown_component'
							: 'invalid_value',
						appendPointer(base, tag),
						error.message ?? '标签值无效',
					),
				);
			}
			continue;
		}

		if (keyword === 'required') {
			const missing = params.missingProperty;
			if (typeof missing === 'string') {
				diagnostics.push(
					diagnostic('missing_field', appendPointer(base, missing), `缺少必需字段 ${missing}`),
				);
			}
			continue;
		}

		if (keyword === 'additionalProperties' || keyword === 'unevaluatedProperties') {
			if (discriminatorPaths.has(base)) continue;
			const property = params.unevaluatedProperty ?? params.additionalProperty;
			if (typeof property === 'string') {
				diagnostics.push(
					diagnostic(
						'unexpected_field',
						appendPointer(base, property),
						`不允许的字段 ${property}`,
					),
				);
			}
			continue;
		}

		if (keyword === 'uniqueItems') {
			if (base.endsWith('/options')) continue;
			diagnostics.push(diagnostic('invalid_value', base, error.message ?? '值不唯一'));
			continue;
		}

		let code = 'invalid_value';
		if (keyword === 'type') {
			code = 'invalid_type';
		} else if (keyword === 'const' || keyword === 'enum') {
			code = base.endsWith('/name') ? 'unknown_function' : 'invalid_value';
		} else if (keyword === 'pattern') {
			code = base.endsWith('/id') ? 'invalid_id' : 'invalid_value';
		} else if (keyword === 'minItems' || keyword === 'maxItems') {
			code = base.endsWith('/args') ? 'invalid_arity' : 'limit_exceeded';
		}
		diagnostics.push(diagnostic(code, base, error.message ?? keyword));
	}
	return diagnostics;
}

// ---------------------------------------------------------------------------
// 语义校验
// ---------------------------------------------------------------------------

class SemanticValidator {
	private readonly document: JsonObject;
	private readonly diagnostics: Diagnostic[] = [];
	private readonly parameterTypes = new Map<string, string>();
	private readonly parameterById = new Map<string, JsonObject>();
	private readonly derivedById = new Map<string, JsonObject>();
	private readonly derivedTypes = new Map<string, string>();
	private readonly stateTypes = new Map<string, string>();
	private readonly cycleMembers = new Set<string>();
	private readonly derivedOrder: string[] = [];

	private readonly version: number;

	constructor(document: JsonObject, version = 1) {
		this.document = document;
		this.version = version;
	}

	private add(code: string, path: readonly (string | number)[], message: string): void {
		this.diagnostics.push(diagnostic(code, jsonPointer(path), message));
	}

	private recordDuplicates(
		entries: ReadonlyArray<{
			path: readonly (string | number)[];
			id: string | undefined;
		}>,
	): void {
		const seen = new Set<string>();
		for (const entry of entries) {
			if (entry.id === undefined) continue;
			if (seen.has(entry.id)) {
				this.add('duplicate_id', [...entry.path, 'id'], `重复的 id：${entry.id}`);
			} else {
				seen.add(entry.id);
			}
		}
	}

	private buildTypeMaps(): void {
		for (const parameter of isArray(this.document.parameters) ? this.document.parameters : []) {
			if (!isObject(parameter) || typeof parameter.id !== 'string') continue;
			if (!this.parameterById.has(parameter.id)) this.parameterById.set(parameter.id, parameter);
			if (!this.parameterTypes.has(parameter.id)) {
				this.parameterTypes.set(
					parameter.id,
					typeof parameter.type === 'string' ? parameter.type : 'unknown',
				);
			}
		}
		for (const state of isArray(this.document.stateVariables)
			? this.document.stateVariables
			: []) {
			if (!isObject(state) || typeof state.id !== 'string') continue;
			const initial = state.initial;
			const type =
				typeof initial === 'boolean'
					? 'boolean'
					: typeof initial === 'number'
						? 'number'
						: 'unknown';
			if (!this.stateTypes.has(state.id)) this.stateTypes.set(state.id, type);
		}
		for (const variable of isArray(this.document.derivedVariables)
			? this.document.derivedVariables
			: []) {
			if (!isObject(variable) || typeof variable.id !== 'string') continue;
			if (!this.derivedById.has(variable.id)) {
				this.derivedById.set(variable.id, variable);
				this.derivedOrder.push(variable.id);
			}
		}
	}

	private variableType(identifier: string, allowDt: boolean): string | undefined {
		if (identifier === 'dt') return allowDt ? 'number' : undefined;
		const parameterType = this.parameterTypes.get(identifier);
		if (parameterType !== undefined) return parameterType;
		const stateType = this.stateTypes.get(identifier);
		if (stateType !== undefined) return stateType;
		const derived = this.derivedById.get(identifier);
		if (derived === undefined) return undefined;
		const cached = this.derivedTypes.get(identifier);
		if (cached !== undefined) return cached;
		const index = this.derivedOrder.indexOf(identifier);
		const inferred = this.infer(derived.expression, ['derivedVariables', index, 'expression'], {
			allowDt: false,
			visiting: new Set([identifier]),
		});
		this.derivedTypes.set(identifier, inferred);
		return inferred;
	}

	private checkExpressionShape(expression: JsonValue, path: readonly (string | number)[]): void {
		const stack: Array<{ node: JsonValue; depth: number }> = [{ node: expression, depth: 1 }];
		let count = 0;
		let deepest = 0;
		while (stack.length > 0) {
			const current = stack.pop();
			if (current === undefined) break;
			if (!isObject(current.node)) continue;
			count += 1;
			deepest = Math.max(deepest, current.depth);
			for (const child of expressionChildren(current.node)) {
				stack.push({ node: child, depth: current.depth + 1 });
			}
		}
		if (deepest > MAX_EXPRESSION_DEPTH) {
			this.add('expression_too_deep', path, `表达式深度 ${deepest} 超过 ${MAX_EXPRESSION_DEPTH}`);
		}
		if (count > MAX_EXPRESSION_NODES) {
			this.add('expression_too_large', path, `表达式节点数 ${count} 超过 ${MAX_EXPRESSION_NODES}`);
		}
	}

	private infer(
		expression: JsonValue,
		path: readonly (string | number)[],
		options: { allowDt: boolean; visiting?: ReadonlySet<string> },
	): string {
		if (!isObject(expression)) return 'unknown';
		const nodeType = expression.type;
		if (nodeType === 'literal') {
			const value = expression.value;
			if (typeof value === 'boolean') return 'boolean';
			if (typeof value === 'number') return 'number';
			if (typeof value === 'string') return 'string';
			return 'unknown';
		}
		if (nodeType === 'variable') {
			const identifier = expression.id;
			if (typeof identifier !== 'string') return 'unknown';
			if (identifier === 'dt') {
				if (options.allowDt) return 'number';
				this.add('unknown_variable', [...path, 'id'], 'dt 只能在 stateVariables.update 中使用');
				return 'unknown';
			}
			if (this.derivedById.has(identifier)) {
				const cached = this.derivedTypes.get(identifier);
				if (cached !== undefined) return cached;
				if (options.visiting?.has(identifier)) return 'unknown';
				const nested = new Set(options.visiting ?? []);
				nested.add(identifier);
				const index = this.derivedOrder.indexOf(identifier);
				const inferred = this.infer(
					this.derivedById.get(identifier)?.expression,
					['derivedVariables', index, 'expression'],
					{ allowDt: false, visiting: nested },
				);
				this.derivedTypes.set(identifier, inferred);
				return inferred;
			}
			if (this.parameterTypes.has(identifier)) return this.parameterTypes.get(identifier) ?? 'unknown';
			if (this.stateTypes.has(identifier)) return this.stateTypes.get(identifier) ?? 'unknown';
			this.add('unknown_variable', [...path, 'id'], `未声明的变量：${identifier}`);
			return 'unknown';
		}
		if (nodeType === 'unary') {
			const operandType = this.infer(expression.operand, [...path, 'operand'], options);
			const expected = expression.op === 'neg' ? 'number' : 'boolean';
			if (operandType !== expected && operandType !== 'unknown') {
				this.add('type_mismatch', path, `一元运算需要 ${expected}`);
				return 'unknown';
			}
			return expected;
		}
		if (nodeType === 'binary') {
			const operator = expression.op;
			const left = this.infer(expression.left, [...path, 'left'], options);
			const right = this.infer(expression.right, [...path, 'right'], options);
			if (operator === 'and' || operator === 'or') {
				if (
					(left !== 'boolean' && left !== 'unknown') ||
					(right !== 'boolean' && right !== 'unknown')
				) {
					this.add('type_mismatch', path, `运算符 ${String(operator)} 需要 boolean 操作数`);
					return 'unknown';
				}
				return 'boolean';
			}
			if (operator === 'eq' || operator === 'neq') {
				if (left !== right && left !== 'unknown' && right !== 'unknown') {
					this.add('type_mismatch', path, '相等比较要求两侧类型相同');
					return 'unknown';
				}
				return 'boolean';
			}
			const expected = 'number';
			if (
				(left !== expected && left !== 'unknown') ||
				(right !== expected && right !== 'unknown')
			) {
				this.add('type_mismatch', path, `运算符 ${String(operator)} 需要 number 操作数`);
				return 'unknown';
			}
			return operator === 'lt' || operator === 'lte' || operator === 'gt' || operator === 'gte'
				? 'boolean'
				: 'number';
		}
		if (nodeType === 'call') {
			const name = expression.name;
			if (typeof name !== 'string' || !Object.hasOwn(FUNCTION_ARITIES, name)) {
				this.add('unknown_function', [...path, 'name'], `不支持的函数：${String(name)}`);
				return 'unknown';
			}
			const args = expression.args;
			if (isArray(args)) {
				const [low, high] = FUNCTION_ARITIES[name];
				if (args.length < low || args.length > high) {
					this.add(
						'invalid_arity',
						path,
						`${name} 需要 ${low}..${high} 个参数，实际 ${args.length}`,
					);
				}
				args.forEach((argument, index) => {
					const argumentType = this.infer(argument, [...path, 'args', index], options);
					if (argumentType !== 'number' && argumentType !== 'unknown') {
						this.add('type_mismatch', [...path, 'args', index], '函数参数必须是数字');
					}
				});
			}
			return 'number';
		}
		if (nodeType === 'conditional') {
			const condition = this.infer(expression.condition, [...path, 'condition'], options);
			if (condition !== 'boolean' && condition !== 'unknown') {
				this.add('type_mismatch', [...path, 'condition'], '条件必须是布尔值');
			}
			const thenType = this.infer(expression.then, [...path, 'then'], options);
			const elseType = this.infer(expression.else, [...path, 'else'], options);
			if (thenType === 'unknown' || elseType === 'unknown') return 'unknown';
			if (thenType !== elseType) {
				this.add('type_mismatch', path, '条件分支类型必须一致');
				return 'unknown';
			}
			return thenType;
		}
		return 'unknown';
	}

	private references(expression: JsonValue): string[] {
		const names: string[] = [];
		const stack: JsonValue[] = [expression];
		while (stack.length > 0) {
			const node = stack.pop();
			if (!isObject(node)) continue;
			if (node.type === 'variable' && typeof node.id === 'string') names.push(node.id);
			for (const child of expressionChildren(node)) stack.push(child);
		}
		return names;
	}

	private detectCycles(): void {
		const graph = new Map<string, string[]>();
		for (const [identifier, variable] of this.derivedById) {
			graph.set(
				identifier,
				this.references(variable.expression).filter((name) => this.derivedById.has(name)),
			);
		}
		const visiting = new Set<string>();
		const visited = new Set<string>();
		const stack: string[] = [];
		const visit = (node: string): void => {
			if (visited.has(node)) return;
			if (visiting.has(node)) {
				const start = stack.indexOf(node);
				if (start >= 0) for (const member of stack.slice(start)) this.cycleMembers.add(member);
				else this.cycleMembers.add(node);
				return;
			}
			visiting.add(node);
			stack.push(node);
			for (const neighbour of graph.get(node) ?? []) visit(neighbour);
			stack.pop();
			visiting.delete(node);
			visited.add(node);
		};
		for (const identifier of graph.keys()) visit(identifier);
		const derived = isArray(this.document.derivedVariables)
			? this.document.derivedVariables
			: [];
		derived.forEach((variable, index) => {
			if (isObject(variable) && typeof variable.id === 'string') {
				if (this.cycleMembers.has(variable.id)) {
					this.add(
						'dependency_cycle',
						['derivedVariables', index, 'expression'],
						'派生变量存在循环依赖',
					);
				}
			}
		});
	}

	private checkParameters(): void {
		const parameters = isArray(this.document.parameters) ? this.document.parameters : [];
		parameters.forEach((parameter, index) => {
			if (!isObject(parameter)) return;
			const path: Array<string | number> = ['parameters', index];
			if (parameter.type === 'number') {
				const minimum = parameter.min;
				const maximum = parameter.max;
				if (
					typeof minimum === 'number' &&
					typeof maximum === 'number' &&
					minimum > maximum
				) {
					this.add('invalid_parameter_range', [...path, 'min'], 'min 不能大于 max');
				}
				const defaultValue = parameter.defaultValue;
				if (typeof defaultValue === 'number') {
					if (typeof minimum === 'number' && defaultValue < minimum) {
						this.add('invalid_parameter_range', [...path, 'defaultValue'], '默认值小于 min');
					}
					if (typeof maximum === 'number' && defaultValue > maximum) {
						this.add('invalid_parameter_range', [...path, 'defaultValue'], '默认值大于 max');
					}
				}
			}
			if (parameter.type === 'enum') {
				const values: string[] = [];
				const options = isArray(parameter.options) ? parameter.options : [];
				options.forEach((option, optionIndex) => {
					if (isObject(option) && typeof option.value === 'string') {
						if (values.includes(option.value)) {
							this.add(
								'duplicate_option_value',
								[...path, 'options', optionIndex, 'value'],
								`重复的选项值：${option.value}`,
							);
						}
						values.push(option.value);
					}
				});
				const defaultValue = parameter.defaultValue;
				if (
					typeof defaultValue === 'string' &&
					values.length > 0 &&
					!values.includes(defaultValue)
				) {
					this.add('default_not_in_options', [...path, 'defaultValue'], '默认值不在选项中');
				}
			}
		});
	}

	private variableKind(identifier: string): 'parameter' | 'derived' | 'state' | undefined {
		if (this.parameterTypes.has(identifier)) return 'parameter';
		if (this.derivedById.has(identifier)) return 'derived';
		if (this.stateTypes.has(identifier)) return 'state';
		return undefined;
	}

	private checkSeries(component: JsonObject, path: readonly (string | number)[]): void {
		const series = isArray(component.series) ? component.series : [];
		series.forEach((entry, index) => {
			if (!isObject(entry)) return;
			const seriesPath = [...path, 'series', index, 'expression'];
			const inferred = this.infer(entry.expression, seriesPath, { allowDt: false });
			if (inferred !== 'number' && inferred !== 'unknown') {
				this.add('type_mismatch', seriesPath, '图表表达式必须是数字');
			}
		});
		const axis = component.x;
		if (isObject(axis)) {
			let points: number | undefined;
			if (axis.kind === 'parameter' && typeof axis.samples === 'number') points = axis.samples;
			else if (axis.kind === 'step') {
				points = typeof axis.window === 'number' ? axis.window : 100;
			}
			if (points !== undefined && points * series.length > MAX_CHART_POINTS_PER_CHART) {
				this.add('chart_budget_exceeded', [...path, 'series'], '单图表采样点超过预算');
			}
		}
	}

	private checkComponent(component: JsonObject, path: readonly (string | number)[]): void {
		const type = component.type;
		if (type === 'numeric_value') {
			const identifier = component.variableId;
			if (typeof identifier === 'string') {
				if (this.variableKind(identifier) === undefined) {
					this.add('invalid_binding', [...path, 'variableId'], '绑定的变量不存在');
				} else {
					const inferred = this.variableType(identifier, false);
					if (inferred !== 'number' && inferred !== 'unknown') {
						this.add('wrong_variable_kind', [...path, 'variableId'], '必须绑定数字变量');
					}
				}
			}
		} else if (type === 'slider' || type === 'toggle' || type === 'select') {
			const identifier = component.parameterId;
			if (typeof identifier === 'string') {
				const expected = type === 'slider' ? 'number' : type === 'toggle' ? 'boolean' : 'enum';
				if (!this.parameterById.has(identifier)) {
					this.add('invalid_binding', [...path, 'parameterId'], '绑定的参数不存在');
				} else if (this.parameterTypes.get(identifier) !== expected) {
					this.add(
						'wrong_variable_kind',
						[...path, 'parameterId'],
						`${type} 需要 ${expected} 参数`,
					);
				} else if (type === 'slider') {
					const parameter = this.parameterById.get(identifier) ?? {};
					if (
						typeof parameter.min !== 'number' ||
						typeof parameter.max !== 'number'
					) {
						this.add(
							'missing_min_max',
							[...path, 'parameterId'],
							'slider 绑定的数字参数必须有 min 和 max',
						);
					}
				}
			}
		} else if (type === 'formula') {
			const identifier = component.variableId;
			if (typeof identifier === 'string') {
				if (this.derivedById.has(identifier)) {
					// ok
				} else if (this.variableKind(identifier) === undefined) {
					this.add('invalid_binding', [...path, 'variableId'], '绑定的变量不存在');
				} else {
					this.add('wrong_variable_kind', [...path, 'variableId'], 'formula 只能绑定派生变量');
				}
			}
		} else if (type === 'table') {
			const rows = isArray(component.rows) ? component.rows : [];
			rows.forEach((row, rowIndex) => {
				if (!isObject(row) || typeof row.variableId !== 'string') return;
				const identifier = row.variableId;
				if (this.variableKind(identifier) === undefined) {
					this.add(
						'invalid_binding',
						[...path, 'rows', rowIndex, 'variableId'],
						'绑定的变量不存在',
					);
				} else {
					const inferred = this.variableType(identifier, false);
					if (inferred !== 'number' && inferred !== 'unknown') {
						this.add(
							'wrong_variable_kind',
							[...path, 'rows', rowIndex, 'variableId'],
							'表格只能绑定数字变量',
						);
					}
				}
			});
		} else if (type === 'line_chart' || type === 'scatter_plot') {
			const axis = component.x;
			if (isObject(axis)) {
				if (axis.kind === 'parameter' && typeof axis.parameterId === 'string') {
					const identifier = axis.parameterId;
					if (!this.parameterById.has(identifier)) {
						this.add('invalid_binding', [...path, 'x', 'parameterId'], '扫描参数不存在');
					} else {
						const parameter = this.parameterById.get(identifier) ?? {};
						const minimum = parameter.min;
						const maximum = parameter.max;
						if (this.parameterTypes.get(identifier) !== 'number') {
							this.add(
								'invalid_chart_sampling',
								[...path, 'x', 'parameterId'],
								'扫描参数必须是数字',
							);
						} else if (
							typeof minimum !== 'number' ||
							typeof maximum !== 'number' ||
							minimum >= maximum
						) {
							this.add(
								'invalid_chart_sampling',
								[...path, 'x'],
								'扫描参数需要有限的 min < max',
							);
						}
					}
				} else if (axis.kind === 'step' && this.document.simulation === null) {
					this.add('invalid_chart_sampling', [...path, 'x'], '按步数采样需要 simulation');
				}
			}
			this.checkSeries(component, path);
		} else if (type === 'bar_chart') {
			const bars = isArray(component.bars) ? component.bars : [];
			bars.forEach((bar, index) => {
				if (!isObject(bar)) return;
				const seriesPath = [...path, 'bars', index, 'expression'];
				const inferred = this.infer(bar.expression, seriesPath, { allowDt: false });
				if (inferred !== 'number' && inferred !== 'unknown') {
					this.add('type_mismatch', seriesPath, '柱状图表达式必须是数字');
				}
			});
		}
	}

	private checkSceneStructure(): void {
		const scenes = isArray(this.document.scenes) ? this.document.scenes : [];
		scenes.forEach((scene, sceneIndex) => {
			if (!isObject(scene)) return;
			const layout = scene.layout;
			let columns = 4;
			if (isObject(layout) && layout.type === 'grid' && typeof layout.columns === 'number') {
				columns = layout.columns;
			}
			const components = isArray(scene.components) ? scene.components : [];
			components.forEach((component, componentIndex) => {
				if (!isObject(component)) return;
				const path: Array<string | number> = [
					'scenes',
					sceneIndex,
					'components',
					componentIndex,
				];
				const span = typeof component.span === 'number' ? component.span : 1;
				if (isObject(layout) && layout.type === 'grid' && span > columns) {
					this.add(
						'span_exceeds_columns',
						[...path, 'span'],
						`span ${span} 超过网格列数 ${columns}`,
					);
				}
				this.checkComponent(component, path);
			});
		});
	}

	private checkLimits(): void {
		const parameters = isArray(this.document.parameters) ? this.document.parameters : [];
		const derived = isArray(this.document.derivedVariables)
			? this.document.derivedVariables
			: [];
		const states = isArray(this.document.stateVariables)
			? this.document.stateVariables
			: [];
		const totalVariables = parameters.length + derived.length + states.length;
		if (totalVariables > MAX_VARIABLES) {
			this.add('limit_exceeded', [], `变量总数 ${totalVariables} 超过 ${MAX_VARIABLES}`);
		}
		const scenes = isArray(this.document.scenes) ? this.document.scenes : [];
		let totalComponents = 0;
		let totalChartPoints = 0;
		for (const scene of scenes) {
			if (!isObject(scene)) continue;
			const components = isArray(scene.components) ? scene.components : [];
			totalComponents += components.length;
			for (const component of components) {
				if (!isObject(component)) continue;
				const axis = component.x;
				const series = isArray(component.series) ? component.series : [];
				if (!isObject(axis)) continue;
				const cases = isArray(component.cases) ? component.cases.length : 1;
				const caseCount = this.version === 2 ? cases : 1;
				if (axis.kind === 'step') {
					const window = typeof axis.window === 'number' ? axis.window : 100;
					totalChartPoints += window * series.length * caseCount;
				} else if (axis.kind === 'parameter' && typeof axis.samples === 'number') {
					totalChartPoints += axis.samples * series.length * caseCount;
				}
			}
		}
		if (totalComponents > MAX_COMPONENTS) {
			this.add('limit_exceeded', [], `组件总数 ${totalComponents} 超过 ${MAX_COMPONENTS}`);
		}
		if (totalChartPoints > MAX_TOTAL_CHART_POINTS) {
			this.add(
				'chart_budget_exceeded',
				[],
				`图表采样点总数 ${totalChartPoints} 超过 ${MAX_TOTAL_CHART_POINTS}`,
			);
		}
	}

	private checkExpressions(): void {
		const derived = isArray(this.document.derivedVariables)
			? this.document.derivedVariables
			: [];
		derived.forEach((variable, index) => {
			if (!isObject(variable)) return;
			const path: Array<string | number> = ['derivedVariables', index, 'expression'];
			this.checkExpressionShape(variable.expression, path);
			const inferred = this.infer(variable.expression, path, { allowDt: false });
			if (typeof variable.id === 'string') this.derivedTypes.set(variable.id, inferred);
			if (inferred === 'string') this.add('type_mismatch', path, '派生变量不能是字符串');
		});
		const states = isArray(this.document.stateVariables) ? this.document.stateVariables : [];
		const simulationMissing = this.document.simulation === null;
		states.forEach((state, index) => {
			if (!isObject(state) || !isObject(state.update)) return;
			const path: Array<string | number> = ['stateVariables', index, 'update'];
			if (simulationMissing) {
				this.add('simulation_missing', path, '存在状态更新但没有 simulation 配置');
			}
			this.checkExpressionShape(state.update, path);
			const inferred = this.infer(state.update, path, { allowDt: true });
			const expected = typeof state.id === 'string' ? this.stateTypes.get(state.id) : undefined;
			if (expected !== undefined && inferred !== expected && inferred !== 'unknown') {
				this.add(
					'state_update_type_mismatch',
					path,
					`状态更新类型 ${inferred} 与初始类型 ${expected} 不一致`,
				);
			}
		});
	}

	private checkIds(): void {
		const identifiers: Array<{
			path: readonly (string | number)[];
			id: string | undefined;
		}> = [];
		for (const key of ['parameters', 'derivedVariables', 'stateVariables']) {
			const values = isArray(this.document[key]) ? (this.document[key] as unknown[]) : [];
			values.forEach((value, index) => {
				if (isObject(value)) {
					identifiers.push({
						path: [key, index],
						id: typeof value.id === 'string' ? value.id : undefined,
					});
				}
			});
		}
		this.recordDuplicates(identifiers);
		for (const entry of identifiers) {
			if (entry.id === 'dt') {
				this.add('invalid_id', [...entry.path, 'id'], 'dt 是保留标识符，不能声明为变量');
			}
		}

		const scenes = isArray(this.document.scenes) ? this.document.scenes : [];
		const sceneIds: Array<{ path: readonly (string | number)[]; id: string | undefined }> = [];
		const componentIds: Array<{
			path: readonly (string | number)[];
			id: string | undefined;
		}> = [];
		scenes.forEach((scene, sceneIndex) => {
			if (!isObject(scene)) return;
			sceneIds.push({
				path: ['scenes', sceneIndex],
				id: typeof scene.id === 'string' ? scene.id : undefined,
			});
			const components = isArray(scene.components) ? scene.components : [];
			components.forEach((component, componentIndex) => {
				if (isObject(component)) {
					componentIds.push({
						path: ['scenes', sceneIndex, 'components', componentIndex],
						id: typeof component.id === 'string' ? component.id : undefined,
					});
				}
			});
		});
		this.recordDuplicates(sceneIds);
		this.recordDuplicates(componentIds);
	}

	private presetValueValid(parameter: JsonObject, value: unknown): boolean {
		if (parameter.type === 'number') {
			if (typeof value !== 'number' || !Number.isFinite(value)) return false;
			if (typeof parameter.min === 'number' && value < parameter.min) return false;
			if (typeof parameter.max === 'number' && value > parameter.max) return false;
			return true;
		}
		if (parameter.type === 'boolean') return typeof value === 'boolean';
		if (parameter.type === 'enum') {
			if (typeof value !== 'string' || !isArray(parameter.options)) return false;
			return parameter.options.some(
				(option) => isObject(option) && option.value === value,
			);
		}
		return false;
	}

	private checkV2Presets(): Set<string> {
		const presets = isArray(this.document.parameterPresets)
			? this.document.parameterPresets
			: [];
		const identifiers: Array<{ path: readonly (string | number)[]; id: string | undefined }> =
			[];
		const presetIds = new Set<string>();
		presets.forEach((preset, index) => {
			if (!isObject(preset)) return;
			const identifier = typeof preset.id === 'string' ? preset.id : undefined;
			const path: Array<string | number> = ['parameterPresets', index];
			identifiers.push({ path, id: identifier });
			if (identifier !== undefined) presetIds.add(identifier);
			const values = preset.values;
			if (!isObject(values)) return;
			if (Object.keys(values).length === 0) {
				this.add('invalid_preset', [...path, 'values'], '预设至少需要一个参数值');
				return;
			}
			for (const [key, value] of Object.entries(values)) {
				const parameter = this.parameterById.get(key);
				if (parameter === undefined) {
					this.add(
						'invalid_preset',
						[...path, 'values', key],
						`预设引用了未声明的参数：${key}`,
					);
				} else if (!this.presetValueValid(parameter, value)) {
					this.add(
						'invalid_preset',
						[...path, 'values', key],
						`预设值与参数 ${key} 不兼容`,
					);
				}
			}
		});
		this.recordDuplicates(identifiers);
		return presetIds;
	}

	private checkV2Charts(presetIds: Set<string>): void {
		const scenes = isArray(this.document.scenes) ? this.document.scenes : [];
		const simulationPresent = this.document.simulation !== null;
		scenes.forEach((scene, sceneIndex) => {
			if (!isObject(scene)) return;
			const components = isArray(scene.components) ? scene.components : [];
			components.forEach((component, componentIndex) => {
				if (!isObject(component)) return;
				const path: Array<string | number> = [
					'scenes',
					sceneIndex,
					'components',
					componentIndex,
				];
				const axis = component.y;
				if (isObject(axis) && axis.domain === 'fixed') {
					const minimum = axis.min;
					const maximum = axis.max;
					let invalid = !(
						typeof minimum === 'number' &&
						typeof maximum === 'number' &&
						minimum < maximum
					);
					if (!invalid && component.type === 'bar_chart') {
						if (typeof minimum === 'number' && typeof maximum === 'number') {
							invalid = !(minimum <= 0 && maximum >= 0);
						} else {
							invalid = true;
						}
					}
					if (invalid) {
						this.add(
							'invalid_axis_domain',
							[...path, 'y'],
							'固定 Y 轴范围必须有限、有序' +
								(component.type === 'bar_chart' ? '且包含 0' : ''),
						);
					}
				}
				if (component.type !== 'line_chart' && component.type !== 'scatter_plot') return;
				if (!isArray(component.cases)) return;
				const cases = component.cases;
				const xAxis = component.x;
				const stepAxis = isObject(xAxis) && xAxis.kind === 'step';
				if (simulationPresent || stepAxis) {
					this.add(
						'invalid_case_reference',
						[...path, 'cases'],
						'case 对比只允许静态文档的参数扫描图',
					);
				}
				cases.forEach((caseId) => {
					if (typeof caseId !== 'string' || !presetIds.has(caseId)) {
						this.add(
							'invalid_case_reference',
							[...path, 'cases'],
							`未知的预设：${String(caseId)}`,
						);
					}
				});
				const series = isArray(component.series) ? component.series : [];
				if (cases.length * series.length > 8) {
					this.add(
						'chart_budget_exceeded',
						[...path, 'cases'],
						'cases × series 超过 8',
					);
				}
				const samples = isObject(xAxis) ? xAxis.samples : undefined;
				if (
					!stepAxis &&
					typeof samples === 'number' &&
					samples * series.length * cases.length > MAX_CHART_POINTS_PER_CHART
				) {
					this.add(
						'chart_budget_exceeded',
						[...path, 'cases'],
						'samples × series × cases 超过单图表预算',
					);
				}
			});
		});
	}

	run(): Diagnostic[] {
		this.buildTypeMaps();
		this.checkIds();
		this.checkParameters();
		this.detectCycles();
		this.checkExpressions();
		this.checkSceneStructure();
		this.checkLimits();
		if (this.version === 2) {
			const presetIds = this.checkV2Presets();
			this.checkV2Charts(presetIds);
		}
		return this.diagnostics;
	}
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------

function versionPreflight(document: JsonObject): Diagnostic[] {
	const diagnostics: Diagnostic[] = [];
	for (const [key, supported, code] of [
		['schemaVersion', SUPPORTED_SCHEMA_VERSION, 'unsupported_schema_version'],
		['engineVersion', SUPPORTED_ENGINE_VERSION, 'unsupported_engine_version'],
	] as const) {
		if (!(key in document)) continue;
		const value = document[key];
		if (!isIntegralNumber(value)) {
			diagnostics.push(diagnostic('invalid_type', `/${key}`, `${key} 必须是整数`));
			continue;
		}
		if (value !== supported) {
			diagnostics.push(diagnostic(code, `/${key}`, `不支持的 ${key}：${value}`));
		}
	}
	return diagnostics;
}

function validateNormalized(document: JsonObject, version = 1): Diagnostic[] {
	const { validate } = compiledFor(version);
	validate(document);
	const structural = mapStructuralErrors(validate.errors ?? []);
	const semantic = new SemanticValidator(document, version).run();
	return sortDiagnostics([...structural, ...semantic]);
}

export function validateDocument(raw: JsonValue): ValidationResult {
	if (!isObject(raw)) {
		return {
			document: null,
			diagnostics: [diagnostic('invalid_document', '', '文档必须是 JSON 对象')],
			valid: false,
		};
	}
	const document = raw as JsonObject;
	const preflight = versionPreflight(document);
	if (preflight.length > 0) {
		return { document: null, diagnostics: sortDiagnostics(preflight), valid: false };
	}
	const diagnostics: Diagnostic[] = nonFinitePaths(document).map((path) =>
		diagnostic('invalid_value', jsonPointer(path), '数值必须是有限数'),
	);
	if (utf8Size(document) > MAX_DOCUMENT_BYTES) {
		return {
			document: null,
			diagnostics: sortDiagnostics([
				...diagnostics,
				diagnostic('limit_exceeded', '', '文档超过 1 MiB'),
			]),
			valid: false,
		};
	}
	const { validate } = compiledFor(1);
	validate(document);
	diagnostics.push(...mapStructuralErrors(validate.errors ?? []));
	const structural = sortDiagnostics(diagnostics);
	if (structural.length > 0) {
		return { document: null, diagnostics: structural, valid: false };
	}
	const normalized = normalizeDocument(document);
	if (utf8Size(normalized) > MAX_DOCUMENT_BYTES) {
		return {
			document: null,
			diagnostics: [diagnostic('limit_exceeded', '', '归一化文档超过 1 MiB')],
			valid: false,
		};
	}
	const all = sortDiagnostics([...diagnostics, ...validateNormalized(normalized)]);
	return { document: normalized, diagnostics: all, valid: all.length === 0 };
}

function dualVersionPreflight(document: JsonObject): Diagnostic[] {
	const diagnostics: Diagnostic[] = [];
	const values: Record<string, number> = {};
	for (const [key, supported, code] of [
		['schemaVersion', SUPPORTED_SCHEMA_VERSIONS, 'unsupported_schema_version'],
		['engineVersion', SUPPORTED_ENGINE_VERSIONS, 'unsupported_engine_version'],
	] as const) {
		if (!(key in document)) continue;
		const value = document[key];
		if (!isIntegralNumber(value)) {
			diagnostics.push(diagnostic('invalid_type', `/${key}`, `${key} 必须是整数`));
			continue;
		}
		values[key] = value;
		if (!supported.has(value)) {
			diagnostics.push(
				diagnostic(code, `/${key}`, `不支持的 ${key}：${value}`, {
					supported: [...supported],
				}),
			);
		}
	}
	if (diagnostics.length > 0) return diagnostics;
	if (!('schemaVersion' in values)) {
		return [diagnostic('missing_field', '/schemaVersion', '缺少必需字段 schemaVersion')];
	}
	if (!('engineVersion' in values)) return [];
	const pair = [values.schemaVersion, values.engineVersion];
	if (!(pair[0] === 1 && pair[1] === 1) && !(pair[0] === 2 && pair[1] === 2)) {
		return [
			diagnostic('incompatible_version_pair', '/engineVersion', '版本组合不受支持', {
				pair,
			}),
		];
	}
	return [];
}

export function validateDualDocument(raw: JsonValue): ValidationResult {
	if (!isObject(raw)) {
		return {
			document: null,
			diagnostics: [diagnostic('invalid_document', '', '文档必须是 JSON 对象')],
			valid: false,
		};
	}
	const document = raw as JsonObject;
	const preflight = dualVersionPreflight(document);
	if (preflight.length > 0) {
		return { document: null, diagnostics: sortDiagnostics(preflight), valid: false };
	}
	if (document.schemaVersion === 1) {
		return validateDocument(document);
	}

	const diagnostics: Diagnostic[] = nonFinitePaths(document).map((path) =>
		diagnostic('invalid_value', jsonPointer(path), '数值必须是有限数'),
	);
	if (utf8Size(document) > MAX_DOCUMENT_BYTES) {
		return {
			document: null,
			diagnostics: sortDiagnostics([
				...diagnostics,
				diagnostic('limit_exceeded', '', '文档超过 1 MiB'),
			]),
			valid: false,
		};
	}
	const { validate } = compiledFor(2);
	validate(document);
	diagnostics.push(...mapStructuralErrors(validate.errors ?? []));
	const structural = sortDiagnostics(diagnostics);
	if (structural.length > 0) {
		return { document: null, diagnostics: structural, valid: false };
	}
	const normalized = normalizeV2Document(document);
	if (utf8Size(normalized) > MAX_DOCUMENT_BYTES) {
		return {
			document: null,
			diagnostics: [diagnostic('limit_exceeded', '', '归一化文档超过 1 MiB')],
			valid: false,
		};
	}
	const all = sortDiagnostics([...diagnostics, ...validateNormalized(normalized, 2)]);
	return { document: normalized, diagnostics: all, valid: all.length === 0 };
}

export function validateDualText(text: string): ValidationResult {
	if (new TextEncoder().encode(text).length > MAX_DOCUMENT_BYTES) {
		return {
			document: null,
			diagnostics: [diagnostic('limit_exceeded', '', '原始文本超过 1 MiB')],
			valid: false,
		};
	}
	const parsed = parseRawJson(text);
	if (!parsed.ok) {
		return { document: null, diagnostics: [parsed.diagnostic], valid: false };
	}
	return validateDualDocument(parsed.value);
}

export function validateText(text: string): ValidationResult {
	if (new TextEncoder().encode(text).length > MAX_DOCUMENT_BYTES) {
		return {
			document: null,
			diagnostics: [diagnostic('limit_exceeded', '', '原始文本超过 1 MiB')],
			valid: false,
		};
	}
	const parsed = parseRawJson(text);
	if (!parsed.ok) {
		return { document: null, diagnostics: [parsed.diagnostic], valid: false };
	}
	return validateDocument(parsed.value);
}
