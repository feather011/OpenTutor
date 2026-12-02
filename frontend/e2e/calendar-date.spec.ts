import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

/**
 * Review dates are calendar days in the learner's timezone. A late-night add
 * must not fall back to the previous UTC day, and a page kept open across
 * midnight must use the new local day unless the learner chose a date.
 */

test.use({ timezoneId: 'Asia/Shanghai' });

const DEMO = { username: 'demo', password: 'dev-password' } as const;
const createdProjects: string[] = [];
const REVIEW_CSV = 'prompt,options,correct_index,explanation\nE2E 日期题,甲|乙,0,解析\n';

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

async function createBankItem(page: Page): Promise<{ projectId: string; itemId: string }> {
	const project = await page.request.post('/api/projects', {
		data: { name: `E2E 复习日期 ${Date.now()}` },
	});
	expect(project.status()).toBe(201);
	const projectId = ((await project.json()) as { id: string }).id;
	createdProjects.push(projectId);

	const imported = await page.request.post(
		`/api/question-bank/imports?projectId=${projectId}`,
		{ headers: { 'content-type': 'text/csv; charset=utf-8' }, data: REVIEW_CSV },
	);
	expect(imported.status()).toBe(201);

	const items = await page.request.get(`/api/question-bank/items?projectId=${projectId}`);
	expect(items.ok()).toBeTruthy();
	const itemId = ((await items.json()) as { items: Array<{ id: string }> }).items[0]?.id;
	expect(itemId).toBeTruthy();
	return { projectId, itemId: itemId as string };
}

async function storedReviewDate(page: Page, projectId: string): Promise<string | undefined> {
	const items = await page.request.get(`/api/question-bank/items?projectId=${projectId}`);
	const body = (await items.json()) as {
		items: Array<{ review?: { plannedDate: string } | null }>;
	};
	return body.items[0]?.review?.plannedDate;
}

test('凌晨加入复习使用本地日历日，而不是 UTC 日', async ({ page }) => {
	// 2026-11-30 16:30 UTC = 2026-12-01 00:30 in Asia/Shanghai.
	await page.clock.setFixedTime(new Date('2026-11-30T16:30:00Z'));
	await login(page);
	const { projectId } = await createBankItem(page);

	await page.goto(`/question-bank?projectId=${projectId}&view=manage`);
	const date = page.getByLabel('复习日期');
	await expect(date).toHaveValue('2026-12-01');

	await page.getByTestId('review-add').click();
	await expect(page.getByTestId('review-add')).toHaveText('已在待复习');
	await expect(date).toHaveValue('2026-12-01');
	expect(await storedReviewDate(page, projectId)).toBe('2026-12-01');
});

test('页面跨午夜不刷新时，提交使用新的本地今天', async ({ page }) => {
	// Open at 23:50 on Dec 1, submit at 00:10 on Dec 2 (Asia/Shanghai).
	await page.clock.setFixedTime(new Date('2026-12-01T15:50:00Z'));
	await login(page);
	const { projectId } = await createBankItem(page);
	await page.goto(`/question-bank?projectId=${projectId}&view=manage`);
	const date = page.getByLabel('复习日期');
	await expect(date).toHaveValue('2026-12-01');

	await page.clock.setFixedTime(new Date('2026-12-01T16:10:00Z'));
	await page.getByTestId('review-add').click();
	await expect(page.getByTestId('review-add')).toHaveText('已在待复习');
	await expect(date).toHaveValue('2026-12-02');
	expect(await storedReviewDate(page, projectId)).toBe('2026-12-02');
});

test('用户明确选过的日期跨午夜后保持不变', async ({ page }) => {
	await page.clock.setFixedTime(new Date('2026-12-01T15:50:00Z'));
	await login(page);
	const { projectId } = await createBankItem(page);
	await page.goto(`/question-bank?projectId=${projectId}&view=manage`);

	await page.getByLabel('复习日期').fill('2026-12-05');
	await page.clock.setFixedTime(new Date('2026-12-01T16:10:00Z'));
	await page.getByTestId('review-add').click();
	await expect(page.getByTestId('review-add')).toHaveText('已在待复习');
	await expect(page.getByLabel('复习日期')).toHaveValue('2026-12-05');
	expect(await storedReviewDate(page, projectId)).toBe('2026-12-05');
});
