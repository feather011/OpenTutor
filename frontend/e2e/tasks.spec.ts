import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

/**
 * 学习任务的端到端回归。
 *
 * 覆盖只有真实浏览器 + 真实后端才能确认的部分：表单交互、状态流转（完成与
 * 重新打开）、编辑与删除、三处视图（项目任务页签 / 项目概览 / `/tasks`）的
 * 一致性、刷新后的持久化、跨账号隔离、以及删除项目时任务的归属处理。
 *
 * 数据清理复用 `test-data.ts`：用例结束用**创建者账号**（bob）独立登录后删除，
 * 即使用例中途切换过账号也不受影响。
 *
 * 前置条件与账号见 `e2e/README.md`；注意 `VITE_OT_HYBRID_DOMAINS` 必须包含
 * `tasks`，否则任务领域会退回演示数据，这一组用例会失败（页面底部的来源标注
 * 会写「演示数据」而不是「真实数据」）。
 *
 * 断言口径：完成动作经过一次服务端往返才更新复选框，因此不用 `.check()`
 * （它要求点击后立刻变成选中），而是点击后等待复选框进入禁用态；所有断言都
 * 锚定到具体任务行或具体接口返回值，避免误匹配筛选条上的同名状态文案。
 */

const BOB = { username: 'bob', password: 'bob-password' } as const;
const DEMO = { username: 'demo', password: 'dev-password' } as const;

const createdProjects: string[] = [];
const createdTasks: string[] = [];

test.afterEach(async () => {
	await cleanupTestData(BOB, {
		projectIds: createdProjects.splice(0),
		taskIds: createdTasks.splice(0),
	});
});

async function login(page: Page, account: { username: string; password: string }): Promise<void> {
	await page.goto('/login');
	await page.locator('#username').fill(account.username);
	await page.locator('#password').fill(account.password);
	await page.getByRole('button', { name: '登录' }).click();
	await expect(page).toHaveURL(/\/$/);
}

/** 通过 API 准备学习项目（任务测试聚焦任务本身，不重复验证项目表单）。 */
async function createProject(page: Page, name: string): Promise<string> {
	const response = await page.request.post('/api/projects', { data: { name } });
	expect(response.status()).toBe(201);
	const project = (await response.json()) as { id: string };
	createdProjects.push(project.id);
	return project.id;
}

/** 通过项目任务页签创建任务：项目已预填，只需要填标题。 */
async function createTaskThroughUi(
	page: Page,
	projectId: string,
	title: string,
	minutes = '30',
): Promise<void> {
	await page.goto(`/projects/${projectId}/tasks`);
	await page.getByRole('button', { name: '新建任务' }).click();
	await page.locator('#task-title').fill(title);
	await page.locator('#task-minutes').fill(minutes);
	await page.getByRole('button', { name: '创建任务' }).click();
	await expect(page.getByText(title).first()).toBeVisible();
}

/** 从后端按标题查任务，并登记以便收尾清理。 */
async function findTask(
	page: Page,
	projectId: string,
	title: string,
): Promise<{ id: string; status: string; completedAt: string | null }> {
	const response = await page.request.get(
		`/api/tasks?projectId=${encodeURIComponent(projectId)}`,
	);
	expect(response.ok()).toBeTruthy();
	const items = (await response.json()) as Array<{
		id: string;
		title: string;
		status: string;
		completedAt: string | null;
	}>;
	const found = items.find((item) => item.title === title);
	expect(found, '任务应当出现在当前账号的任务列表里').toBeTruthy();
	const task = found as { id: string; status: string; completedAt: string | null };
	createdTasks.push(task.id);
	return task;
}

/** 任务行内的复选框：用来判断完成任务是否真的写到了服务端。 */
function taskCheckbox(page: Page, title: string) {
	return page.getByRole('checkbox', { name: `标记「${title}」为已完成` });
}

test('任务完整工作流：创建 → 进行中 → 完成 → 刷新 → 重新打开 → 编辑 → 删除', async ({
	page,
}) => {
	const projectName = `E2E 任务项目 ${Date.now()}`;
	const title = `E2E 任务 ${Date.now()}`;
	await login(page, BOB);
	const projectId = await createProject(page, projectName);

	// 创建：任务归属当前项目，项目任务页签立即出现。
	await createTaskThroughUi(page, projectId, title);
	const task = await findTask(page, projectId, title);
	expect(task.status).toBe('todo');
	expect(task.completedAt).toBeNull();

	// 项目概览的完成计数来自同一份任务数据（概览就是项目根路由）。
	await page.goto(`/projects/${projectId}`);
	await expect(page.getByText('0/1')).toBeVisible();

	// 跨项目任务页：按项目筛选后能看到它，计数一致。
	await page.goto(`/tasks?project=${projectId}`);
	await expect(page.getByText(title).first()).toBeVisible();
	await expect(page.getByTestId('task-list-count')).toContainText('共 1 项任务');
	// 真实数据是常态，来源页脚只在演示/不可用/混合状态出现。
	await expect(page.getByTestId('source-notice')).toHaveCount(0);

	// 状态流转：待开始 → 进行中（服务端记录，不是本地状态）。
	await page.getByRole('button', { name: `修改「${title}」的状态` }).click();
	await page.getByRole('menuitemradio', { name: '进行中' }).click();
	await expect(page.getByRole('button', { name: `修改「${title}」的状态` })).toContainText(
		'进行中',
	);
	expect((await findTask(page, projectId, title)).status).toBe('in-progress');

	// 完成：勾选后复选框进入禁用态（已完成的行不能再勾），后端记录完成时间。
	await taskCheckbox(page, title).click();
	await expect(taskCheckbox(page, title)).toBeDisabled();
	const completed = await findTask(page, projectId, title);
	expect(completed.status).toBe('done');
	expect(completed.completedAt).toBeTruthy();

	// 刷新后状态仍在：写的是后端，不是组件内存。
	await page.reload();
	await expect(taskCheckbox(page, title)).toBeDisabled();
	expect((await findTask(page, projectId, title)).status).toBe('done');

	// 项目概览同步更新。
	await page.goto(`/projects/${projectId}`);
	await expect(page.getByText('1/1')).toBeVisible();

	// 重新打开：已完成 → 待开始，完成时间被清空。
	await page.goto(`/tasks?project=${projectId}`);
	await page.getByRole('button', { name: `修改「${title}」的状态` }).click();
	await page.getByRole('menuitemradio', { name: '待开始' }).click();
	await expect(taskCheckbox(page, title)).toBeEnabled();
	const reopened = await findTask(page, projectId, title);
	expect(reopened.status).toBe('todo');
	expect(reopened.completedAt).toBeNull();

	// 编辑：改名后列表与后端都更新。
	const renamed = `${title}（修订）`;
	await page.getByRole('button', { name: `编辑「${title}」` }).click();
	await page.locator('#task-title').fill(renamed);
	await page.getByRole('button', { name: '保存修改' }).click();
	await expect(page.getByText(renamed).first()).toBeVisible();
	await findTask(page, projectId, renamed);

	// 删除：确认框显示名称，确认后从列表与后端都消失。
	await page.getByRole('button', { name: `删除「${renamed}」` }).click();
	await expect(page.getByText(`确定删除「${renamed}」吗`)).toBeVisible();
	await page.getByRole('button', { name: '确认删除' }).click();
	await expect(page.getByText(renamed)).toHaveCount(0);
	expect((await page.request.get(`/api/tasks/${task.id}`)).status()).toBe(404);
});

