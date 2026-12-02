/**
 * Review-cycle state for one scheduled item.
 *
 * A cycle is completed by any attempt made on or after its planned local date.
 * An attempt before the planned date does not count; rescheduling to a future
 * date therefore starts a new cycle that becomes due on that date.
 */

import { isOnOrAfter, localDateOfTimestamp } from '@/lib/calendar-date';

export type ReviewCycleState = 'scheduled' | 'due' | 'completed';

export function reviewCycle(
	plannedDate: string,
	attempts: ReadonlyArray<{ answeredAt: string }>,
	today: string,
): ReviewCycleState {
	if (isOnOrAfter(plannedDate, today) && plannedDate !== today) {
		return 'scheduled';
	}
	const completed = attempts.some((attempt) => {
		const answeredOn = localDateOfTimestamp(attempt.answeredAt);
		return answeredOn !== null && isOnOrAfter(answeredOn, plannedDate);
	});
	if (completed) return 'completed';
	return isOnOrAfter(today, plannedDate) ? 'due' : 'scheduled';
}
