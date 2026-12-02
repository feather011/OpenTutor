import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

/**
 * 项目删除的端到端回归。
 *
 * 覆盖验收条件里只有真实浏览器才能确认的部分：
 * 确认框、取消不删除、确认后列表与后端都消失、刷新后仍不存在、**关联资源保留**。
 *
 * 前置条件与账号见 `e2e/README.md`（后端 + 前端已启动，`bob` 账号可用）。
 */

const BOB = { username: 'bob', password: 'bob-password' } as const;

/**
 * 本文件创建的数据：用例结束统一清理。
 *
 * 用例 2 自己会删除项目，资源则刻意保留（这是被验证的行为）——收尾时一并回收，
 * 删除 404 由清理函数忽略。
 */
const createdProjects: string[] = [];
const createdResources: string[] = [];

test.afterEach(async () => {
	await cleanupTestData(BOB, {
		projectIds: createdProjects.splice(0),
		resourceIds: createdResources.splice(0),
	});
});

async function login(page: Page): Promise<void> {
	await page.goto('/login');
	await page.locator('#username').fill(BOB.username);
	await page.locator('#password').fill(BOB.password);
	await page.getByRole('button', { name: '登录' }).click();
	await expect(page).toHaveURL(/\/$/);
}

async function createProject(page: Page, name: string): Promise<string> {
	await page.goto('/projects');
	await page.getByRole('button', { name: '新建项目' }).first().click();
	await page.locator('[role=dialog] input').first().fill(name);
	await page.getByRole('button', { name: '创建项目' }).click();
	await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
	return page.url().split('/').pop() as string;
}

test('取消删除不会删除项目', async ({ page }) => {
	const name = `E2E 取消删除 ${Date.now()}`;
	await login(page);
	const projectId = await createProject(page, name);
	createdProjects.push(projectId);

	await page.goto('/projects');
	await page.getByRole('button', { name: `删除项目 ${name}` }).click();
	await expect(page.getByText(`确定删除「${name}」吗`)).toBeVisible();
	await page.getByRole('button', { name: '取消' }).click();

	// 项目仍在：列表与后端都能查到。
	await expect(page.getByText(name).first()).toBeVisible();
	const response = await page.request.get(`/api/projects/${projectId}`);
	expect(response.status()).toBe(200);
});

test('确认删除后项目消失，刷新后仍不存在，关联资源保留', async ({ page }) => {
	const name = `E2E 待删除 ${Date.now()}`;
	await login(page);
	const projectId = await createProject(page, name);
	createdProjects.push(projectId);

	// 先建一个关联到该项目的资源，用来验证"删项目不删资源"。
	const resourceResponse = await page.request.post('/api/resources', {
		data: { title: `${name} 的资料`, projectIds: [projectId] },
	});
	expect(resourceResponse.status()).toBe(201);
	const resource = (await resourceResponse.json()) as { id: string };
	createdResources.push(resource.id);

	await page.goto('/projects');
	await page.getByRole('button', { name: `删除项目 ${name}` }).click();
	await page.getByRole('button', { name: '确认删除' }).click();

	// 列表里不再出现；后端也返回 404。
	await expect(page.getByText(name)).toHaveCount(0);
	expect((await page.request.get(`/api/projects/${projectId}`)).status()).toBe(404);

	// 刷新后仍然不存在（不是前端缓存造成的假象）。
	await page.reload();
	await expect(page.getByText(name)).toHaveCount(0);

	// 资源本身仍在，只是解除了与该项目的关系。
	const keptResource = await page.request.get(`/api/resources/${resource.id}`);
	expect(keptResource.status()).toBe(200);
	const body = (await keptResource.json()) as { projectIds: string[] };
	expect(body.projectIds).toEqual([]);
});