test('筛选：状态与项目筛选分别生效，取消删除保留任务', async ({ page }) => {
	const projectName = `E2E 筛选项目 ${Date.now()}`;
	const first = `E2E 筛选任务 A ${Date.now()}`;
	const second = `E2E 筛选任务 B ${Date.now()}`;
	await login(page, BOB);
	const projectId = await createProject(page, projectName);

	await createTaskThroughUi(page, projectId, first);
	await createTaskThroughUi(page, projectId, second);

	// 完成其中一条。
	await page.goto(`/tasks?project=${projectId}`);
	await expect(page.getByTestId('task-list-count')).toContainText('共 2 项任务');
	await taskCheckbox(page, first).click();
	await expect(taskCheckbox(page, first)).toBeDisabled();

	// 状态筛选：只看已完成的，结果只剩一条。
	await page.getByTestId('task-status-filter-done').click();
	await expect(page.getByText(first).first()).toBeVisible();
	await expect(page.getByText(second)).toHaveCount(0);
	await expect(page.getByTestId('task-list-count')).toContainText('当前显示 1 项');

	// 取消删除：任务仍在。
	await page.getByTestId('task-status-filter-all').click();
	await page.getByRole('button', { name: `删除「${second}」` }).click();
	await expect(page.getByText(`确定删除「${second}」吗`)).toBeVisible();
	await page.getByRole('button', { name: '取消' }).click();
	await expect(page.getByText(second).first()).toBeVisible();
	expect((await findTask(page, projectId, second)).status).toBe('todo');
});

test('跨账号隔离：他人看不到、读不到、改不了、删不了任务', async ({ page }) => {
	const projectName = `E2E 隔离任务项目 ${Date.now()}`;
	const title = `E2E 隔离任务 ${Date.now()}`;
	await login(page, BOB);
	const projectId = await createProject(page, projectName);
	await createTaskThroughUi(page, projectId, title);
	const task = await findTask(page, projectId, title);

	// 换成另一个账号。
	await page.getByRole('button', { name: '退出' }).click();
	await login(page, DEMO);

	// 列表里看不到（即使按项目筛选也不行——那个项目不属于 demo）。
	await page.goto(`/tasks?project=${projectId}`);
	await expect(page.getByText(title)).toHaveCount(0);

	// 直接调 API：读取、修改、删除一律按 404 拒绝，且不泄露标题。
	expect((await page.request.get(`/api/tasks/${task.id}`)).status()).toBe(404);
	const patch = await page.request.patch(`/api/tasks/${task.id}`, {
		data: { title: '被改掉的名字' },
	});
	expect(patch.status()).toBe(404);
	expect((await page.request.delete(`/api/tasks/${task.id}`)).status()).toBe(404);
});

test('删除项目时它的任务一并消失，其他项目的任务不受影响', async ({ page }) => {
	const keepName = `E2E 保留项目 ${Date.now()}`;
	const dropName = `E2E 删除项目 ${Date.now()}`;
	const keepTitle = `E2E 保留任务 ${Date.now()}`;
	const dropTitle = `E2E 删除任务 ${Date.now()}`;
	await login(page, BOB);

	const keepProject = await createProject(page, keepName);
	const dropProject = await createProject(page, dropName);
	await createTaskThroughUi(page, keepProject, keepTitle);
	await createTaskThroughUi(page, dropProject, dropTitle);
	const dropped = await findTask(page, dropProject, dropTitle);

	expect((await page.request.delete(`/api/projects/${dropProject}`)).status()).toBe(204);

	// 被删项目的任务确实不存在了，没有被「孤立」保留。
	expect((await page.request.get(`/api/tasks/${dropped.id}`)).status()).toBe(404);
	// 另一个项目的任务仍然在。
	await expect(findTask(page, keepProject, keepTitle)).resolves.toMatchObject({
		status: 'todo',
	});
});
