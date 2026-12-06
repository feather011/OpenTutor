import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

/**
 * 学习计划的端到端回归。
 *
 * 计划本身只存"哪个任务安排在哪一天"；状态、标题、截止日期与预计时长都读任务侧。
 * 这一组用例因此重点确认三件事：
 *
 * 1. **同步**：完成 / 重新打开 / 编辑任务后，计划页在同一会话内跟着变；
 * 2. **不越权**：移动与移除只影响安排，不碰任务；删除任务/项目会清掉安排；
 * 3. **口径**：摘要只统计已到日期的安排，未来安排不进入完成率分母。
 *
 * 前置条件见 `e2e/README.md`：`VITE_OT_HYBRID_DOMAINS` 必须包含 `studyPlan`，
 * 否则计划领域会退回演示数据，来源标注会写「演示数据」而不是「真实数据」。
 *
 * 数据清理复用 `test-data.ts`：用例结束用创建者账号（bob）独立登录后回收，
 * 安排条目在任务之前显式删除，任务/项目删除也会级联清理。
 */

const BOB = { username: 'bob', password: 'bob-password' } as const;
const DEMO = { username: 'demo', password: 'dev-password' } as const;

const createdProjects: string[] = [];
const createdTasks: string[] = [];
const createdPlanEntries: string[] = [];

test.afterEach(async () => {
	await cleanupTestData(BOB, {
		projectIds: createdProjects.splice(0),
		taskIds: createdTasks.splice(0),
		planEntryIds: createdPlanEntries.splice(0),
	});
});

interface PlanResponse {
	entries: Array<{
		id: string;
		taskId: string;
		title: string;
		status: string;
		plannedDate: string;
		dueDate: string | null;
	}>;
	summary: {
		asOf: string;
		duePlanned: number;
		dueCompleted: number;
		duePlannedMinutes: number;
		dueCompletedMinutes: number;
		overdue: number;
		futurePlanned: number;
		completionRate: number | null;
	};
	unscheduledTasks: Array<{ taskId: string; title: string }>;
}

/** 本地日期键（与计划页同一口径）。 */
function dateKey(offsetDays = 0): string {
	const date = new Date();
	date.setDate(date.getDate() + offsetDays);
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, '0');
	const day = String(date.getDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
}

async function login(page: Page, account: { username: string; password: string }): Promise<void> {
	await page.goto('/login');
	await page.locator('#username').fill(account.username);
	await page.locator('#password').fill(account.password);
	await page.getByRole('button', { name: '登录' }).click();
	await expect(page).toHaveURL(/\/$/);
}

async function logout(page: Page): Promise<void> {
	await page.getByRole('button', { name: '退出' }).click();
	// 侧边栏回到未登录态：这是服务端会话已经被撤销的界面证据。
	await expect(page.getByRole('link', { name: '登录' })).toBeVisible();
}

async function createProject(page: Page, name: string): Promise<string> {
	const response = await page.request.post('/api/projects', { data: { name } });
	expect(response.status()).toBe(201);
	const project = (await response.json()) as { id: string };
	createdProjects.push(project.id);
	return project.id;
}

async function createTask(
	page: Page,
	projectId: string,
	title: string,
	extra: { estimatedMinutes?: number; dueDate?: string } = {},
): Promise<{ id: string; title: string }> {
	const response = await page.request.post('/api/tasks', {
		data: { projectId, title, ...extra },
	});
	expect(response.status()).toBe(201);
	const task = (await response.json()) as { id: string; title: string };
	createdTasks.push(task.id);
	return task;
}

/** 直接查后端：界面之外的事实来源。 */
async function fetchPlan(page: Page, from: string, to: string, today: string): Promise<PlanResponse> {
	const response = await page.request.get('/api/plan', { params: { from, to, today } });
	expect(response.ok()).toBeTruthy();
	return (await response.json()) as PlanResponse;
}

function planEntry(page: Page, title: string) {
	return page.getByTestId('plan-entry').filter({ hasText: title });
}

function planCheckbox(page: Page, title: string) {
	return page.getByRole('checkbox', { name: `完成「${title}」` });
}

