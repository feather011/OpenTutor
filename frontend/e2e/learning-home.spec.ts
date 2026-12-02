import fs from 'node:fs';
import path from 'node:path';

import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

/**
 * 今天页的主线：短笔记打开后即可继续阅读；到期复习可直接开始并完成。
 */

const DEMO = { username: 'demo', password: 'dev-password' } as const;
const SHORT_NOTE = path.resolve('e2e/fixtures/reading-links-a.md');
const LONG_NOTE = path.resolve('e2e/fixtures/reading-long.md');
const createdProjects: string[] = [];
const createdResources: string[] = [];

function localToday(): string {
	const now = new Date();
	return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
		now.getDate(),
	).padStart(2, '0')}`;
}

test.afterEach(async () => {
	await cleanupTestData(DEMO, {
		projectIds: createdProjects.splice(0),
		resourceIds: createdResources.splice(0),
	});
});

async function login(page: Page): Promise<void> {
	await page.goto('/login');
	await page.locator('#username').fill(DEMO.username);
	await page.locator('#password').fill(DEMO.password);
	await page.getByRole('button', { name: '登录' }).click();
	await expect(page).toHaveURL(/\/$/);
}

	test('从首页继续读长文时恢复离开时的滚动位置', async ({ page }) => {
		await login(page);
		const project = await page.request.post('/api/projects', {
			data: { name: `E2E 长文续读 ${Date.now()}` },
		});
		expect(project.status()).toBe(201);
		const projectId = ((await project.json()) as { id: string }).id;
		createdProjects.push(projectId);

		const uploaded = await page.request.post(
			`/api/resources/import?filename=reading-long.md&projectId=${projectId}`,
			{
				headers: { 'content-type': 'application/octet-stream' },
				data: fs.readFileSync(LONG_NOTE),
			},
		);
		expect(uploaded.status()).toBe(201);
		const resourceId = ((await uploaded.json()) as { id: string }).id;
		createdResources.push(resourceId);

		await page.goto(`/read/${resourceId}?projectId=${projectId}`);
		const pane = page.getByTestId('reading-pane');
		await expect(page.locator('[data-paragraph-id="p50"]')).toBeVisible();
		await page.locator('[data-paragraph-id="p50"]').scrollIntoViewIfNeeded();
		await page.waitForTimeout(400);
		const before = await pane.evaluate((element) => element.scrollTop);
		expect(before).toBeGreaterThan(0);

		await page.goto('/');
		const link = page.getByRole('link', { name: /继续阅读/ });
		await expect(link).toHaveAttribute(
			'href',
			new RegExp(`/read/${resourceId}\\?projectId=${projectId}$`),
		);
		await link.click();
		await expect(page.getByTestId('reading-pane')).toBeVisible();
		await expect(page.locator('[data-paragraph-id="p50"]')).toBeInViewport();
		await expect
			.poll(() => page.getByTestId('reading-pane').evaluate((element) => element.scrollTop))
			.toBeGreaterThan(before - 5);
	});

test('打开短笔记后首页可继续阅读，到期复习可直接复练并完成', async ({ page }) => {
	await login(page);
	const project = await page.request.post('/api/projects', {
		data: { name: `E2E 今天 ${Date.now()}` },
	});
	expect(project.status()).toBe(201);
	const projectId = ((await project.json()) as { id: string }).id;
	createdProjects.push(projectId);

	const uploaded = await page.request.post(
		`/api/resources/import?filename=reading-links-a.md&projectId=${projectId}`,
		{
			headers: { 'content-type': 'application/octet-stream' },
			data: fs.readFileSync(SHORT_NOTE),
		},
	);
	expect(uploaded.status()).toBe(201);
	const resource = (await uploaded.json()) as { id: string; title: string };
	createdResources.push(resource.id);

	// Open the short note and return home without scrolling.
	await page.goto(`/read/${resource.id}?projectId=${projectId}`);
	await expect(page.locator('[data-paragraph-id="p0"]')).toBeVisible();
	await page.goto('/');
	await expect(page.getByTestId('continue-reading')).toContainText(resource.title);
	const continueLink = page.getByRole('link', { name: /继续阅读/ });
	await expect(continueLink).toHaveAttribute(
		'href',
		new RegExp(`/read/${resource.id}\\?projectId=${projectId}`),
	);
	await continueLink.click();
	await expect(page.getByTestId('reading-pane')).toBeVisible();

	// A review planned today is actionable from the home page.
	const csv = 'prompt,options,correct_index,explanation\nE2E 今天复习题,甲|乙,0,解析\n';
	const imported = await page.request.post(
		`/api/question-bank/imports?projectId=${projectId}`,
		{ headers: { 'content-type': 'text/csv; charset=utf-8' }, data: csv },
	);
	expect(imported.status()).toBe(201);
	const items = await page.request.get(`/api/question-bank/items?projectId=${projectId}`);
	const itemId = ((await items.json()) as { items: Array<{ id: string }> }).items[0]?.id;
	expect(itemId).toBeTruthy();
	const added = await page.request.post('/api/review-items', {
		data: { bankItemId: itemId, plannedDate: localToday() },
	});
	expect(added.status()).toBe(201);

	await page.goto('/');
	const due = page.getByTestId('home-review-item');
	await expect(due).toContainText('E2E 今天复习题');
	await due.getByRole('link', { name: '开始复练' }).click();
	await expect(page).toHaveURL(new RegExp(`/question-bank/${itemId}`));

	const attempted = await page.request.post(`/api/question-bank/items/${itemId}/attempts`, {
		data: { selectedIndex: 0 },
	});
	expect(attempted.status()).toBe(201);
	await page.goto('/');
	await expect(page.getByTestId('home-review-item')).toHaveCount(0);
});
