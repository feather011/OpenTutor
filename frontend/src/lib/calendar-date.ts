/**
 * Calendar-date helpers shared by today, plan and review surfaces.
 *
 * A calendar date is a `YYYY-MM-DD` key in the learner's local timezone. It is
 * deliberately not derived from `toISOString()`, which would turn a late-night
 * local date into the previous UTC day.
 */

/** Local calendar key for a Date. */
export function localDateKey(date: Date = new Date()): string {
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, '0');
	const day = String(date.getDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
}

/** Today's local calendar key. */
export function todayKey(now: Date = new Date()): string {
	return localDateKey(now);
}

/** Local calendar key for an instant; invalid input returns null. */
export function localDateOfTimestamp(value: string | null | undefined): string | null {
	if (!value) return null;
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? null : localDateKey(date);
}

/** Parse a calendar key as local midnight; invalid input returns null. */
export function parseDateKey(value: string | null | undefined): Date | null {
	if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
	const parsed = new Date(`${value}T00:00:00`);
	return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Compare two calendar keys lexicographically (valid for `YYYY-MM-DD`). */
export function compareDateKeys(left: string, right: string): number {
	if (left === right) return 0;
	return left < right ? -1 : 1;
}

export function isOnOrBefore(left: string, right: string): boolean {
	return compareDateKeys(left, right) <= 0;
}

export function isOnOrAfter(left: string, right: string): boolean {
	return compareDateKeys(left, right) >= 0;
}
