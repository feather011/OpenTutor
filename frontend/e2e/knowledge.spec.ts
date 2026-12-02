import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

/**
 * 知识结构的端到端回归。
 *
 * 覆盖只有真实浏览器 + 真实后端才能确认的部分：章节与知识点的创建、编辑、
 * 删除，资源关联在两个方向上的可见与解除，刷新后的持久化，跨账号隔离，
 * 以及删除项目时知识结构的连带处理（资源本身保留）。
 *
 * 前置条件与账号见 `e2e/README.md`；`VITE_OT_HYBRID_DOMAINS` 必须包含
 * `knowledge`，否则页面会用演示数据。
 */

const BOB = { username: 'bob', password: 'bob-password' } as const;
const DEMO = { username: 'demo', password: 'dev-password' } as const;

const createdProjects: string[] = [];
const createdResources: string[] = [];
const createdChapters: string[] = [];
const createdNodes: string[] = [];

test.afterEach(async () => {
	await cleanupTestData(BOB, {
		projectIds: createdProjects.splice(0),
		resourceIds: createdResources.splice(0),
		chapterIds: createdChapters.splice(0),
		knowledgeNodeIds: createdNodes.splice(0),
	});
});

async function login(page: Page, account: { username: string; password: string }): Promise<void> {
	await page.goto('/login');
	await page.locator('#username').fill(account.username);
	await page.locator('#password').fill(account.password);
	await page.getByRole('button', { name: '登录' }).click();
	await expect(page).toHaveURL(/\/$/);
}

async function createProject(page: Page, name: string): Promise<string> {
	const response = await page.request.post('/api/projects', { data: { name } });
	expect(response.status()).toBe(201);
	const project = (await response.json()) as { id: string };
	createdProjects.push(project.id);
	return project.id;
}

async function createResource(page: Page, title: string, projectIds: string[]): Promise<string> {
	const response = await page.request.post('/api/resources', {
		data: { title, projectIds },
	});
	expect(response.status()).toBe(201);
	const resource = (await response.json()) as { id: string };
	createdResources.push(resource.id);
	return resource.id;
}

/** 通过项目知识结构页签创建章节（项目已固定，不需要再选项目）。 */
async function createChapterThroughUi(
	page: Page,
	projectId: string,
	title: string,
): Promise<void> {
	await page.goto(`/projects/${projectId}/knowledge`);
	await page.getByTestId('knowledge-create-chapter').click();
	await page.locator('#chapter-title').fill(title);
	await page.getByRole('button', { name: '创建章节' }).click();
	await expect(page.getByText(title).first()).toBeVisible();
}

/** 从章节标题旁的「+」创建知识点（章节已预填）。 */
async function createNodeThroughUi(
	page: Page,
	chapterTitle: string,
	nodeTitle: string,
): Promise<void> {
	await page.getByRole('button', { name: `为「${chapterTitle}」添加知识点` }).click();
	await page.locator('#knowledge-node-title').fill(nodeTitle);
	await page.getByRole('button', { name: '创建知识点' }).click();
	await expect(page.getByText(nodeTitle).first()).toBeVisible();
}

async function findChapter(page: Page, projectId: string, title: string): Promise<string> {
	const response = await page.request.get(
		`/api/knowledge/chapters?projectId=${encodeURIComponent(projectId)}`,
	);
	expect(response.ok()).toBeTruthy();
	const items = (await response.json()) as Array<{ id: string; title: string }>;
	const found = items.find((chapter) => chapter.title === title);
	expect(found, '章节应当出现在当前账号的列表里').toBeTruthy();
	const id = (found as { id: string }).id;
	createdChapters.push(id);
	return id;
}

