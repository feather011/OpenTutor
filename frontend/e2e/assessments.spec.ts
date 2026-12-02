import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

/**
 * 评估与学习证据的端到端回归。
 *
 * 覆盖只有真实浏览器 + 真实后端才能确认的闭环：
 * 建评估（含覆盖知识点与题目）→ 作答 → 提交 → 查看结果 → 知识点掌握度更新 →
 * 证据可追溯到评估 → 刷新后仍在 → 删除评估后掌握度回到「未评估」。
 *
 * 前置条件与账号见 `e2e/README.md`；`VITE_OT_HYBRID_DOMAINS` 必须包含
 * `assessments`（以及 `knowledge`），否则页面会用演示数据。
 */

const BOB = { username: 'bob', password: 'bob-password' } as const;
const DEMO = { username: 'demo', password: 'dev-password' } as const;

const createdProjects: string[] = [];
const createdAssessments: string[] = [];

test.afterEach(async () => {
	await cleanupTestData(BOB, {
		projectIds: createdProjects.splice(0),
		assessmentIds: createdAssessments.splice(0),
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

/** 通过 API 准备一个章节与知识点（评估测试聚焦评估本身）。 */
async function createNode(
	page: Page,
	projectId: string,
	chapterTitle: string,
	nodeTitle: string,
): Promise<string> {
	const chapter = await page.request.post('/api/knowledge/chapters', {
		data: { projectId, title: chapterTitle },
	});
	expect(chapter.status()).toBe(201);
	const node = await page.request.post('/api/knowledge/nodes', {
		data: { chapterId: (await chapter.json()).id, title: nodeTitle },
	});
	expect(node.status()).toBe(201);
	return (await node.json()).id;
}

async function findAssessment(page: Page, projectId: string, title: string): Promise<string> {
	const response = await page.request.get(
		`/api/assessments?projectId=${encodeURIComponent(projectId)}`,
	);
	expect(response.ok()).toBeTruthy();
	const items = (await response.json()) as Array<{ id: string; title: string }>;
	const found = items.find((item) => item.title === title);
	expect(found, '评估应当出现在当前账号的列表里').toBeTruthy();
	const id = (found as { id: string }).id;
	createdAssessments.push(id);
	return id;
}

/** 通过评估表单创建一份只有一道单选题的评估，并覆盖指定知识点。 */
async function createAssessmentThroughUi(
	page: Page,
	projectId: string,
	title: string,
	nodeTitle: string,
	options: { correct: string; wrong: string },
): Promise<void> {
	await page.goto(`/projects/${projectId}/assessments`);
	await page.getByTestId('assessment-create').click();
	await page.locator('#assessment-title').fill(title);
	await page.getByRole('checkbox', { name: `覆盖知识点「${nodeTitle}」` }).check();
	await page.getByLabel('第 1 题题干').fill('以下哪个是矩阵？');
	await page.getByLabel('第 1 题选项 1').fill(options.wrong);
	await page.getByLabel('第 1 题选项 2').fill(options.correct);
	await page.getByLabel('第 1 题第 2 项为正确答案').check();
	await page.getByRole('button', { name: '创建评估' }).click();
	await expect(page.getByText(title).first()).toBeVisible();
}

test('评估完整闭环：创建 → 作答 → 结果 → 掌握度 → 删除后回到未评估', async ({ page }) => {
	const stamp = Date.now();
	const projectName = `E2E 评估项目 ${stamp}`;
	const chapterTitle = `E2E 评估章节 ${stamp}`;
	const nodeTitle = `E2E 评估知识点 ${stamp}`;
	const assessmentTitle = `E2E 评估 ${stamp}`;
	await login(page, BOB);

	const projectId = await createProject(page, projectName);
	await createNode(page, projectId, chapterTitle, nodeTitle);

	// 创建评估：覆盖知识点，一道单选，正确答案是第二项。
	await createAssessmentThroughUi(page, projectId, assessmentTitle, nodeTitle, {
		correct: '矩阵',
		wrong: '标量',
	});
	const assessmentId = await findAssessment(page, projectId, assessmentTitle);

	// 作答并提交。
	await page.goto(`/assessments/${assessmentId}`);
	await page.getByLabel('第 1 题选项 2：矩阵').check();
	await page.getByTestId('assessment-submit').click();
	await expect(page.getByText('回答正确。')).toBeVisible();
	await expect(page.getByText('1 / 1 分').first()).toBeVisible();

	// 知识点获得真实掌握度（100% → 掌握），证据可追溯到这次评估。
	await page.goto(`/projects/${projectId}/knowledge`);
	await expect(page.getByText('掌握').first()).toBeVisible();
	await expect(page.getByText(/100% · 1 条证据/)).toBeVisible();
	await page.getByRole('link', { name: `评估「${assessmentTitle}」` }).first().click();
	await expect(page).toHaveURL(new RegExp(`/assessments/${assessmentId}$`));

	// 刷新后数据仍在。
	await page.reload();
	await expect(page.getByText('回答正确。')).toBeVisible();

	// 删除评估：证据消失，知识点回到「未评估」。
	await page.goto(`/projects/${projectId}/assessments`);
	await page.getByRole('button', { name: `删除「${assessmentTitle}」` }).click();
	await expect(page.getByText(/题目与作答记录会一并删除/)).toBeVisible();
	await page.getByRole('button', { name: '确认删除' }).click();
	await expect(page.getByText(assessmentTitle)).toHaveCount(0);

	await page.goto(`/projects/${projectId}/knowledge`);
	await expect(page.getByText('未评估').first()).toBeVisible();
	expect((await page.request.get(`/api/assessments/${assessmentId}`)).status()).toBe(404);
});

test('答错时结果如实标记，掌握度仍由证据决定', async ({ page }) => {
	const stamp = Date.now();
	const projectName = `E2E 答错项目 ${stamp}`;
	const nodeTitle = `E2E 答错知识点 ${stamp}`;
	const assessmentTitle = `E2E 答错评估 ${stamp}`;
	await login(page, BOB);

	const projectId = await createProject(page, projectName);
	await createNode(page, projectId, `E2E 章节 ${stamp}`, nodeTitle);
	await createAssessmentThroughUi(page, projectId, assessmentTitle, nodeTitle, {
		correct: '矩阵',
		wrong: '标量',
	});
	const assessmentId = await findAssessment(page, projectId, assessmentTitle);

	// 故意选错。
	await page.goto(`/assessments/${assessmentId}`);
	await page.getByLabel('第 1 题选项 1：标量').check();
	await page.getByTestId('assessment-submit').click();
	await expect(page.getByText('回答错误。')).toBeVisible();
	await expect(page.getByText('0 / 1 分').first()).toBeVisible();

	// 有证据但得分为 0：显示「学习中」，不是「未评估」，也不是「掌握」。
	await page.goto(`/projects/${projectId}/knowledge`);
	await expect(page.getByText('学习中').first()).toBeVisible();
	await expect(page.getByText(/0% · 1 条证据/)).toBeVisible();
});

test('跨账号隔离：他人看不到、读不到、改不了评估', async ({ page }) => {
	const stamp = Date.now();
	const projectName = `E2E 隔离评估项目 ${stamp}`;
	const nodeTitle = `E2E 隔离评估知识点 ${stamp}`;
	const assessmentTitle = `E2E 隔离评估 ${stamp}`;
	await login(page, BOB);

	const projectId = await createProject(page, projectName);
	await createNode(page, projectId, `E2E 章节 ${stamp}`, nodeTitle);
	await createAssessmentThroughUi(page, projectId, assessmentTitle, nodeTitle, {
		correct: '矩阵',
		wrong: '标量',
	});
	const assessmentId = await findAssessment(page, projectId, assessmentTitle);

	await page.getByRole('button', { name: '退出' }).click();
	await login(page, DEMO);

	// 页面：详情页明确「未找到」，不泄露标题。
	await page.goto(`/assessments/${assessmentId}`);
	await expect(page.getByText('未找到该评估')).toBeVisible();
	await expect(page.getByText(assessmentTitle)).toHaveCount(0);

	// API：读、改、删、提交、结果都 404。
	const read = await page.request.get(`/api/assessments/${assessmentId}`);
	const patch = await page.request.patch(`/api/assessments/${assessmentId}`, {
		data: { title: '被改掉的名字' },
	});
	const submit = await page.request.post(`/api/assessments/${assessmentId}/submit`, {
		data: { answers: [] },
	});
	const result = await page.request.get(`/api/assessments/${assessmentId}/result`);
	const remove = await page.request.delete(`/api/assessments/${assessmentId}`);

	for (const response of [read, patch, submit, result, remove]) {
		expect(response.status()).toBe(404);
	}
	expect(await read.text()).not.toContain(assessmentTitle);
});

test('删除项目时评估与作答一并消失，知识点也随之删除', async ({ page }) => {
	const stamp = Date.now();
	const projectName = `E2E 删项目评估 ${stamp}`;
	const nodeTitle = `E2E 待删知识点 ${stamp}`;
	const assessmentTitle = `E2E 待删评估 ${stamp}`;
	await login(page, BOB);

	const projectId = await createProject(page, projectName);
	const nodeId = await createNode(page, projectId, `E2E 章节 ${stamp}`, nodeTitle);
	await createAssessmentThroughUi(page, projectId, assessmentTitle, nodeTitle, {
		correct: '矩阵',
		wrong: '标量',
	});
	const assessmentId = await findAssessment(page, projectId, assessmentTitle);

	expect((await page.request.delete(`/api/projects/${projectId}`)).status()).toBe(204);

	expect((await page.request.get(`/api/assessments/${assessmentId}`)).status()).toBe(404);
	expect((await page.request.get(`/api/knowledge/nodes/${nodeId}`)).status()).toBe(404);
});
