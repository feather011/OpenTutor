/**
 * AST 求值器：共享 golden vectors + 限制/安全用例。
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { evaluateExpression, type EvaluationContext, type EvaluationValue } from './evaluator';
import { SUPPORTED_ENGINE_VERSION, SUPPORTED_SCHEMA_VERSION } from './limits';

const FIXTURE_ROOT = fileURLToPath(new URL('../../../../fixtures/exploration/', import.meta.url));
const GOLDEN = JSON.parse(readFileSync(`${FIXTURE_ROOT}golden-vectors.json`, 'utf8')) as {
	fixtureVersion: number;
	schemaVersion: number;
	engineVersion: number;
	expressions: Array<{
		name: string;
		expression: unknown;
		context?: Record<string, EvaluationValue>;
		allowDt?: boolean;
		value?: EvaluationValue;
		error?: { code: string; path?: string };
	}>;
};

function closeEnough(actual: EvaluationValue, expected: EvaluationValue): boolean {
	if (typeof actual !== 'number' || typeof expected !== 'number') return actual === expected;
	const difference = Math.abs(actual - expected);
	return (
		difference <= 1e-9 || difference <= 1e-9 * Math.max(Math.abs(actual), Math.abs(expected), 1)
	);
}

function literal(value: number | boolean | string) {
	return { type: 'literal' as const, value };
}

function add(left: unknown, right: unknown) {
	return { type: 'binary' as const, op: 'add' as const, left, right };
}

function validateDeep(expression: unknown): boolean {
	return evaluateExpression(expression).ok;
}

describe('golden expression vectors', () => {
	it('fixture versions match the runtime', () => {
		expect(GOLDEN.schemaVersion).toBe(SUPPORTED_SCHEMA_VERSION);
		expect(GOLDEN.engineVersion).toBe(SUPPORTED_ENGINE_VERSION);
		expect(GOLDEN.fixtureVersion).toBe(3);
	});

	it.each(GOLDEN.expressions)('$name', (testCase) => {
		const context: EvaluationContext = { variables: testCase.context ?? {} };
		const result = evaluateExpression(testCase.expression, context, {
			allowDt: testCase.allowDt ?? false,
		});
		if (testCase.error !== undefined) {
			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.diagnostic.code).toBe(testCase.error.code);
				if (testCase.error.path !== undefined) {
					expect(result.diagnostic.path).toBe(testCase.error.path);
				}
			}
			return;
		}
		expect(result.ok).toBe(true);
		if (result.ok) expect(closeEnough(result.value, testCase.value as EvaluationValue)).toBe(true);
	});
});

describe('expression limits', () => {
	it('rejects an expression deeper than 20', () => {
		let expression: unknown = literal(1);
		for (let index = 0; index < 21; index += 1) {
			expression = { type: 'unary', op: 'neg', operand: expression };
		}
		const result = evaluateExpression(expression);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.diagnostic.code).toBe('expression_too_deep');
	});

	it('accepts an expression exactly 20 levels deep', () => {
		let expression: unknown = literal(1);
		for (let index = 0; index < 19; index += 1) {
			expression = { type: 'unary', op: 'neg', operand: expression };
		}
		expect(validateDeep(expression)).toBe(true);
	});

	it('rejects an expression with more than 200 nodes', () => {
		let nodes: unknown[] = Array.from({ length: 101 }, () => literal(1));
		while (nodes.length > 1) {
			const merged: unknown[] = [];
			for (let index = 0; index < nodes.length; index += 2) {
				merged.push(
					index + 1 < nodes.length ? add(nodes[index], nodes[index + 1]) : nodes[index],
				);
			}
			nodes = merged;
		}
		const result = evaluateExpression(nodes[0]);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.diagnostic.code).toBe('expression_too_large');
	});

	it('accepts an expression with exactly 200 nodes', () => {
		let nodes: unknown[] = Array.from({ length: 100 }, () => literal(1));
		while (nodes.length > 1) {
			const merged: unknown[] = [];
			for (let index = 0; index < nodes.length; index += 2) {
				merged.push(
					index + 1 < nodes.length ? add(nodes[index], nodes[index + 1]) : nodes[index],
				);
			}
			nodes = merged;
		}
		const expression = { type: 'unary', op: 'neg', operand: nodes[0] };
		expect(validateDeep(expression)).toBe(true);
	});
});

describe('safety and diagnostics', () => {
	it('rejects non-finite literals', () => {
		const result = evaluateExpression(literal(Number.NaN));
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.diagnostic.code).toBe('non_finite');
	});

	it('does not treat prototype properties as allowed functions', () => {
		for (const name of ['constructor', 'toString', '__proto__', 'valueOf']) {
			const result = evaluateExpression({ type: 'call', name, args: [literal(1)] });
			expect(result.ok).toBe(false);
			if (!result.ok) expect(result.diagnostic.code).toBe('unknown_function');
		}
	});

	it('does not read prototype properties as variables', () => {
		for (const identifier of ['constructor', '__proto__', 'toString']) {
			const result = evaluateExpression({ type: 'variable', id: identifier }, { variables: {} });
			expect(result.ok).toBe(false);
			if (!result.ok) expect(result.diagnostic.code).toBe('unknown_variable');
		}
	});

	it('reports errors under the provided path prefix', () => {
		const result = evaluateExpression(
			{ type: 'variable', id: 'missing' },
			{ variables: {} },
			{ path: ['stateVariables', 0, 'update'] },
		);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.diagnostic.path).toBe('/stateVariables/0/update/id');
	});

	it('short-circuits before evaluating the unreachable branch', () => {
		const result = evaluateExpression({
			type: 'binary',
			op: 'and',
			left: literal(false),
			right: { type: 'variable', id: 'missing' },
		});
		expect(result).toEqual({ ok: true, value: false });
	});

	it('evaluates function arguments left to right', () => {
		const result = evaluateExpression({
			type: 'call',
			name: 'max',
			args: [{ type: 'variable', id: 'missing' }, literal(1)],
		});
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.diagnostic.code).toBe('unknown_variable');
	});
});