async function findNode(page: Page, projectId: string, title: string): Promise<{
	id: string;
	resourceIds: string[];
	title: string;
}> {
	const response = await page.request.get(
		`/api/knowledge/nodes?projectId=${encodeURIComponent(projectId)}`,
	);
	expect(response.ok()).toBeTruthy();
	const items = (await response.json()) as Array<{
		id: string;
		title: string;
		resourceIds: string[];
	}>;
	const found = items.find((node) => node.title === title);
	expect(found, '知识点应当出现在当前账号的列表里').toBeTruthy();
	const node = found as { id: string; title: string; resourceIds: string[] };
	createdNodes.push(node.id);
	return node;
}

test('知识结构完整工作流：章节 → 知识点 → 关联资源 → 双向可见 → 解除 → 编辑 → 删除', async ({
	page,
}) => {
	const stamp = Date.now();
	const projectName = `E2E 知识项目 ${stamp}`;
	const chapterTitle = `E2E 章节 ${stamp}`;
	const nodeTitle = `E2E 知识点 ${stamp}`;
	const resourceTitle = `E2E 知识资源 ${stamp}`;
	await login(page, BOB);

	const projectId = await createProject(page, projectName);
	const resourceId = await createResource(page, resourceTitle, [projectId]);

	// 创建章节与知识点。
	await createChapterThroughUi(page, projectId, chapterTitle);
	await createNodeThroughUi(page, chapterTitle, nodeTitle);
	const node = await findNode(page, projectId, nodeTitle);
	expect(node.resourceIds).toEqual([]);

	// 从知识点侧关联资源。
	await page.getByRole('button', { name: '管理关联资源' }).click();
	await page.getByRole('checkbox', { name: `关联资源「${resourceTitle}」` }).check();
	await page.getByRole('button', { name: '保存关联' }).click();
	await expect(page.getByTestId('knowledge-related-resource').first()).toBeVisible();
	expect((await findNode(page, projectId, nodeTitle)).resourceIds).toEqual([resourceId]);

	// 资源详情反向可见。
	await page.goto(`/library/${resourceId}`);
	await expect(page.getByTestId('resource-related-node').first()).toBeVisible();
	await expect(page.getByText(chapterTitle).first()).toBeVisible();

	// 从资源侧解除关联，知识点本身保留。
	await page.getByTestId('resource-manage-nodes').click();
	await page.getByRole('checkbox', { name: `关联知识点「${nodeTitle}」` }).uncheck();
	await page.getByRole('button', { name: '保存关联' }).click();
	await expect(page.getByTestId('resource-related-node')).toHaveCount(0);
	expect((await findNode(page, projectId, nodeTitle)).resourceIds).toEqual([]);

	// 编辑知识点标题。
	const renamed = `${nodeTitle}（修订）`;
	await page.goto(`/projects/${projectId}/knowledge`);
	await page.getByRole('button', { name: `编辑「${nodeTitle}」` }).click();
	await page.locator('#knowledge-node-title').fill(renamed);
	await page.getByRole('button', { name: '保存修改' }).click();
	await expect(page.getByText(renamed).first()).toBeVisible();

	// 刷新后仍在：写的是后端，不是组件内存。
	await page.reload();
	await expect(page.getByText(renamed).first()).toBeVisible();

	// 删除知识点。
	await page.getByRole('button', { name: `删除「${renamed}」` }).click();
	await expect(page.getByText(`确定删除「${renamed}」吗`)).toBeVisible();
	await page.getByRole('button', { name: '确认删除' }).click();
	await expect(page.getByText(renamed)).toHaveCount(0);
	expect((await page.request.get(`/api/knowledge/nodes/${node.id}`)).status()).toBe(404);

	// 删除章节，资源仍然存在。
	await page.getByRole('button', { name: `删除章节「${chapterTitle}」` }).click();
	await page.getByRole('button', { name: '确认删除' }).click();
	await expect(page.getByText(chapterTitle)).toHaveCount(0);
	expect((await page.request.get(`/api/resources/${resourceId}`)).status()).toBe(200);
});

