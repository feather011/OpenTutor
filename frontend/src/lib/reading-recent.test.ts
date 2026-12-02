// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import {
	clearRecentReading,
	readRecentReading,
	writeRecentReading,
} from '@/lib/reading-recent';

const ENTRY = {
	resourceId: 'r-1',
	projectId: 'p-1',
	paragraphId: 'p12',
	scrollTop: 320,
	updatedAt: '2026-12-01T00:00:00.000Z',
};

afterEach(() => window.localStorage.clear());

describe('reading-recent', () => {
	it('isolates pointers by account', () => {
		writeRecentReading('alice', ENTRY);
		expect(readRecentReading('alice')).toEqual(ENTRY);
		expect(readRecentReading('bob')).toBeNull();
	});

	it('ignores malformed payloads', () => {
		window.localStorage.setItem('opentutor.reading-recent.v1.alice', '{not json');
		expect(readRecentReading('alice')).toBeNull();
		window.localStorage.setItem('opentutor.reading-recent.v1.alice', JSON.stringify({}));
		expect(readRecentReading('alice')).toBeNull();
	});

	it('clears only the matching resource when asked', () => {
		writeRecentReading('alice', ENTRY);
		clearRecentReading('alice', 'r-other');
		expect(readRecentReading('alice')).toEqual(ENTRY);
		clearRecentReading('alice', 'r-1');
		expect(readRecentReading('alice')).toBeNull();
	});
});
