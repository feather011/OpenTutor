/**
 * 探索文档 v1 的纯函数表达式求值器。
 *
 * 契约约束：
 * - 只解释已校验的标签联合 AST，不执行任何字符串代码；
 * - 不使用 `eval` / `new Function` / 动态属性访问；
 * - 数值语义与诊断码遵循 Phase 1 Contract §3/§4；
 * - 每个表达式独立求值，第一个错误终止该表达式。
 */

import { jsonPointer, type Diagnostic } from './diagnostics';
import { expressionChildren, FUNCTION_ARITIES } from './expression-spec';
import { MAX_EXPRESSION_DEPTH, MAX_EXPRESSION_NODES } from './limits';

export type EvaluationValue = number | boolean | string;

export interface EvaluationContext {
	/** 已声明变量的运行时值；`dt` 只有在 `allowDt` 为真时才可解析。 */
	readonly variables?: Readonly<Record<string, EvaluationValue>>;
}

export interface EvaluationOptions {
	/** 诊断路径前缀，例如 `/stateVariables/0/update`。 */
	readonly path?: readonly (string | number)[];
	/** 只有 `stateVariables[].update` 允许读取 `dt`。 */
	readonly allowDt?: boolean;
}

export type EvaluationResult =
	| { readonly ok: true; readonly value: EvaluationValue }
	| { readonly ok: false; readonly diagnostic: Diagnostic };

type JsonObject = Record<string, unknown>;

class EvaluationFault extends Error {
	readonly diagnostic: Diagnostic;

	constructor(code: string, path: readonly (string | number)[], message: string) {
		super(message);
		this.name = 'EvaluationFault';
		this.diagnostic = { code, path: jsonPointer(path), message };
	}
}

function fail(
	code: string,
	path: readonly (string | number)[],
	message: string,
): never {
	throw new EvaluationFault(code, path, message);
}

