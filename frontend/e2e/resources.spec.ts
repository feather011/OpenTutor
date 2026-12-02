import { readFile } from 'node:fs/promises';

import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

/**
 * 资源管理的端到端回归。
 *
 * 覆盖资源领域第一阶段的核心业务，以及只有真实浏览器能确认的部分：
 * 表单交互、详情与列表的同步、项目关联的双向可见、跨账号隔离与边界行为。
 *
 * 数据清理复用 `test-data.ts`：用例结束用**创建者账号**（bob）独立登录后删除，
 * 即使用例中途切换过账号也不受影响。
 */

const BOB = { username: 'bob', password: 'bob-password' } as const;
const DEMO = { username: 'demo', password: 'dev-password' } as const;

const createdProjects: string[] = [];
const createdResources: string[] = [];

test.afterEach(async () => {
	await cleanupTestData(BOB, {
		projectIds: createdProjects.splice(0),
		resourceIds: createdResources.splice(0),
	});
});

async function login(page: Page, account: { username: string; password: string }): Promise<void> {
	await page.goto('/login');
	await page.locator('#username').fill(account.username);
	await page.locator('#password').fill(account.password);
	await page.getByRole('button', { name: '登录' }).click();
	await expect(page).toHaveURL(/\/$/);
}

/** 通过 API 准备学习项目（资源测试聚焦资源本身，不重复验证项目表单）。 */
async function createProject(page: Page, name: string): Promise<string> {
	const response = await page.request.post('/api/projects', { data: { name } });
	expect(response.status()).toBe(201);
	const project = (await response.json()) as { id: string };
	createdProjects.push(project.id);
	return project.id;
}

/** 通过界面创建资源，并等待它出现在列表里。 */
async function createResourceThroughUi(
	page: Page,
	options: {
		title: string;
		category?: string;
		sourceName?: string;
		sourcePage?: number;
		projectNames?: readonly string[];
	},
): Promise<void> {
	await page.goto('/library');
	await page.getByTestId('resource-create-button').click();
	await page.locator('#resource-title').fill(options.title);
	if (options.category) {
		await page.locator('#resource-category').fill(options.category);
	}
	if (options.sourceName) {
		await page.locator('#resource-source').fill(options.sourceName);
	}
	if (options.sourcePage !== undefined) {
		await page.locator('#resource-page').fill(String(options.sourcePage));
	}
	for (const projectName of options.projectNames ?? []) {
		await page.getByRole('checkbox', { name: projectName }).check();
	}
	await page.getByRole('button', { name: '创建资源' }).click();
	await expect(page.getByText(options.title).first()).toBeVisible();
}

/** 从后端按标题查资源 id，并登记以便收尾清理。 */
async function findResourceId(page: Page, title: string): Promise<string> {
	const response = await page.request.get(`/api/resources?q=${encodeURIComponent(title)}`);
	expect(response.ok()).toBeTruthy();
	const items = (await response.json()) as Array<{ id: string; title: string }>;
	const found = items.find((item) => item.title === title);
	expect(found, '资源应当出现在当前账号的列表里').toBeTruthy();
	const id = (found as { id: string }).id;
	createdResources.push(id);
	return id;
}

test('资源完整 CRUD：创建 → 详情 → 编辑 → 删除 → 刷新后不存在', async ({ page }) => {
	const title = `E2E 资源 ${Date.now()}`;
	await login(page, BOB);

	await createResourceThroughUi(page, {
		title,
		category: '教材',
		sourceName: 'MIT OCW',
		sourcePage: 42,
	});
	const resourceId = await findResourceId(page, title);

	// 详情：来源与"没有模型摘要"都如实展示。
	await page.goto(`/library/${resourceId}`);
	await expect(page).toHaveURL(new RegExp(`/library/${resourceId}$`));
	await expect(page.getByText('第 42 页')).toBeVisible();
	await expect(page.getByText('暂无模型摘要')).toBeVisible();

	// 编辑：改名后详情立即反映。
	await page.getByRole('button', { name: '编辑' }).click();
	const renamed = `${title}（修订）`;
	await page.locator('#resource-title').fill(renamed);
	await page.getByRole('button', { name: '保存修改' }).click();
	await expect(page.getByText(renamed).first()).toBeVisible();

	// 删除：确认框显示名称，确认后回到列表且不再出现。
	await page.getByRole('button', { name: '删除' }).click();
	await expect(page.getByText(`确定删除「${renamed}」吗`)).toBeVisible();
	await page.getByRole('button', { name: '确认删除' }).click();
	await expect(page).toHaveURL(/\/library$/);
	await expect(page.getByText(renamed)).toHaveCount(0);

	// 刷新后仍然不存在；后端也是 404。
	await page.reload();
	await expect(page.getByText(renamed)).toHaveCount(0);
	expect((await page.request.get(`/api/resources/${resourceId}`)).status()).toBe(404);
});

