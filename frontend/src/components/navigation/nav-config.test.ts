import { describe, expect, it } from 'vitest';

import { activeNavEntry, primaryNav, secondaryNav } from '@/components/navigation/nav-config';

describe('nav-config', () => {
	it('keeps four primary daily destinations', () => {
		expect(primaryNav.map((entry) => entry.title)).toEqual(['今天', '项目', '资料', '复习']);
	});

	it('limits the secondary group to management destinations', () => {
		expect(secondaryNav.map((entry) => entry.to)).toEqual([
			'/plan',
			'/tasks',
			'/knowledge',
			'/mentor',
			'/settings',
		]);
		expect(secondaryNav.some((entry) => entry.to === '/mentor/history')).toBe(false);
		expect(secondaryNav.some((entry) => entry.to === '/lab')).toBe(false);
		expect(secondaryNav.some((entry) => entry.to === '/settings/appearance')).toBe(false);
		expect(secondaryNav.some((entry) => entry.to === '/settings/mentor')).toBe(false);
	});

	it('matches the most specific destination', () => {
		expect(activeNavEntry('/projects/p-1/tasks')?.to).toBe('/projects');
		expect(activeNavEntry('/question-bank/qb-1')?.to).toBe('/question-bank');
		expect(activeNavEntry('/settings/appearance')?.to).toBe('/settings');
		expect(activeNavEntry('/mentor/history')?.to).toBe('/mentor');
		expect(activeNavEntry('/lab')).toBeUndefined();
		expect(activeNavEntry('/unknown')).toBeUndefined();
		expect(activeNavEntry('/')?.to).toBe('/');
	});
});