function isObject(value: unknown): value is JsonObject {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function measure(expression: unknown): { nodes: number; depth: number } {
	let nodes = 0;
	let depth = 0;
	const stack: Array<{ node: unknown; level: number }> = [{ node: expression, level: 1 }];
	while (stack.length > 0) {
		const current = stack.pop();
		if (current === undefined) break;
		if (!isObject(current.node)) continue;
		nodes += 1;
		depth = Math.max(depth, current.level);
		for (const child of expressionChildren(current.node)) {
			stack.push({ node: child, level: current.level + 1 });
		}
	}
	return { nodes, depth };
}

function numeric(value: EvaluationValue, path: readonly (string | number)[]): number {
	if (typeof value !== 'number') {
		fail('type_mismatch', path, '需要数字');
	}
	if (!Number.isFinite(value)) {
		fail('non_finite', path, '计算产生了非有限数值');
	}
	return value;
}

function boolean(value: EvaluationValue, path: readonly (string | number)[]): boolean {
	if (typeof value !== 'boolean') {
		fail('type_mismatch', path, '需要布尔值');
	}
	return value;
}

function finiteResult(value: number, path: readonly (string | number)[]): number {
	if (!Number.isFinite(value)) {
		fail('non_finite', path, '计算产生了非有限数值');
	}
	return value;
}

function lookup(
	identifier: string,
	variables: Readonly<Record<string, EvaluationValue>>,
	allowDt: boolean,
	path: readonly (string | number)[],
): EvaluationValue {
	if (identifier === 'dt' && !allowDt) {
		fail('unknown_variable', [...path, 'id'], 'dt 只能在 stateVariables.update 中使用');
	}
	if (!Object.prototype.hasOwnProperty.call(variables, identifier)) {
		fail('unknown_variable', [...path, 'id'], `未声明的变量：${identifier}`);
	}
	const value = variables[identifier];
	if (
		typeof value !== 'number' &&
		typeof value !== 'boolean' &&
		typeof value !== 'string'
	) {
		fail('type_mismatch', [...path, 'id'], `变量 ${identifier} 的值类型无效`);
	}
	if (typeof value === 'number' && !Number.isFinite(value)) {
		fail('non_finite', [...path, 'id'], `变量 ${identifier} 不是有限数值`);
	}
	return value;
}

function evaluateNode(
	expression: unknown,
	variables: Readonly<Record<string, EvaluationValue>>,
	allowDt: boolean,
	path: readonly (string | number)[],
): EvaluationValue {
	if (!isObject(expression)) {
		fail('invalid_value', path, '表达式必须是对象');
	}
	const type = expression.type;
	if (type === 'literal') {
		const value = expression.value;
		if (typeof value === 'number') {
			if (!Number.isFinite(value)) fail('non_finite', [...path, 'value'], '字面量必须是有限数');
			return value;
		}
		if (typeof value === 'boolean' || typeof value === 'string') return value;
		fail('invalid_value', [...path, 'value'], '不支持的字面量类型');
	}
	if (type === 'variable') {
		const identifier = expression.id;
		if (typeof identifier !== 'string') {
			fail('invalid_value', [...path, 'id'], '变量引用需要字符串 id');
		}
		return lookup(identifier, variables, allowDt, path);
	}
	if (type === 'unary') {
		const operand = evaluateNode(expression.operand, variables, allowDt, [...path, 'operand']);
		if (expression.op === 'neg') {
			return finiteResult(-numeric(operand, [...path, 'operand']), path);
		}
		if (expression.op === 'not') {
			return !boolean(operand, [...path, 'operand']);
		}
		fail('invalid_value', [...path, 'op'], '不支持的一元运算符');
	}
	if (type === 'binary') {
		const operator = expression.op;
		if (operator === 'and' || operator === 'or') {
			const left = boolean(
				evaluateNode(expression.left, variables, allowDt, [...path, 'left']),
				[...path, 'left'],
			);
			if (operator === 'and' && !left) return false;
			if (operator === 'or' && left) return true;
			return boolean(
				evaluateNode(expression.right, variables, allowDt, [...path, 'right']),
				[...path, 'right'],
			);
		}
		const left = evaluateNode(expression.left, variables, allowDt, [...path, 'left']);
		const right = evaluateNode(expression.right, variables, allowDt, [...path, 'right']);
		if (operator === 'eq' || operator === 'neq') {
			if (typeof left !== typeof right) {
				fail('type_mismatch', path, '相等比较要求两侧类型相同');
			}
			return operator === 'eq' ? left === right : left !== right;
		}
		const leftNumber = numeric(left, [...path, 'left']);
		const rightNumber = numeric(right, [...path, 'right']);
		if (operator === 'lt') return leftNumber < rightNumber;
		if (operator === 'lte') return leftNumber <= rightNumber;
		if (operator === 'gt') return leftNumber > rightNumber;
		if (operator === 'gte') return leftNumber >= rightNumber;
		if (operator === 'add') return finiteResult(leftNumber + rightNumber, path);
		if (operator === 'sub') return finiteResult(leftNumber - rightNumber, path);
		if (operator === 'mul') return finiteResult(leftNumber * rightNumber, path);
		if (operator === 'div') {
			if (rightNumber === 0) fail('division_by_zero', path, '除数为零');
			return finiteResult(leftNumber / rightNumber, path);
		}
		if (operator === 'pow') {
			if (leftNumber === 0 && rightNumber < 0) {
				fail('domain_error', path, '0 不能取负指数');
			}
			if (leftNumber < 0 && !Number.isInteger(rightNumber)) {
				fail('domain_error', path, '负数底数需要整数指数');
			}
			return finiteResult(Math.pow(leftNumber, rightNumber), path);
		}
		fail('invalid_value', [...path, 'op'], '不支持的二元运算符');
	}
	if (type === 'conditional') {
		const condition = boolean(
			evaluateNode(expression.condition, variables, allowDt, [...path, 'condition']),
			[...path, 'condition'],
		);
		return evaluateNode(
			condition ? expression.then : expression.else,
			variables,
			allowDt,
			[path, condition ? 'then' : 'else'].flat(),
		);
	}
	if (type === 'call') {
		const name = expression.name;
		if (typeof name !== 'string' || !Object.hasOwn(FUNCTION_ARITIES, name)) {
			fail('unknown_function', [...path, 'name'], `不支持的函数：${String(name)}`);
		}
		const args = expression.args;
		if (!Array.isArray(args)) {
			fail('invalid_value', [...path, 'args'], '函数参数必须是数组');
		}
		const [low, high] = FUNCTION_ARITIES[name];
		if (args.length < low || args.length > high) {
			fail('invalid_arity', path, `${name} 需要 ${low}..${high} 个参数`);
		}
		const values = args.map((argument, index) =>
			numeric(
				evaluateNode(argument, variables, allowDt, [...path, 'args', index]),
				[...path, 'args', index],
			),
		);
		if (name === 'abs') return finiteResult(Math.abs(values[0]), path);
		if (name === 'min') return Math.min(...values);
		if (name === 'max') return Math.max(...values);
		if (name === 'sqrt') {
			if (values[0] < 0) fail('domain_error', path, 'sqrt 需要非负输入');
			return finiteResult(Math.sqrt(values[0]), path);
		}
		if (name === 'exp') return finiteResult(Math.exp(values[0]), path);
		if (name === 'ln') {
			if (values[0] <= 0) fail('domain_error', path, 'ln 需要正数输入');
			return finiteResult(Math.log(values[0]), path);
		}
		if (name === 'log10') {
			if (values[0] <= 0) fail('domain_error', path, 'log10 需要正数输入');
			return finiteResult(Math.log10(values[0]), path);
		}
		if (name === 'sin') return finiteResult(Math.sin(values[0]), path);
		if (name === 'cos') return finiteResult(Math.cos(values[0]), path);
		if (name === 'tan') return finiteResult(Math.tan(values[0]), path);
		if (name === 'clamp') {
			if (values[1] > values[2]) fail('invalid_range', path, 'clamp 下界大于上界');
			return finiteResult(Math.min(Math.max(values[0], values[1]), values[2]), path);
		}
		fail('unknown_function', [...path, 'name'], `不支持的函数：${name}`);
	}
	fail('invalid_value', [...path, 'type'], '不支持的 AST 节点');
}

export function evaluateExpression(
	expression: unknown,
	context: EvaluationContext = {},
	options: EvaluationOptions = {},
): EvaluationResult {
	const path = options.path ?? [];
	const variables = context.variables ?? {};
	const allowDt = options.allowDt ?? false;
	try {
		const { nodes, depth } = measure(expression);
		if (depth > MAX_EXPRESSION_DEPTH) {
			fail('expression_too_deep', path, `表达式深度 ${depth} 超过 ${MAX_EXPRESSION_DEPTH}`);
		}
		if (nodes > MAX_EXPRESSION_NODES) {
			fail('expression_too_large', path, `表达式节点数 ${nodes} 超过 ${MAX_EXPRESSION_NODES}`);
		}
		return { ok: true, value: evaluateNode(expression, variables, allowDt, path) };
	} catch (error) {
		if (error instanceof EvaluationFault) {
			return { ok: false, diagnostic: error.diagnostic };
		}
		throw error;
	}
}
