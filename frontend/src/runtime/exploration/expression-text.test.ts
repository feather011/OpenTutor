import { describe, expect, it } from 'vitest';

import { expressionToText } from './expression-text';

describe('canonical expression text', () => {
	it('renders literals and variables', () => {
		expect(expressionToText({ type: 'literal', value: 2 })).toBe('2');
		expect(expressionToText({ type: 'literal', value: true })).toBe('true');
		expect(expressionToText({ type: 'literal', value: 'a' })).toBe('"a"');
		expect(expressionToText({ type: 'variable', id: 'x' })).toBe('x');
	});

	it('renders unary, binary and calls', () => {
		expect(
			expressionToText({
				type: 'unary',
				op: 'neg',
				operand: { type: 'variable', id: 'x' },
			}),
		).toBe('-(x)');
		expect(
			expressionToText({
				type: 'binary',
				op: 'pow',
				left: { type: 'variable', id: 'a' },
				right: { type: 'literal', value: 2 },
			}),
		).toBe('(a ^ 2)');
		expect(
			expressionToText({
				type: 'call',
				name: 'sqrt',
				args: [{ type: 'variable', id: 'x' }],
			}),
		).toBe('sqrt(x)');
	});

	it('renders conditionals', () => {
		expect(
			expressionToText({
				type: 'conditional',
				condition: { type: 'variable', id: 'flag' },
				then: { type: 'literal', value: 1 },
				else: { type: 'literal', value: 2 },
			}),
		).toBe('(flag ? 1 : 2)');
	});

	it('renders unsupported nodes as a question mark instead of throwing', () => {
		expect(expressionToText({ type: 'member' })).toBe('?');
	});
});
