import { describe, expect, it } from 'vitest';

import { decimalsForStep, formatDisplayValue } from './format';

describe('display formatting', () => {
	it('uses fixed precision without locale separators', () => {
		expect(formatDisplayValue(1234.5678, 2)).toBe('1234.57');
		expect(formatDisplayValue(0.5, 0)).toBe('1');
	});

	it('appends the unit only when a value exists', () => {
		expect(formatDisplayValue(2.5, 1, 'm/s')).toBe('2.5 m/s');
		expect(formatDisplayValue(undefined, 2, 'm')).toBe('—');
	});

	it('normalizes negative zero', () => {
		expect(formatDisplayValue(-0, 2)).toBe('0.00');
	});

	it('formats booleans and strings', () => {
		expect(formatDisplayValue(true, 2)).toBe('是');
		expect(formatDisplayValue(false, 2)).toBe('否');
		expect(formatDisplayValue('active', 2)).toBe('active');
	});

	it('derives slider decimals from the step hint', () => {
		expect(decimalsForStep(0.01)).toBe(2);
		expect(decimalsForStep(0.1)).toBe(1);
		expect(decimalsForStep(1)).toBe(0);
		expect(decimalsForStep(0.25)).toBe(2);
		expect(decimalsForStep(undefined)).toBe(2);
		expect(decimalsForStep(0.0000001)).toBe(6);
	});
});
