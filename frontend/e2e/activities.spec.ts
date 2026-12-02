import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

/**
 * 学习活动的端到端回归。
 *
 * 覆盖只有真实浏览器 + 真实后端才能确认的闭环：
 * 真实业务操作 → 自动产生活动 → 工作台 / 项目概览 / 项目卡片三处一致 →
 * 刷新后仍在 → 换账号不可见 → 删除项目后历史活动仍可读。
 *
 * 前置条件与账号见 `e2e/README.md`；`VITE_OT_HYBRID_DOMAINS` 必须包含
 * `activities`（以及 `projects` / `resources` / `tasks` / `assessments`）。
 */

const BOB = { username: 'bob', password: 'bob-password' } as const;
const DEMO = { username: 'demo', password: 'dev-password' } as const;

const createdProjects: string[] = [];

test.afterEach(async () => {
	await cleanupTestData(BOB, { projectIds: createdProjects.splice(0) });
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

/** 通过 API 走一遍真实业务操作序列，产生六条活动。 */
async function seedActivities(
	page: Page,
	stamp: number,
): Promise<{ projectId: string; projectName: string; taskTitle: string; assessmentTitle: string }> {
	const projectName = `E2E 活动项目 ${stamp}`;
	const taskTitle = `E2E 活动任务 ${stamp}`;
	const assessmentTitle = `E2E 活动评估 ${stamp}`;
	const projectId = await createProject(page, projectName);

	const resource = await page.request.post('/api/resources', {
		data: { title: `E2E 活动资源 ${stamp}`, projectIds: [projectId] },
	});
	expect(resource.status()).toBe(201);

	const task = await page.request.post('/api/tasks', {
		data: { projectId, title: taskTitle },
	});
	expect(task.status()).toBe(201);
	const taskId = ((await task.json()) as { id: string }).id;
	expect(
		(
			await page.request.patch(`/api/tasks/${taskId}`, {
				data: { status: 'done' },
			})
		).status(),
	).toBe(200);

	const assessment = await page.request.post('/api/assessments', {
		data: {
			projectId,
			title: assessmentTitle,
			questions: [
				{
					kind: 'single-choice',
					prompt: '1+1=?',
					options: ['1', '2'],
					correctIndex: 1,
					points: 1,
				},
			],
		},
	});
	expect(assessment.status()).toBe(201);
	const created = (await assessment.json()) as { id: string };
	const detail = await page.request.get(`/api/assessments/${created.id}`);
	const questions = ((await detail.json()) as { questions: Array<{ id: string }> }).questions;
	expect(
		(
			await page.request.post(`/api/assessments/${created.id}/submit`, {
				data: { answers: [{ questionId: questions[0]?.id, selectedIndex: 1 }] },
			})
		).status(),
	).toBe(200);

	return { projectId, projectName, taskTitle, assessmentTitle };
}

test('真实操作产生活动，项目概览与项目卡片一致且刷新后仍在', async ({ page }) => {
	const stamp = Date.now();
	await login(page, BOB);
	const { projectId, projectName, taskTitle, assessmentTitle } = await seedActivities(
		page,
		stamp,
	);

	// 项目概览：本项目的活动记录。
	await page.goto(`/projects/${projectId}`);
	const overviewCard = page
		.locator('[data-slot="card"]')
		.filter({ hasText: '最近发生了什么' });
	await expect(overviewCard.getByText(`完成了评估「${assessmentTitle}」`)).toBeVisible();
	await expect(overviewCard.getByText(`完成了任务「${taskTitle}」`)).toBeVisible();
	await expect(overviewCard.getByText(`创建了项目「${projectName}」`)).toBeVisible();
	await expect(overviewCard.getByText(`添加了资源「E2E 活动资源 ${stamp}」`)).toBeVisible();
	await expect(page.getByText('真实数据').first()).toBeVisible();

	// 项目卡片：显示该项目最近一条活动（最新的评估提交）。
	await page.goto('/projects');
	const card = page.getByTestId('project-card').filter({ hasText: projectName });
	await expect(card.getByText(`完成了评估「${assessmentTitle}」`)).toBeVisible();

	// 刷新后仍在：活动是后端持久化的。
	await page.reload();
	await expect(card.getByText(`完成了评估「${assessmentTitle}」`)).toBeVisible();
});

test('跨账号隔离：看不到别人的活动', async ({ page }) => {
	const stamp = Date.now();
	await login(page, BOB);
	const { projectName } = await seedActivities(page, stamp);

	await page.getByRole('button', { name: '退出' }).click();
	await login(page, DEMO);

	await page.goto('/');
	await expect(page.getByText(`创建了项目「${projectName}」`)).toHaveCount(0);

	const response = await page.request.get('/api/activities');
	expect(response.ok()).toBeTruthy();
	const activities = (await response.json()) as Array<{ projectName?: string }>;
	expect(activities.some((activity) => activity.projectName === projectName)).toBe(false);
});

test('删除项目后历史活动仍可读', async ({ page }) => {
	const stamp = Date.now();
	await login(page, BOB);
	const { projectId, projectName, taskTitle } = await seedActivities(page, stamp);

	expect((await page.request.delete(`/api/projects/${projectId}`)).status()).toBe(204);

	// 活动不随项目删除；后端仍保留项目名快照与原始记录。
	const listed = await page.request.get('/api/activities');
	expect(listed.ok()).toBeTruthy();
	const activities = (await listed.json()) as Array<{
		projectId?: string;
		projectName?: string;
		title: string;
	}>;
	const deleted = activities.filter((activity) => activity.projectId === projectId);
	expect(deleted.some((activity) => activity.title === `删除了项目「${projectName}」`)).toBe(true);
	expect(deleted.some((activity) => activity.title === `完成了任务「${taskTitle}」`)).toBe(true);
	expect(deleted.every((activity) => activity.projectName === projectName)).toBe(true);
});
