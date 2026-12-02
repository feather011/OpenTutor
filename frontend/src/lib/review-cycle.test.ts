import { describe, expect, it } from 'vitest';

import { reviewCycle } from '@/lib/review-cycle';

describe('reviewCycle', () => {
	it('is due on the planned day without an attempt', () => {
		expect(reviewCycle('2026-12-01', [], '2026-12-01')).toBe('due');
	});

	it('completes on the planned day', () => {
		expect(
			reviewCycle('2026-12-01', [{ answeredAt: '2026-12-01T10:00:00+08:00' }], '2026-12-01'),
		).toBe('completed');
	});

	it('stays completed the next day', () => {
		expect(
			reviewCycle('2026-12-01', [{ answeredAt: '2026-12-01T10:00:00+08:00' }], '2026-12-02'),
		).toBe('completed');
	});

	it('accepts an attempt made after the planned date', () => {
		expect(
			reviewCycle('2026-12-01', [{ answeredAt: '2026-12-02T09:00:00+08:00' }], '2026-12-02'),
		).toBe('completed');
	});

	it('does not count an attempt before the planned date', () => {
		expect(
			reviewCycle('2026-12-02', [{ answeredAt: '2026-12-01T09:00:00+08:00' }], '2026-12-02'),
		).toBe('due');
	});

	it('starts a new cycle when moved to the future', () => {
		expect(
			reviewCycle('2026-12-05', [{ answeredAt: '2026-12-02T09:00:00+08:00' }], '2026-12-02'),
		).toBe('scheduled');
		expect(
			reviewCycle('2026-12-05', [{ answeredAt: '2026-12-02T09:00:00+08:00' }], '2026-12-05'),
		).toBe('due');
	});

	it('ignores malformed attempt timestamps', () => {
		expect(reviewCycle('2026-12-01', [{ answeredAt: 'not-a-date' }], '2026-12-01')).toBe('due');
	});
});