/** 通过对话框把任务安排到某一天。 */
async function scheduleThroughUi(page: Page, title: string, date: string): Promise<void> {
	await page.getByTestId('plan-schedule-button').click();
	await page.getByRole('radio', { name: `安排任务「${title}」` }).check();
	await page.locator('#plan-entry-date').fill(date);
	const created = page.waitForResponse(
		(response) =>
			response.url().includes('/api/plan/entries') &&
			response.request().method() === 'POST',
	);
	await page.getByRole('button', { name: '安排', exact: true }).click();
	expect((await created).status()).toBe(201);
	await expect(page.locator('#plan-entry-date')).toHaveCount(0);
}

test('计划完整工作流：安排 → 移动 → 完成 → 重开 → 编辑 → 移除 → 删除清理', async ({
	page,
}) => {
	const stamp = Date.now();
	const today = dateKey(0);
	const tomorrow = dateKey(1);
	const dueInFiveDays = dateKey(5);
	const projectName = `E2E 计划项目 ${stamp}`;
	const otherName = `E2E 计划项目二 ${stamp}`;
	const titleA = `E2E 计划任务 A ${stamp}`;
	const titleB = `E2E 计划任务 B ${stamp}`;

	await login(page, BOB);
	const projectId = await createProject(page, projectName);
	const otherProjectId = await createProject(page, otherName);
	const taskA = await createTask(page, projectId, titleA, {
		estimatedMinutes: 45,
		dueDate: dueInFiveDays,
	});
	const taskB = await createTask(page, otherProjectId, titleB, { estimatedMinutes: 30 });

	// 日视图默认落在今天；真实数据不重复显示来源页脚。
	await page.goto(`/plan?date=${today}`);
	await expect(page.getByTestId('source-notice')).toHaveCount(0);
	await expect(page.getByTestId('plan-day-empty')).toBeVisible();

	// 安排任务 A：默认安排到当前视图的日期。
	await page.getByTestId('plan-schedule-button').click();
	await expect(page.locator('#plan-entry-date')).toHaveValue(today);
	await page.getByRole('radio', { name: `安排任务「${titleA}」` }).check();
	await page.getByRole('button', { name: '安排', exact: true }).click();
	await expect(planEntry(page, titleA)).toBeVisible();
	await expect(planEntry(page, titleA)).toContainText(projectName);

	const afterSchedule = await fetchPlan(page, today, today, today);
	const entryA = afterSchedule.entries.find((entry) => entry.taskId === taskA.id);
	expect(entryA).toBeTruthy();
	createdPlanEntries.push((entryA as { id: string }).id);

	// 一个任务只能安排一次：候选中不再出现，直接调用接口是 409。
	await page.getByTestId('plan-schedule-button').click();
	await expect(page.getByRole('radio', { name: `安排任务「${titleA}」` })).toHaveCount(0);
	await page.getByRole('button', { name: '取消' }).click();
	const duplicate = await page.request.post('/api/plan/entries', {
		data: { taskId: taskA.id, plannedDate: today },
	});
	expect(duplicate.status()).toBe(409);

	// 跨项目：另一个项目的任务也能出现在同一天。
	await scheduleThroughUi(page, titleB, today);
	await expect(planEntry(page, titleB)).toBeVisible();
	await expect(planEntry(page, titleB)).toContainText(otherName);

	// 周视图能看到同一批安排，并能点进当天。
	await page.getByTestId('plan-view-week').click();
	await expect(page.getByTestId('plan-week')).toBeVisible();
	await expect(page.getByText(titleA).first()).toBeVisible();
	await page.getByRole('button', { name: `查看 ${today} 的安排` }).click();
	await expect(page.getByTestId('plan-view-day')).toBeVisible();

	// 移动：只改安排日期，任务的截止日期不动。
	await page.getByRole('button', { name: `移动「${titleA}」` }).click();
	await expect(page.locator('#plan-move-date')).toHaveValue(today);
	await page.locator('#plan-move-date').fill(tomorrow);
	await page.getByRole('button', { name: '保存' }).click();
	await expect(planEntry(page, titleA)).toHaveCount(0);

	await page.goto(`/plan?date=${tomorrow}`);
	await expect(planEntry(page, titleA)).toBeVisible();
	const tomorrowPlan = await fetchPlan(page, tomorrow, tomorrow, today);
	const movedEntry = tomorrowPlan.entries.find((entry) => entry.taskId === taskA.id);
	expect(movedEntry?.plannedDate).toBe(tomorrow);
	expect(movedEntry?.dueDate).toBe(dueInFiveDays);
	const taskAfterMove = await page.request.get(`/api/tasks/${taskA.id}`);
	expect(((await taskAfterMove.json()) as { dueDate: string }).dueDate).toBe(dueInFiveDays);

	// 完成：勾选就是完成任务；勾选后进入禁用态。
	await page.goto(`/plan?date=${today}`);
	await planCheckbox(page, titleB).click();
	await expect(planCheckbox(page, titleB)).toBeDisabled();
	const completedPlan = await fetchPlan(page, today, today, today);
	const completedEntry = completedPlan.entries.find((entry) => entry.taskId === taskB.id);
	expect(completedEntry?.status).toBe('done');
	expect(completedPlan.summary).toMatchObject({ duePlanned: 1, dueCompleted: 1, completionRate: 100 });

	// 重新打开：状态回到待开始，计划条目随之恢复可勾选。
	await page.getByRole('button', { name: `修改「${titleB}」的状态` }).click();
	await page.getByRole('menuitemradio', { name: '待开始' }).click();
	await expect(planCheckbox(page, titleB)).toBeEnabled();
	const reopened = await fetchPlan(page, today, today, today);
	expect(reopened.entries.find((entry) => entry.taskId === taskB.id)?.status).toBe('todo');
	expect(reopened.summary.dueCompleted).toBe(0);

	// 编辑任务：计划里的标题跟着任务走（计划不保存副本）。
	const renamed = `${titleB}（修订）`;
	expect(
		(await page.request.patch(`/api/tasks/${taskB.id}`, { data: { title: renamed } })).status(),
	).toBe(200);
	await page.reload();
	await expect(planEntry(page, renamed)).toBeVisible();

	// 刷新与重新登录后安排仍然在。
	await logout(page);
	await login(page, BOB);
	await page.goto(`/plan?date=${today}`);
	await expect(planEntry(page, renamed)).toBeVisible();

	// 移除：任务本身保留，只是不在计划里。
	await page.getByRole('button', { name: `从计划移除「${renamed}」` }).click();
	await expect(page.getByText(`确定把「${renamed}」从 ${today} 的计划里移除吗`)).toBeVisible();
	await page.getByRole('button', { name: '确认移除' }).click();
	await expect(planEntry(page, renamed)).toHaveCount(0);
	expect((await page.request.get(`/api/tasks/${taskB.id}`)).status()).toBe(200);
	expect(
		((await fetchPlan(page, today, today, today)).entries ?? []).some(
			(entry) => entry.taskId === taskB.id,
		),
	).toBe(false);

	// 删除任务：它在计划里的安排一并消失。
	await scheduleThroughUi(page, renamed, today);
	await expect(planEntry(page, renamed)).toBeVisible();
	expect((await page.request.delete(`/api/tasks/${taskB.id}`)).status()).toBe(204);
	await page.reload();
	await expect(page.getByText(renamed)).toHaveCount(0);
	expect(
		((await fetchPlan(page, today, today, today)).entries ?? []).some(
			(entry) => entry.taskId === taskB.id,
		),
	).toBe(false);

	// 删除项目：项目下任务的安排一并消失（任务 A 已经安排到明天）。
	expect((await page.request.delete(`/api/projects/${projectId}`)).status()).toBe(204);
	expect((await page.request.get(`/api/tasks/${taskA.id}`)).status()).toBe(404);
	await page.goto(`/plan?date=${tomorrow}`);
	await expect(page.getByTestId('plan-day-empty')).toBeVisible();
	expect((await fetchPlan(page, tomorrow, tomorrow, today)).entries).toHaveLength(0);
});

