import { describe, expect, it } from 'vitest';

import {
	compareDateKeys,
	isOnOrAfter,
	isOnOrBefore,
	localDateKey,
	localDateOfTimestamp,
	parseDateKey,
	todayKey,
} from '@/lib/calendar-date';

describe('calendar-date', () => {
	it('keeps a late local night on the same calendar day', () => {
		expect(localDateKey(new Date(2026, 11, 1, 0, 30))).toBe('2026-12-01');
		expect(todayKey(new Date(2026, 11, 1, 23, 59))).toBe('2026-12-01');
	});

	it('converts an instant to the local calendar day, not the UTC day', () => {
		const lateNight = new Date(2026, 11, 1, 0, 30);
		expect(localDateOfTimestamp(lateNight.toISOString())).toBe('2026-12-01');
	});

	it('rejects malformed keys and timestamps', () => {
		expect(parseDateKey('2026-12-01')).toBeInstanceOf(Date);
		expect(parseDateKey('2026-2-1')).toBeNull();
		expect(parseDateKey(null)).toBeNull();
		expect(localDateOfTimestamp('not-a-date')).toBeNull();
	});

	it('compares calendar keys lexicographically', () => {
		expect(compareDateKeys('2026-12-01', '2026-12-01')).toBe(0);
		expect(compareDateKeys('2026-11-30', '2026-12-01')).toBe(-1);
		expect(compareDateKeys('2026-12-02', '2026-12-01')).toBe(1);
		expect(isOnOrBefore('2026-11-30', '2026-12-01')).toBe(true);
		expect(isOnOrAfter('2026-12-01', '2026-12-01')).toBe(true);
	});
});