test('章节可以上移 / 下移，顺序写回后端', async ({ page }) => {
	const stamp = Date.now();
	const projectName = `E2E 排序项目 ${stamp}`;
	await login(page, BOB);

	const projectId = await createProject(page, projectName);
	await createChapterThroughUi(page, projectId, `E2E 第一章 ${stamp}`);
	await createChapterThroughUi(page, projectId, `E2E 第二章 ${stamp}`);

	const listTitles = async (): Promise<string[]> => {
		const response = await page.request.get(
			`/api/knowledge/chapters?projectId=${encodeURIComponent(projectId)}`,
		);
		expect(response.ok()).toBeTruthy();
		return ((await response.json()) as Array<{ title: string }>).map(
			(chapter) => chapter.title,
		);
	};

	expect(await listTitles()).toEqual([`E2E 第一章 ${stamp}`, `E2E 第二章 ${stamp}`]);

	// 下移第一章：交换两项的 position，顺序写回后端。
	await page.getByRole('button', { name: `下移章节「E2E 第一章 ${stamp}」` }).click();
	await expect
		.poll(listTitles)
		.toEqual([`E2E 第二章 ${stamp}`, `E2E 第一章 ${stamp}`]);
});

test('跨账号隔离：他人看不到、读不到、改不了知识结构', async ({ page }) => {
	const stamp = Date.now();
	const projectName = `E2E 隔离知识项目 ${stamp}`;
	const chapterTitle = `E2E 隔离章节 ${stamp}`;
	const nodeTitle = `E2E 隔离知识点 ${stamp}`;
	await login(page, BOB);

	const projectId = await createProject(page, projectName);
	await createChapterThroughUi(page, projectId, chapterTitle);
	await createNodeThroughUi(page, chapterTitle, nodeTitle);
	const chapter = await findChapter(page, projectId, chapterTitle);
	const node = await findNode(page, projectId, nodeTitle);

	await page.getByRole('button', { name: '退出' }).click();
	await login(page, DEMO);

	// 换账号后按项目筛选：那个项目不属于 demo。
	await page.goto(`/knowledge?project=${projectId}`);
	await expect(page.getByText(nodeTitle)).toHaveCount(0);

	// 直接调 API：读取、修改、删除一律 404，且不泄露标题。
	const readNode = await page.request.get(`/api/knowledge/nodes/${node.id}`);
	const readChapter = await page.request.get(`/api/knowledge/chapters/${chapter}`);
	const patch = await page.request.patch(`/api/knowledge/nodes/${node.id}`, {
		data: { title: '被改掉的名字' },
	});
	const remove = await page.request.delete(`/api/knowledge/nodes/${node.id}`);

	expect(readNode.status()).toBe(404);
	expect(readChapter.status()).toBe(404);
	expect(patch.status()).toBe(404);
	expect(remove.status()).toBe(404);
	expect(await readNode.text()).not.toContain(nodeTitle);
});

test('删除项目连带删除知识结构，资源本身保留', async ({ page }) => {
	const stamp = Date.now();
	const projectName = `E2E 删项目知识 ${stamp}`;
	const chapterTitle = `E2E 待删章节 ${stamp}`;
	const nodeTitle = `E2E 待删知识点 ${stamp}`;
	await login(page, BOB);

	const projectId = await createProject(page, projectName);
	const resourceId = await createResource(page, `E2E 保留资源 ${stamp}`, [projectId]);
	await createChapterThroughUi(page, projectId, chapterTitle);
	await createNodeThroughUi(page, chapterTitle, nodeTitle);
	const chapter = await findChapter(page, projectId, chapterTitle);
	const node = await findNode(page, projectId, nodeTitle);

	expect((await page.request.delete(`/api/projects/${projectId}`)).status()).toBe(204);

	expect((await page.request.get(`/api/knowledge/chapters/${chapter}`)).status()).toBe(404);
	expect((await page.request.get(`/api/knowledge/nodes/${node.id}`)).status()).toBe(404);
	expect((await page.request.get(`/api/resources/${resourceId}`)).status()).toBe(200);
});
