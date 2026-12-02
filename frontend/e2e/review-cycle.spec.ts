import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

/**
 * Review cycles use the planned local date: an attempt on or after it completes
 * the cycle, while rescheduling to a future date starts a new one.
 */

test.use({ timezoneId: 'Asia/Shanghai' });

const DEMO = { username: 'demo', password: 'dev-password' } as const;
const CSV = 'prompt,options,correct_index,explanation\nE2E 周期题,甲|乙,0,解析\n';
const createdProjects: string[] = [];

test.afterEach(async () => {
	await cleanupTestData(DEMO, { projectIds: createdProjects.splice(0) });
});

async function login(page: Page): Promise<void> {
	await page.goto('/login');
	await page.locator('#username').fill(DEMO.username);
	await page.locator('#password').fill(DEMO.password);
	await page.getByRole('button', { name: '登录' }).click();
	await expect(page).toHaveURL(/\/$/);
}

test('计划日或之后作答完成本轮；改到未来日期才重新到期', async ({ page }) => {
	await page.clock.setFixedTime(new Date('2026-12-01T02:00:00Z')); // 10:00 +08
	await login(page);

	const project = await page.request.post('/api/projects', {
		data: { name: `E2E 复习周期 ${Date.now()}` },
	});
	expect(project.status()).toBe(201);
	const projectId = ((await project.json()) as { id: string }).id;
	createdProjects.push(projectId);

	const imported = await page.request.post(
		`/api/question-bank/imports?projectId=${projectId}`,
		{ headers: { 'content-type': 'text/csv; charset=utf-8' }, data: CSV },
	);
	expect(imported.status()).toBe(201);
	const items = await page.request.get(`/api/question-bank/items?projectId=${projectId}`);
	const itemId = ((await items.json()) as { items: Array<{ id: string }> }).items[0]?.id;
	expect(itemId).toBeTruthy();

	const added = await page.request.post('/api/review-items', {
		data: { bankItemId: itemId, plannedDate: '2026-12-01' },
	});
	expect(added.status()).toBe(201);
	const reviewId = ((await added.json()) as { id: string }).id;

	await page.goto('/question-bank');
	await expect(page.getByTestId('review-due')).toContainText('E2E 周期题');

	const attempted = await page.request.post(`/api/question-bank/items/${itemId}/attempts`, {
		data: { selectedIndex: 0 },
	});
	expect(attempted.status()).toBe(201);

	await page.reload();
	await expect(page.getByTestId('review-due')).not.toContainText('E2E 周期题');

	// Next day: still completed; it must not come back automatically.
	await page.clock.setFixedTime(new Date('2026-12-02T02:00:00Z'));
	await page.reload();
	await expect(page.getByTestId('review-due')).not.toContainText('E2E 周期题');

	// Moving to a future date starts a new cycle; the earlier attempt does not count.
	const moved = await page.request.patch(`/api/review-items/${reviewId}`, {
		data: { plannedDate: '2026-12-05' },
	});
	expect(moved.status()).toBe(200);
	await page.clock.setFixedTime(new Date('2026-12-05T02:00:00Z'));
	await page.reload();
	await expect(page.getByTestId('review-due')).toContainText('E2E 周期题');
});