test('资源与项目双向关联：关联后两侧可见，解除后两侧同步消失', async ({ page }) => {
	const projectName = `E2E 关联项目 ${Date.now()}`;
	const title = `E2E 关联资源 ${Date.now()}`;
	await login(page, BOB);

	const projectId = await createProject(page, projectName);
	await createResourceThroughUi(page, { title, projectNames: [projectName] });
	const resourceId = await findResourceId(page, title);

	// 资源详情：关联项目可见。
	await page.goto(`/library/${resourceId}`);
	await expect(page.getByText(projectName).first()).toBeVisible();

	// 项目侧：资源页签列出该资源。
	await page.goto(`/projects/${projectId}/resources`);
	await expect(page.getByText(title).first()).toBeVisible();
	await expect(page.getByText(/本项目关联 1 个资源/)).toBeVisible();

	// 编辑资源：解除项目关联。
	await page.goto(`/library/${resourceId}`);
	await page.getByRole('button', { name: '编辑' }).click();
	await page.getByRole('checkbox', { name: projectName }).uncheck();
	await page.getByRole('button', { name: '保存修改' }).click();

	// 项目侧同步消失。
	await page.goto(`/projects/${projectId}/resources`);
	await expect(page.getByText(title)).toHaveCount(0);
	await expect(page.getByText(/本项目关联 0 个资源/)).toBeVisible();
});

test('跨账号看不到、读不到、改不了、删不了他人的资源', async ({ page }) => {
	const title = `E2E 隔离资源 ${Date.now()}`;
	await login(page, BOB);
	await createResourceThroughUi(page, { title });
	const resourceId = await findResourceId(page, title);

	// 换成另一个账号。
	await page.getByRole('button', { name: '退出' }).click();
	await login(page, DEMO);

	// 列表里看不到。
	await page.goto('/library');
	await expect(page.getByText(title)).toHaveCount(0);

	// 直访详情：明确「未找到」，且不泄露标题。
	await page.goto(`/library/${resourceId}`);
	await expect(page.getByText('未找到该资源')).toBeVisible();
	await expect(page.getByText(title)).toHaveCount(0);

	// 直接调 API：修改与删除都按 404 拒绝。
	const patch = await page.request.patch(`/api/resources/${resourceId}`, {
		data: { title: '被改掉的名字' },
	});
	expect(patch.status()).toBe(404);
	const remove = await page.request.delete(`/api/resources/${resourceId}`);
	expect(remove.status()).toBe(404);
});

test('边界：空标题被拒、取消删除保留资源、不存在的详情给出空状态', async ({ page }) => {
	await login(page, BOB);

	// 空标题：前端校验直接拦住，不发请求。
	await page.goto('/library');
	await page.getByTestId('resource-create-button').click();
	await page.getByRole('button', { name: '创建资源' }).click();
	await expect(page.getByRole('alert')).toContainText('资源名称不能为空');
	await page.getByRole('button', { name: '取消' }).click();

	// 取消删除：资源仍在。
	const title = `E2E 取消删除 ${Date.now()}`;
	await createResourceThroughUi(page, { title });
	const resourceId = await findResourceId(page, title);
	await page.goto(`/library/${resourceId}`);
	await page.getByRole('button', { name: '删除' }).click();
	await expect(page.getByText(`确定删除「${title}」吗`)).toBeVisible();
	await page.getByRole('button', { name: '取消' }).click();
	await expect(page.getByText(title).first()).toBeVisible();
	expect((await page.request.get(`/api/resources/${resourceId}`)).status()).toBe(200);

	// 不存在的资源：详情给出空状态，而不是报错页。
	await page.goto('/library/does-not-exist');
	await expect(page.getByText('未找到该资源')).toBeVisible();
});


test('项目中导入本地资料后可以下载原文件', async ({ page }) => {
	const title = 'E2E 导入资料 ' + Date.now();
	const name = title + '.md';
	const content = Buffer.from('# 向量练习\n\n这是文件的原始内容。\n', 'utf8');
	await login(page, BOB);
	const projectId = await createProject(page, 'Project ' + title);
	await page.goto('/projects/' + projectId + '/resources');
	await page.getByRole('button', { name: '导入资料', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: '导入资料' });
	await dialog.getByLabel('选择文件').setInputFiles({
		name,
		mimeType: 'text/markdown',
		buffer: content,
	});
	await dialog.getByRole('button', { name: '导入', exact: true }).click();
	await expect(page).toHaveURL(/\/library\/[^/]+$/);
	const resourceId = await findResourceId(page, title);
	await page.reload();
	const downloadEvent = page.waitForEvent('download');
	await page.getByRole('button', { name: '下载原文件' }).click();
	const download = await downloadEvent;
	expect(download.suggestedFilename()).toBe(name);
	expect(await readFile(await download.path())).toEqual(content);

	await page.goto('/projects/' + projectId + '/resources');
	await expect(page.getByText(title, { exact: true })).toBeVisible();
	const response = await page.request.get('/api/resources?projectId=' + projectId);
	expect((await response.json() as Array<{ id: string }>).map((resource) => resource.id))
		.toContain(resourceId);
});
