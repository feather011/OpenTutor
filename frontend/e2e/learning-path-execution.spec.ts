import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

const BOB = { username: 'bob', password: 'bob-password' } as const;
const createdProjects: string[] = [];
const createdCredentials: string[] = [];
const createdResources: string[] = [];

test.afterEach(async () => {
	await cleanupTestData(BOB, {
		projectIds: createdProjects.splice(0),
		mentorCredentialIds: createdCredentials.splice(0),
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

function localDate(offsetDays = 0): string {
	const value = new Date();
	value.setDate(value.getDate() + offsetDays);
	return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
}

async function applyPath(page: Page, stamp: number) {
	const project = await page.request.post('/api/projects', {
		data: { name: `E2E 执行视图 ${stamp}` },
	});
	expect(project.status()).toBe(201);
	const projectId = (await project.json()).id as string;
	createdProjects.push(projectId);
	const resource = await page.request.post(
		`/api/resources/import?filename=exec-${stamp}.md&projectId=${projectId}`,
		{
			headers: { 'content-type': 'application/octet-stream' },
			data: Buffer.from('第一段：特征向量方向不变。\n\n第二段：特征值描述缩放比例。'),
		},
	);
	expect(resource.status()).toBe(201);
	const resourceId = (await resource.json()).id as string;
	createdResources.push(resourceId);
	const credential = await page.request.post('/api/mentor/credentials', {
		data: {
			credential: { type: 'fake_credential', api_key: 'e2e-secret' },
			model: 'fake-model',
		},
	});
	expect(credential.status()).toBe(201);
	createdCredentials.push((await credential.json()).id);

	const draft = await page.request.post('/api/learning-path/drafts', {
		data: { projectId, goal: `两步掌握执行 ${stamp}`, timeframe: '4 周' },
	});
	expect(draft.status()).toBe(201);
	const draftId = (await draft.json()).id as string;
	const selected = await page.request.put(
		`/api/learning-path/drafts/${draftId}/sources`,
		{ data: { resourceIds: [resourceId], candidateIds: [], version: 1 } },
	);
	expect(selected.ok()).toBeTruthy();
	const generated = await page.request.post(
		`/api/learning-path/drafts/${draftId}/generate`,
		{ data: { version: 2 } },
	);
	expect(generated.ok()).toBeTruthy();
	const draftBody = (await (
		await page.request.get(`/api/learning-path/drafts/${draftId}`)
	).json()) as {
		version: number;
		steps: Array<{
			id: string;
			title: string;
			objective: string;
			estimatedMinutes: number;
			prerequisiteIds: string[];
			plannedDate: string | null;
		}>;
	};
	const stepTitle = `步骤一 ${stamp}`;
	const steps = draftBody.steps.map((step, index) => ({
		id: step.id,
		title: index === 0 ? stepTitle : step.title,
		objective: step.objective,
		estimatedMinutes: step.estimatedMinutes,
		plannedDate: index === 0 ? localDate() : null,
		prerequisiteIds: step.prerequisiteIds,
	}));
	const saved = await page.request.put(
		`/api/learning-path/drafts/${draftId}/steps`,
		{ data: { version: draftBody.version, steps } },
	);
	expect(saved.ok()).toBeTruthy();
	const savedBody = await saved.json();
	const applied = await page.request.post(
		`/api/learning-path/drafts/${draftId}/apply`,
		{ data: { version: savedBody.version } },
	);
	expect(applied.ok()).toBeTruthy();
	return {
		projectId,
		resourceId,
		draftId,
		stepTitle,
		applied: (await applied.json()) as {
			nodeIds: Record<string, string>;
			taskIds: Record<string, string>;
			planEntryIds: Record<string, string>;
		},
	};
}

async function findAssessment(page: Page, projectId: string, title: string): Promise<string> {
	const response = await page.request.get(`/api/assessments?projectId=${projectId}`);
	expect(response.ok()).toBeTruthy();
	const items = (await response.json()) as Array<{ id: string; title: string }>;
	const found = items.find((item) => item.title === title);
	expect(found).toBeTruthy();
	return (found as { id: string }).id;
}

test('执行视图完整闭环：任务完成、界面建评估、证据回流与刷新恢复', async ({ page }) => {
	const stamp = Date.now();
	await login(page);
	const { projectId, stepTitle, applied } = await applyPath(page, stamp);

	await page.goto(`/projects/${projectId}/learning-path`);
	const panel = page.getByTestId('learning-path-execution-step-1');
	await expect(panel).toBeVisible();
	await expect(panel).toContainText('任务待开始');
	await expect(panel).toContainText('未评估');
	await expect(panel).toContainText('只有关联本知识点的评估和练习会显示在这里。');

	// 通过任务页完成任务，执行视图保持“未评估”。
	await page.goto(`/tasks?project=${projectId}`);
	await page.getByRole('checkbox', { name: `标记「${stepTitle}」为已完成` }).click();
	await page.goto(`/projects/${projectId}/learning-path`);
	await expect(panel).toContainText('任务已完成');
	await expect(page.getByTestId('learning-path-suggestions')).toContainText('尚未评估');

	// 从步骤进入评估页：知识点已预选，通过界面录入题目并提交。
	const assessmentTitle = `步骤评估 ${stamp}`;
	await panel.getByRole('link', { name: '针对本步骤做评估' }).click();
	await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/assessments\\?nodeId=`));
	const dialog = page.getByRole('dialog');
	await expect(dialog).toBeVisible();
	await expect(
		page.getByRole('checkbox', { name: `覆盖知识点「${stepTitle}」` }),
	).toBeChecked();
	await page.locator('#assessment-title').fill(assessmentTitle);
	await page.getByLabel('第 1 题题干').fill('特征向量方向会怎样？');
	await page.getByLabel('第 1 题选项 1').fill('反转');
	await page.getByLabel('第 1 题选项 2').fill('不变');
	await page.getByLabel('第 1 题第 2 项为正确答案').check();
	await page.getByRole('button', { name: '创建评估' }).click();
	await expect(page.getByText(assessmentTitle).first()).toBeVisible();

	const assessmentId = await findAssessment(page, projectId, assessmentTitle);
	await page.goto(`/assessments/${assessmentId}`);
	await page.getByLabel('第 1 题选项 2：不变').check();
	await page.getByTestId('assessment-submit').click();
	await expect(page.getByText('回答正确。')).toBeVisible();

	// 回到执行视图：证据来自刚提交的评估，任务完成不再触发“未评估”建议。
	await page.goto(`/projects/${projectId}/learning-path`);
	await expect(panel).toContainText('本知识点掌握 100%');
	await expect(panel).toContainText(assessmentTitle);
	await expect(page.getByTestId('learning-path-suggestions')).toHaveCount(0);

	await page.reload();
	await expect(panel).toContainText('本知识点掌握 100%');
	await expect(panel).toContainText(assessmentTitle);
	expect(applied.nodeIds['step-1']).toBeTruthy();
});

test('执行视图在 390px 下不横向溢出', async ({ page }) => {
	const stamp = Date.now();
	await page.setViewportSize({ width: 390, height: 844 });
	await login(page);
	const { projectId } = await applyPath(page, stamp);

	await page.goto(`/projects/${projectId}/learning-path`);
	await expect(page.getByTestId('learning-path-execution-step-1')).toBeVisible();
	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth - window.innerWidth,
	);
	expect(overflow).toBeLessThanOrEqual(1);
});

test('执行视图边界：改期、移除安排、资源失效与节点删除', async ({ page }) => {
	const stamp = Date.now();
	await login(page);
	const { projectId, resourceId, applied } = await applyPath(page, stamp);
	const entryId = applied.planEntryIds['step-1'];
	const nodeId = applied.nodeIds['step-1'];
	const taskId = applied.taskIds['step-1'];

	// 改期：旧日期保留为历史，当前计划使用新日期。
	const moved = await page.request.patch(`/api/plan/entries/${entryId}`, {
		data: { plannedDate: localDate(3) },
	});
	expect(moved.ok()).toBeTruthy();
	await page.goto(`/projects/${projectId}/learning-path`);
	const panel = page.getByTestId('learning-path-execution-step-1');
	await expect(panel).toContainText(`当前计划 ${localDate(3)}`);
	await expect(panel).toContainText(`原计划 ${localDate()}`);

	// 移除安排：当前日期消失，只保留原计划历史。
	const removed = await page.request.delete(`/api/plan/entries/${entryId}`);
	expect(removed.status()).toBe(204);
	await page.reload();
	await expect(panel).toContainText(`原计划 ${localDate()} · 当前安排已移除`);
	await expect(page.getByTestId('learning-path-suggestions')).toHaveCount(0);

	// 资源移出项目：不给阅读入口。
	const unlinked = await page.request.patch(`/api/resources/${resourceId}`, {
		data: { projectIds: [] },
	});
	expect(unlinked.ok()).toBeTruthy();
	await page.reload();
	await expect(panel).toContainText('已移出项目');
	await expect(panel.getByRole('link', { name: /阅读：/ })).toHaveCount(0);

	// 删除任务与节点：状态显式，不把删除节点说成未评估。
	expect((await page.request.delete(`/api/tasks/${taskId}`)).status()).toBe(204);
	expect((await page.request.delete(`/api/knowledge/nodes/${nodeId}`)).status()).toBe(204);
	await page.reload();
	await expect(panel).toContainText('任务已删除');
	await expect(panel).toContainText('知识点已删除，证据不可用。');
	await expect(panel).not.toContainText('未评估');
});
