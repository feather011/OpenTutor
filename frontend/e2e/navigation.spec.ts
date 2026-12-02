import fs from 'node:fs';
import path from 'node:path';

import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

/**
 * Mobile shell regression: the navigation trigger must be reachable outside the
 * closed sidebar sheet, including after scrolling a long reading page.
 */

const DEMO = { username: 'demo', password: 'dev-password' } as const;
const LONG_NOTE = path.resolve('e2e/fixtures/reading-long.md');
const createdProjects: string[] = [];
const createdResources: string[] = [];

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

test('390px 下可以打开全局菜单并从菜单导航', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 800 });
	await login(page);

	const trigger = page.getByTestId('mobile-nav-trigger');
	await expect(trigger).toBeVisible();
	await trigger.click();

	const sheet = page.getByRole('dialog');
	await expect(sheet).toBeVisible();
	await expect(sheet.getByRole('link', { name: '资料' })).toBeVisible();
	// Management entries are collapsed by default and can be toggled.
	await expect(sheet.getByRole('link', { name: '学习计划' })).toHaveCount(0);
	await sheet.getByRole('button', { name: '管理功能' }).click();
	await expect(sheet.getByRole('link', { name: '学习计划' })).toBeVisible();
	await sheet.getByRole('button', { name: '管理功能' }).click();
	await expect(sheet.getByRole('link', { name: '学习计划' })).toHaveCount(0);

	await sheet.getByRole('link', { name: '资料' }).click();
	await expect(page).toHaveURL(/\/library/);
	await expect(sheet).toHaveCount(0);
	await expect(trigger).toBeVisible();
});

test('管理入口保留直达地址，设置页承载主题与模型', async ({ page }) => {
	await login(page);

	for (const route of [
		'/lab',
		'/settings',
		'/settings/appearance',
		'/settings/mentor',
		'/mentor/history',
	]) {
		await page.goto(route);
		await expect(page.getByText('页面不存在')).toHaveCount(0);
		await expect(page.locator('h1')).toBeVisible();
	}

	await page.goto('/settings');
	await expect(page.getByRole('link', { name: '外观设置' })).toBeVisible();
	await expect(page.getByRole('link', { name: '导师模型' })).toBeVisible();
	await expect(page.getByRole('link', { name: '打开历史会话' })).toBeVisible();
});

test('390px 下滚到长文中段后菜单仍可打开', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 800 });
	await login(page);

	const project = await page.request.post('/api/projects', {
		data: { name: `E2E 手机阅读 ${Date.now()}` },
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
	const target = page.locator('[data-paragraph-id="p50"]');
	await expect(target).toBeVisible();
	await target.scrollIntoViewIfNeeded();
	await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
	await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

	const trigger = page.getByTestId('mobile-nav-trigger');
	await expect(trigger).toBeInViewport();
	await trigger.click();
	await expect(page.getByRole('dialog')).toBeVisible();
});
