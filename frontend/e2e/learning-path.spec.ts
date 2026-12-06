import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

const BOB = { username: 'bob', password: 'bob-password' } as const;
const createdProjects: string[] = [];
const createdCredentials: string[] = [];
const createdResources: string[] = [];
const createdPlanEntries: string[] = [];

test.afterEach(async () => {
	await cleanupTestData(BOB, {
		projectIds: createdProjects.splice(0),
		mentorCredentialIds: createdCredentials.splice(0),
		resourceIds: createdResources.splice(0),
		planEntryIds: createdPlanEntries.splice(0),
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
	const response = await page.request.post('/api/projects', { data: { name } });
	expect(response.status()).toBe(201);
	const project = (await response.json()) as { id: string };
	createdProjects.push(project.id);
	return project.id;
}

async function formalRows(page: Page, projectId: string) {
	const [resources, tasks, chapters] = await Promise.all([
		page.request.get(`/api/resources?projectId=${projectId}`),
		page.request.get(`/api/tasks?projectId=${projectId}`),
		page.request.get(`/api/knowledge/chapters?projectId=${projectId}`),
	]);
	for (const response of [resources, tasks, chapters]) expect(response.ok()).toBeTruthy();
	return {
		resources: (await resources.json()) as unknown[],
		tasks: (await tasks.json()) as unknown[],
		chapters: (await chapters.json()) as unknown[],
	};
}

test('学习路径草稿：搜索交接、候选回填与零正式记录', async ({ page }) => {
	const stamp = Date.now();
	await login(page);
	const projectId = await createProject(page, `学习路径验收 ${stamp}`);

	await page.goto(`/projects/${projectId}/learning-path`);
	await expect(page.getByTestId('learning-path-section')).toBeVisible();
	await expect(page.getByText(/不会新增项目资料、知识点、任务或计划/)).toBeVisible();
	const beforeDrafts = await page.request.get(
		`/api/learning-path/drafts?projectId=${projectId}`,
	);
	expect((await beforeDrafts.json()) as unknown[]).toHaveLength(0);

	await page.getByLabel('你想学会什么？').fill(`四周掌握特征值 ${stamp}`);
	await page.getByRole('button', { name: '保存并生成搜索建议' }).click();
	await expect(page.getByText(`四周掌握特征值 ${stamp} 讲义 PDF`)).toBeVisible();
	const searchLink = page.getByRole('link', { name: /在 Bing 搜索/ }).first();
	await expect(searchLink).toHaveAttribute('target', '_blank');
	await expect(searchLink).toHaveAttribute('rel', 'noopener noreferrer');
	expect(await searchLink.getAttribute('href')).toContain('bing.com/search');

	// 外部搜索页在独立标签页打开；关闭后草稿仍在当前页面。
	const [searchPage] = await Promise.all([page.waitForEvent('popup'), searchLink.click()]);
	expect(new URL(searchPage.url()).hostname).toBe('www.bing.com');
	expect(searchPage.url()).toContain('bing.com/search');
	await searchPage.close();
	await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/learning-path`));
	await expect(page.getByText(`四周掌握特征值 ${stamp} 讲义 PDF`)).toBeVisible();

	await page.getByLabel('公开链接').fill('https://example.com/open-lecture');
	await page.getByLabel('标题（选填）').fill(`公开讲义 ${stamp}`);
	await page.getByRole('button', { name: '保存为外链' }).click();
	await expect(page.getByText('外链已保存，尚未读取正文')).toBeVisible();

	await page.getByLabel('上传学习资料候选').setInputFiles({
		name: `笔记-${stamp}.md`,
		mimeType: 'text/markdown',
		buffer: Buffer.from('# 特征值\n\n特征向量方向不变。'),
	});
	await expect(page.getByText(/已验证可读 · text\/markdown/)).toBeVisible();
	await expect(page.getByText(`笔记-${stamp}.md`, { exact: true }).first()).toBeVisible();

	// 刷新后草稿和候选仍在。
	await page.reload();
	await expect(page.getByText(`公开讲义 ${stamp}`)).toBeVisible();
	await expect(page.getByText(`笔记-${stamp}.md`, { exact: true }).first()).toBeVisible();

	const before = await formalRows(page, projectId);
	expect(before.resources).toHaveLength(0);
	expect(before.tasks).toHaveLength(0);
	expect(before.chapters).toHaveLength(0);

	await page.getByLabel(`移除候选 公开讲义 ${stamp}`).click();
	await expect(page.getByText(`公开讲义 ${stamp}`)).toHaveCount(0);
	await expect(page.getByText(`笔记-${stamp}.md`, { exact: true }).first()).toBeVisible();

	const after = await formalRows(page, projectId);
	expect(after).toEqual(before);
});

test('手机宽度下学习路径草稿不横向溢出', async ({ page }) => {
	const stamp = Date.now();
	await page.setViewportSize({ width: 390, height: 844 });
	await login(page);
	const projectId = await createProject(page, `学习路径手机 ${stamp}`);
	await page.goto(`/projects/${projectId}/learning-path`);
	await expect(page.getByTestId('learning-path-section')).toBeVisible();

	await page.getByLabel('你想学会什么？').fill(`手机上规划 ${stamp}`);
	await page.getByRole('button', { name: '保存并生成搜索建议' }).click();
	await expect(page.getByText(`手机上规划 ${stamp} 讲义 PDF`)).toBeVisible();

	await page.getByLabel('上传学习资料候选').setInputFiles({
		name: `手机笔记-${stamp}.md`,
		mimeType: 'text/markdown',
		buffer: Buffer.from('# 手机笔记'),
	});
	await expect(page.getByText(`手机笔记-${stamp}.md`, { exact: true }).first()).toBeVisible();
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
		),
	).toBe(true);
});

async function saveCredential(page: Page): Promise<void> {
	const response = await page.request.post('/api/mentor/credentials', {
		data: {
			credential: { type: 'fake_credential', api_key: 'e2e-secret' },
			model: 'fake-model',
		},
	});
	expect(response.status()).toBe(201);
	const credential = (await response.json()) as { id: string };
	createdCredentials.push(credential.id);
}

test('可编辑学习路径：选证据、生成、编辑/重排、保存并刷新恢复', async ({ page }) => {
	const stamp = Date.now();
	await login(page);
	const projectId = await createProject(page, `可编辑路径 ${stamp}`);
	await saveCredential(page);
	const uploaded = await page.request.post(
		`/api/resources/import?filename=path-two-${stamp}.md&projectId=${projectId}`,
		{
			headers: { 'content-type': 'application/octet-stream' },
			data: '第一段：特征向量方向不变。\n\n第二段：特征值描述缩放比例。',
		},
	);
	expect(uploaded.status()).toBe(201);
	const resource = (await uploaded.json()) as { id: string; title: string };
	createdResources.push(resource.id);

	await page.goto(`/projects/${projectId}/learning-path`);
	await page.getByLabel('你想学会什么？').fill(`两步掌握特征值 ${stamp}`);
	await page.getByRole('button', { name: '保存并生成搜索建议' }).click();
	const checkbox = page.getByRole('checkbox', { name: new RegExp(resource.title) });
	await expect(checkbox).toBeVisible();
	await checkbox.check();
	await page.getByRole('button', { name: '保存证据选择' }).click();
	await page.getByRole('button', { name: '生成学习路径' }).click();
	await expect(page.getByTestId('learning-path-step-step-1')).toBeVisible({ timeout: 15_000 });
	await expect(page.getByTestId('learning-path-step-step-2')).toBeVisible();

	const first = page.getByTestId('learning-path-step-step-1');
	await first.getByLabel('标题').fill(`编辑后的第一步 ${stamp}`);
	// Remove the prerequisite before reordering; keeping it would make the
	// prerequisite point forward and the server should reject that edit.
	await page
		.getByTestId('learning-path-step-step-2')
		.getByLabel('先修（只能选择更早步骤或已有知识点）')
		.selectOption([]);
	await page.getByRole('button', { name: '下移步骤 1' }).click();
	await page.getByRole('button', { name: '保存步骤' }).click();
	await expect(page.getByText('步骤已保存')).toBeVisible();

	await page.reload();
	const ordered = page.locator('[data-testid^="learning-path-step-"]');
	await expect(ordered).toHaveCount(2);
	await expect(ordered.first()).toContainText('step-2');
	await expect(ordered.nth(1).getByLabel('标题')).toHaveValue(`编辑后的第一步 ${stamp}`);

	const formal = await formalRows(page, projectId);
	expect(formal.resources).toHaveLength(1);
	expect(formal.tasks).toHaveLength(0);
	expect(formal.chapters).toHaveLength(0);

	await page.getByRole('button', { name: '重新生成' }).click();
	await expect(page.getByText('重新生成会替换当前步骤')).toBeVisible();
	await page.getByRole('button', { name: '取消' }).click();
	await expect(ordered.nth(1).getByLabel('标题')).toHaveValue(`编辑后的第一步 ${stamp}`);
});


function localDate(): string {
	const now = new Date();
	const month = String(now.getMonth() + 1).padStart(2, '0');
	const day = String(now.getDate()).padStart(2, '0');
	return `${now.getFullYear()}-${month}-${day}`;
}

async function completeFormalRows(page: Page, projectId: string) {
	const today = localDate();
	const from = new Date();
	from.setDate(from.getDate() - 20);
	const to = new Date();
	to.setDate(to.getDate() + 20);
	const date = (value: Date) =>
		`${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
	const [resources, chapters, nodes, tasks, assessments, plan] = await Promise.all([
		page.request.get(`/api/resources?projectId=${projectId}`),
		page.request.get(`/api/knowledge/chapters?projectId=${projectId}`),
		page.request.get(`/api/knowledge/nodes?projectId=${projectId}`),
		page.request.get(`/api/tasks?projectId=${projectId}`),
		page.request.get(`/api/assessments?projectId=${projectId}`),
		page.request.get(`/api/plan?from=${date(from)}&to=${date(to)}&today=${today}`),
	]);
	for (const response of [resources, chapters, nodes, tasks, assessments, plan]) {
		expect(response.ok()).toBeTruthy();
	}
	return {
		resources: (await resources.json()) as Array<{ id: string }>,
		chapters: (await chapters.json()) as Array<{ id: string }>,
		nodes: (await nodes.json()) as Array<{ id: string; resourceIds: string[] }>,
		tasks: (await tasks.json()) as Array<{ id: string }>,
		assessments: (await assessments.json()) as Array<{ id: string }>,
		planEntries: ((await plan.json()) as { entries: Array<{ id: string }> }).entries,
	};
}

test('完整应用闭环：草稿不写正式记录，确认后落库并可刷新恢复', async ({ page }) => {
	const stamp = Date.now();
	await login(page);
	const projectId = await createProject(page, `完整应用验收 ${stamp}`);
	await saveCredential(page);
	let applyRequests = 0;
	page.on('request', (request) => {
		if (request.method() === 'POST' && request.url().includes('/apply')) applyRequests += 1;
	});

	await page.goto(`/projects/${projectId}/learning-path`);
	await page.getByLabel('你想学会什么？').fill(`两步验收 ${stamp}`);
	await page.getByRole('button', { name: '保存并生成搜索建议' }).click();

	await page.getByLabel('上传学习资料候选').setInputFiles({
		name: `完整候选-${stamp}.md`,
		mimeType: 'text/markdown',
		buffer: Buffer.from('第一段：特征向量方向不变。\n\n第二段：特征值描述缩放比例。'),
	});
	await expect(page.getByText(`完整候选-${stamp}.md`, { exact: true }).first()).toBeVisible();
	await expect(page.getByText(/已验证可读 · text\/markdown/)).toBeVisible();
	await page.getByRole('checkbox', { name: new RegExp(`完整候选-${stamp}`) }).check();
	await page.getByRole('button', { name: '保存证据选择' }).click();
	await page.getByRole('button', { name: '生成学习路径' }).click();
	await expect(page.getByTestId('learning-path-step-step-1')).toBeVisible({ timeout: 15_000 });
	await expect(page.getByTestId('learning-path-step-step-2')).toBeVisible();

	const before = await completeFormalRows(page, projectId);
	expect(before.resources).toHaveLength(0);
	expect(before.chapters).toHaveLength(0);
	expect(before.nodes).toHaveLength(0);
	expect(before.tasks).toHaveLength(0);
	expect(before.planEntries).toHaveLength(0);
	expect(before.assessments).toHaveLength(0);

	const firstStep = page.getByTestId('learning-path-step-step-1');
	const reviewedTitle = `审核后的第一步 ${stamp}`;
	const today = localDate();
	await firstStep.getByLabel('标题').fill(reviewedTitle);
	await firstStep.getByLabel('计划日期').fill(today);
	await page.getByRole('button', { name: '保存步骤' }).click();
	await expect(page.getByText('步骤已保存')).toBeVisible();
	await page.reload();
	await expect(
		page.getByTestId('learning-path-step-step-1').getByLabel('标题'),
	).toHaveValue(reviewedTitle);
	await expect(
		page.getByTestId('learning-path-step-step-1').getByLabel('计划日期'),
	).toHaveValue(today);

	const appliedBefore = await completeFormalRows(page, projectId);
	expect(appliedBefore.resources).toHaveLength(0);

	await page.getByTestId('learning-path-apply').click();
	const dialog = page.getByRole('dialog');
	await expect(dialog).toBeVisible();
	await expect(dialog).toContainText(`完整应用验收 ${stamp}`);
	await expect(dialog).toContainText('2 个步骤');
	expect(applyRequests).toBe(0);
	await dialog.getByRole('button', { name: '取消' }).click();
	expect(applyRequests).toBe(0);
	expect((await completeFormalRows(page, projectId)).resources).toHaveLength(0);

	await page.getByTestId('learning-path-apply').click();
	await page.getByRole('dialog').getByRole('button', { name: '确认应用' }).click();
	await expect(page.getByTestId('learning-path-applied')).toBeVisible({ timeout: 15_000 });
	expect(applyRequests).toBe(1);

	const after = await completeFormalRows(page, projectId);
	expect(after.resources).toHaveLength(1);
	expect(after.chapters).toHaveLength(1);
	expect(after.nodes).toHaveLength(2);
	expect(after.tasks).toHaveLength(2);
	expect(after.planEntries).toHaveLength(1);
	expect(after.assessments).toHaveLength(0);
	expect(after.nodes[1]?.resourceIds).toContain(after.resources[0]?.id);

	const draftList = (await (
		await page.request.get(`/api/learning-path/drafts?projectId=${projectId}`)
	).json()) as Array<{
		id: string;
		status: string;
		version: number;
		appliedResult: {
			version: number;
			resourceIds: string[];
			nodeIds: Record<string, string>;
			taskIds: Record<string, string>;
			planEntryIds: Record<string, string>;
			artifactIds: string[];
		};
	}>;
	expect(draftList[0]?.status).toBe('applied');
	const result = draftList[0]?.appliedResult;
	expect(result?.resourceIds).toEqual(after.resources.map((item) => item.id));
	expect(Object.values(result?.nodeIds ?? {}).sort()).toEqual(
		after.nodes.map((item) => item.id).sort(),
	);
	expect(Object.values(result?.taskIds ?? {}).sort()).toEqual(
		after.tasks.map((item) => item.id).sort(),
	);
	expect(Object.values(result?.planEntryIds ?? {}).sort()).toEqual(
		after.planEntries.map((item) => item.id).sort(),
	);
	expect(result?.artifactIds).toHaveLength(7);
	createdResources.push(...after.resources.map((item) => item.id));
	createdPlanEntries.push(...after.planEntries.map((item) => item.id));

	const repeated = await page.request.post(
		`/api/learning-path/drafts/${draftList[0]?.id}/apply`,
		{ data: { version: result?.version } },
	);
	expect(repeated.status()).toBe(200);
	expect((await repeated.json()) as Record<string, unknown>).toMatchObject(result ?? {});

	await page.reload();
	await expect(page.getByTestId('learning-path-applied')).toBeVisible();
	await expect(page.getByRole('link', { name: /查看知识结构/ })).toBeVisible();
	await expect(page.getByLabel('你想学会什么？')).toBeDisabled();
	expect(await page.getByTestId('learning-path-apply').count()).toBe(0);
});