test('摘要只统计已到日期，跨账号看不到他人安排', async ({ page }) => {
	const stamp = Date.now();
	const today = dateKey(0);
	const tomorrow = dateKey(1);
	const projectName = `E2E 计划摘要项目 ${stamp}`;
	const dueTitle = `E2E 到期任务 ${stamp}`;
	const futureTitle = `E2E 未来任务 ${stamp}`;
	const overdueTitle = `E2E 逾期任务 ${stamp}`;

	await login(page, BOB);
	const projectId = await createProject(page, projectName);
	const dueTask = await createTask(page, projectId, dueTitle, { estimatedMinutes: 45 });
	const futureTask = await createTask(page, projectId, futureTitle, { estimatedMinutes: 60 });
	const overdueTask = await createTask(page, projectId, overdueTitle, { estimatedMinutes: 30 });

	// 两个安排在今天（其中一个完成），一个安排到明天。
	await page.goto(`/plan?date=${today}`);
	await scheduleThroughUi(page, dueTitle, today);
	await scheduleThroughUi(page, overdueTitle, today);
	await scheduleThroughUi(page, futureTitle, tomorrow);

	await page.goto(`/plan?date=${today}`);
	await expect(planEntry(page, dueTitle)).toBeVisible();
	await expect(planEntry(page, overdueTitle)).toBeVisible();

	const scheduled = await fetchPlan(page, today, tomorrow, tomorrow);
	for (const entry of scheduled.entries) {
		createdPlanEntries.push(entry.id);
	}

	// 完成"到期任务"，摘要的分子与完成率立刻变化；未来任务不进入分母。
	await page.goto(`/plan?date=${today}`);
	await planCheckbox(page, dueTitle).click();
	await expect(planCheckbox(page, dueTitle)).toBeDisabled();

	const view = await fetchPlan(page, today, tomorrow, today);
	expect(view.summary).toMatchObject({
		asOf: today,
		duePlanned: 2,
		dueCompleted: 1,
		duePlannedMinutes: 75,
		dueCompletedMinutes: 45,
		futurePlanned: 1,
		completionRate: 50,
	});

	await page.goto(`/plan?date=${today}`);
	await expect(page.getByTestId('plan-stat-due')).toContainText('2');
	await expect(page.getByTestId('plan-stat-due')).toContainText('完成率 50%');
	await expect(page.getByTestId('plan-stat-completed')).toContainText('1');
	await expect(page.getByTestId('plan-stat-minutes')).toContainText('75 分钟');
	// 日视图只查当天，所以"未来安排"是 0；周视图从所选日期所在周开始，包含明天。
	await expect(page.getByTestId('plan-stat-future')).toContainText('0');
	// 从明天进入周视图：无论今天是星期几，明天都落在该周内。
	await page.goto(`/plan?date=${tomorrow}`);
	await page.getByTestId('plan-view-week').click();
	await expect(page.getByTestId('plan-stat-future')).toContainText('1');

	// 跨账号：换成 demo 后，计划里没有 bob 的任务，也不能安排 bob 的任务。
	await logout(page);
	await login(page, DEMO);
	await page.goto(`/plan?date=${today}`);
	await expect(page.getByTestId('source-notice')).toHaveCount(0);
	await expect(page.getByText(dueTitle)).toHaveCount(0);

	const demoPlan = await fetchPlan(page, today, tomorrow, today);
	expect(demoPlan.entries.some((entry) => entry.taskId === dueTask.id)).toBe(false);
	expect(demoPlan.entries.some((entry) => entry.taskId === futureTask.id)).toBe(false);

	const attempt = await page.request.post('/api/plan/entries', {
		data: { taskId: futureTask.id, plannedDate: today },
	});
	expect(attempt.status()).toBe(404);
	const uniqueAttempt = await page.request.post('/api/plan/entries', {
		data: { taskId: overdueTask.id, plannedDate: today },
	});
	expect(uniqueAttempt.status()).toBe(404);
});
