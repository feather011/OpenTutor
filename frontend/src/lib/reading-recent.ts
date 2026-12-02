/**
 * Per-account "continue reading" pointer.
 *
 * The per-resource position remains the source for restoring scrollTop; this
 * pointer only selects which resource 今天 offers. It is local convenience,
 * never learning evidence, and is scoped by account id.
 */

const PREFIX = 'opentutor.reading-recent.v1';

export interface RecentReading {
	resourceId: string;
	projectId: string;
	paragraphId?: string;
	scrollTop: number;
	updatedAt: string;
}

function keyFor(userId: string): string {
	return `${PREFIX}.${userId}`;
}

function isRecentReading(value: unknown): value is RecentReading {
	if (typeof value !== 'object' || value === null) return false;
	const record = value as Record<string, unknown>;
	return (
		typeof record.resourceId === 'string' &&
		typeof record.projectId === 'string' &&
		typeof record.updatedAt === 'string' &&
		(record.paragraphId === undefined || typeof record.paragraphId === 'string') &&
		typeof record.scrollTop === 'number' &&
		Number.isFinite(record.scrollTop)
	);
}

export function readRecentReading(userId: string | null | undefined): RecentReading | null {
	if (!userId) return null;
	try {
		const raw = window.localStorage.getItem(keyFor(userId));
		if (!raw) return null;
		const parsed: unknown = JSON.parse(raw);
		return isRecentReading(parsed) ? parsed : null;
	} catch {
		return null;
	}
}

export function writeRecentReading(userId: string | null | undefined, value: RecentReading): void {
	if (!userId) return;
	try {
		window.localStorage.setItem(keyFor(userId), JSON.stringify(value));
	} catch {
		// localStorage is optional; reading still works without it.
	}
}

/** Clear the pointer, optionally only when it still points at `resourceId`. */
export function clearRecentReading(userId: string | null | undefined, resourceId?: string): void {
	if (!userId) return;
	try {
		if (resourceId) {
			const current = readRecentReading(userId);
			if (current && current.resourceId !== resourceId) return;
		}
		window.localStorage.removeItem(keyFor(userId));
	} catch {
		// ignore storage failures
	}
}
