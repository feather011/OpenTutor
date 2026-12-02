/**
 * 把声明式 AST 转成稳定的可读文本（formula 组件使用）。
 *
 * 只做文本展示，不解析、不求值、不执行 LaTeX 或 HTML。
 */

import type { BinaryOperator, Expression } from './types';

const BINARY_SYMBOLS: Readonly<Record<BinaryOperator, string>> = {
	add: '+',
	sub: '−',
	mul: '×',
	div: '÷',
	pow: '^',
	lt: '<',
	lte: '≤',
	gt: '>',
	gte: '≥',
	eq: '==',
	neq: '≠',
	and: '&&',
	or: '||',
};

function literalText(value: unknown): string {
	if (typeof value === 'string') return JSON.stringify(value);
	if (typeof value === 'boolean') return value ? 'true' : 'false';
	if (typeof value === 'number') return String(value);
	return '?';
}

export function expressionToText(expression: Expression | unknown): string {
	if (expression === null || typeof expression !== 'object' || Array.isArray(expression)) {
		return '?';
	}
	const node = expression as Record<string, unknown>;
	const type = node.type;
	if (type === 'literal') return literalText(node.value);
	if (type === 'variable') return typeof node.id === 'string' ? node.id : '?';
	if (type === 'unary') {
		const operand = expressionToText(node.operand);
		return node.op === 'neg' ? `-(${operand})` : `not (${operand})`;
	}
	if (type === 'binary') {
		const symbol = BINARY_SYMBOLS[node.op as BinaryOperator] ?? '?';
		return `(${expressionToText(node.left)} ${symbol} ${expressionToText(node.right)})`;
	}
	if (type === 'call') {
		const args = Array.isArray(node.args) ? node.args.map(expressionToText).join(', ') : '';
		return `${String(node.name)}(${args})`;
	}
	if (type === 'conditional') {
		return `(${expressionToText(node.condition)} ? ${expressionToText(node.then)} : ${expressionToText(node.else)})`;
	}
	return '?';
}
