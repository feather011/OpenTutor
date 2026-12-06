import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

const BOB = { username: 'bob', password: 'bob-password' } as const;

const createdProjects: string[] = [];
const createdResources: string[] = [];
const createdSessions: string[] = [];
const createdCredentials: string[] = [];

test.afterEach(async () => {
	await cleanupTestData(BOB, {
		projectIds: createdProjects.splice(0),
		resourceIds: createdResources.splice(0),
		mentorSessionIds: createdSessions.splice(0),
		mentorCredentialIds: createdCredentials.splice(0),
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

async function saveCredential(page: Page): Promise<void> {
	const response = await page.request.post('/api/mentor/credentials', {
		data: {
			credential: { type: 'fake_credential', api_key: 'acceptance-secret' },
			model: 'fake-model',
		},
	});
	expect(response.status()).toBe(201);
	const credential = (await response.json()) as { id: string };
	createdCredentials.push(credential.id);
}

async function createSession(
	page: Page,
	projectId: string,
	title: string,
): Promise<string> {
	const response = await page.request.post('/api/mentor/sessions', {
		data: { projectId, title },
	});
	expect(response.status()).toBe(201);
	const session = (await response.json()) as { id: string };
	createdSessions.push(session.id);
	return session.id;
}

async function uploadNote(
	page: Page,
	projectId: string,
	filename: string,
	text: string,
): Promise<{ id: string; title: string }> {
	const response = await page.request.post(
		`/api/resources/import?filename=${encodeURIComponent(filename)}&projectId=${projectId}`,
		{
			headers: { 'content-type': 'application/octet-stream' },
			data: text,
		},
	);
	expect(response.status()).toBe(201);
	const resource = (await response.json()) as { id: string; title: string };
	createdResources.push(resource.id);
	return resource;
}

async function setSessionResources(
	page: Page,
	sessionId: string,
	resourceIds: string[],
): Promise<void> {
	const response = await page.request.put(`/api/mentor/sessions/${sessionId}/resources`, {
		data: { resourceIds },
	});
	expect(response.status()).toBe(200);
}

async function sendViaApi(
	page: Page,
	sessionId: string,
	content: string,
	answerScope: 'general' | 'project' | 'selected',
): Promise<void> {
	const response = await page.request.post(`/api/mentor/sessions/${sessionId}/messages`, {
		data: { content, answerScope },
	});
	expect(response.ok()).toBeTruthy();
	await response.text();
}

async function sessions(page: Page, projectId: string) {
	const response = await page.request.get(`/api/mentor/sessions?projectId=${projectId}`);
	expect(response.ok()).toBeTruthy();
	return (await response.json()) as { items: Array<{ id: string }> };
}

async function messages(page: Page, sessionId: string) {
	const response = await page.request.get(`/api/mentor/sessions/${sessionId}/messages`);
	expect(response.ok()).toBeTruthy();
	return (await response.json()) as {
		items: Array<{
			role: string;
			status: string;
			answerScope?: string;
			content: string;
		}>;
	};
}

async function waitForSettled(page: Page, sessionId: string): Promise<void> {
	await expect
		.poll(async () => {
			const last = (await messages(page, sessionId)).items.at(-1);
			return last ? `${last.role}:${last.status}` : 'empty';
		})
		.toMatch(/^assistant:(complete|interrupted|failed)$/);
}

function textarea(page: Page) {
	return page.getByLabel('导师消息');
}

async function expandLastActivity(page: Page) {
	const toggle = page.getByTestId('mentor-activity-toggle').last();
	await expect(toggle).toBeVisible();
	await toggle.click();
	const details = page.getByTestId('mentor-activity-details').last();
	await expect(details).toBeVisible();
	return details;
}

function documentFits(page: Page): Promise<boolean> {
	return page.evaluate(
		() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
	);
}

test('验收 1：新会话显示项目身份，默认搜索项目资料，发送后才创建会话', async ({ page }) => {
	const stamp = Date.now();
	await login(page);
	const projectId = await createProject(page, `验收新会话 ${stamp}`);
	await saveCredential(page);

	await page.goto(`/mentor?project=${projectId}`);
	await expect(page.getByTestId('mentor-new-session')).toBeVisible();
	await expect(page.getByLabel('回答方式')).toHaveValue('project');
	expect((await sessions(page, projectId)).items).toHaveLength(0);

	await textarea(page).fill(`新会话问题 ${stamp}`);
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page).toHaveURL(/session=/);
	const sessionId = new URL(page.url()).searchParams.get('session');
	expect(sessionId).toBeTruthy();
	createdSessions.push(sessionId as string);
	await waitForSettled(page, sessionId as string);

	await expect(page.getByTestId('mentor-current-project')).toContainText(`验收新会话 ${stamp}`);
	await expect(page.locator('header')).toContainText(`新会话问题 ${stamp}`);
	expect((await sessions(page, projectId)).items).toHaveLength(1);
});

test('验收 2：从资源详情进入时默认只搜索已选资料，并引用该资料', async ({ page }) => {
	const stamp = Date.now();
	await login(page);
	const projectId = await createProject(page, `验收资源入口 ${stamp}`);
	await saveCredential(page);
	const resource = await uploadNote(
		page,
		projectId,
		`acceptance-${stamp}.md`,
		'光合作用把光能转化为化学能。\n\n叶绿体是光合作用的主要场所。\n\n光反应产生 ATP 和 NADPH。',
	);

	await page.goto(`/library/${resource.id}`);
	await page.getByTestId('ask-mentor').click();
	await expect(page).toHaveURL(/scope=selected/);
	const sessionId = new URL(page.url()).searchParams.get('session');
	expect(sessionId).toBeTruthy();
	createdSessions.push(sessionId as string);
	await expect(page.getByLabel('回答方式')).toHaveValue('selected');

	await page.getByTestId('mentor-sources-toggle').click();
	await expect(page.getByTestId('mentor-sources')).toContainText(resource.title);

	await textarea(page).fill('光合作用发生在哪里？');
	await page.getByRole('button', { name: '发送' }).click();
	await waitForSettled(page, sessionId as string);
	const activity = await expandLastActivity(page);
	await expect(activity).toContainText('已选资料');
	await expect(activity).toContainText('回答引用');
	await expect(page.getByTestId('mentor-citation').first()).toBeVisible();
	expect(await page.getByTestId('mentor-citation').count()).toBeGreaterThan(0);
});

test('验收 3：三种范围说明准确，重试沿用原问题的范围', async ({ page }) => {
	const stamp = Date.now();
	await login(page);
	const projectId = await createProject(page, `验收范围 ${stamp}`);
	await saveCredential(page);
	const resource = await uploadNote(
		page,
		projectId,
		`scope-${stamp}.md`,
		'特征向量是方向不变的向量。\n\n特征值描述缩放比例。',
	);
	const sessionId = await createSession(page, projectId, `范围会话 ${stamp}`);
	await setSessionResources(page, sessionId, [resource.id]);

	await page.goto(`/mentor?session=${sessionId}`);
	const scope = page.getByLabel('回答方式');
	await expect(scope).toHaveValue('project');
	await expect(page.getByText('每次发送前搜索当前项目中可读的资料正文。')).toBeVisible();
	await scope.selectOption('general');
	await expect(
		page.getByText('不预先搜索正文；导师仍可按需读取项目学习数据和本轮已选原文。'),
	).toBeVisible();
	await scope.selectOption('selected');
	await expect(
		page.getByText('只搜索「本轮资料」中仍属于本项目的可读内容。'),
	).toBeVisible();

	await scope.selectOption('general');
	await textarea(page).fill('触发失败');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.getByText('导师暂时无法回答，请稍后重试。')).toBeVisible({
		timeout: 15_000,
	});
	await expect(page.getByTestId('mentor-retry-message')).toHaveCount(1);

	// 重试前把界面切到另一个范围；重试仍应使用失败问题原来的 general。
	await scope.selectOption('project');
	await page.getByTestId('mentor-retry-message').click();
	await expect(page.getByTestId('mentor-retry-message')).toHaveCount(0, {
		timeout: 15_000,
	});
	await waitForSettled(page, sessionId);
	const retried = await messages(page, sessionId);
	const failedUser = retried.items.filter((item) => item.role === 'user').at(-1);
	expect(failedUser?.answerScope).toBe('general');
	expect(retried.items.at(-1)?.status).toBe('complete');
});

test('验收 4：回答下只有一个本轮依据，引用条目和原文分别折叠', async ({ page }) => {
	const stamp = Date.now();
	await login(page);
	const projectId = await createProject(page, `验收引用 ${stamp}`);
	await saveCredential(page);
	const marker = `光合作用标记 ${stamp}`;
	const resource = await uploadNote(
		page,
		projectId,
		`citation-${stamp}.md`,
		`${marker}：光能转化为化学能。\n\n叶绿体是主要场所。`,
	);
	const sessionId = await createSession(page, projectId, `引用会话 ${stamp}`);
	await setSessionResources(page, sessionId, [resource.id]);
	await sendViaApi(page, sessionId, marker, 'selected');

	await page.goto(`/mentor?session=${sessionId}`);
	await expect(page.getByTestId('mentor-activity-toggle')).toHaveCount(1);
	await expect(page.getByRole('button', { name: /本轮用到的原文/ })).toHaveCount(0);
	const details = await expandLastActivity(page);
	await expect(details).toContainText('核对引用原文');
	const citation = page.getByTestId('mentor-citation').first();
	await expect(citation).toContainText('第 1 段');
	await expect(citation).not.toContainText('引用到的原文');
	await citation.getByRole('button', { name: '展开' }).click();
	await expect(citation).toContainText('引用到的原文');
	await expect(citation).toContainText(marker);
});

test('验收 5：切换会话更新项目与标题，归档会话只读', async ({ page }) => {
	const stamp = Date.now();
	await login(page);
	const firstProject = await createProject(page, `验收历史甲 ${stamp}`);
	const secondProject = await createProject(page, `验收历史乙 ${stamp}`);
	const first = await createSession(page, firstProject, `历史会话甲 ${stamp}`);
	const second = await createSession(page, secondProject, `历史会话乙 ${stamp}`);

	await page.goto(`/mentor?session=${first}`);
	await expect(page.getByTestId('mentor-current-project')).toHaveText(`验收历史甲 ${stamp}`);
	await expect(page.locator('header')).toContainText(`历史会话甲 ${stamp}`);

	await page.goto(`/mentor?session=${second}`);
	await expect(page.getByTestId('mentor-current-project')).toHaveText(`验收历史乙 ${stamp}`);
	await expect(page.locator('header')).toContainText(`历史会话乙 ${stamp}`);

	expect((await page.request.post(`/api/mentor/sessions/${second}/archive`)).status()).toBe(200);
	await page.reload();
	await expect(page.getByTestId('mentor-session-archived')).toBeVisible();
	await expect(textarea(page)).toBeDisabled();
});

test('验收 6：手机导师工作区与阅读页依据无横向溢出', async ({ page }) => {
	const stamp = Date.now();
	await page.setViewportSize({ width: 390, height: 844 });
	await login(page);
	const projectId = await createProject(page, `验收手机 ${stamp}`);
	await saveCredential(page);
	const resource = await uploadNote(
		page,
		projectId,
		`mobile-${stamp}.md`,
		'手机选段标记：这一段是导师唯一允许使用的证据。\n\n第二段不应作为选段证据。',
	);
	const sessionId = await createSession(page, projectId, `手机会话 ${stamp}`);

	await page.goto(`/read/${resource.id}?projectId=${projectId}&session=${sessionId}`);
	await page.getByTestId('reading-pane').waitFor({ state: 'visible' });
	await page.locator('[data-paragraph-id="p1"]').selectText();
	await page.getByTestId('reading-pane').dispatchEvent('pointerup');
	await expect(page.getByTestId('reading-focus-context')).toBeVisible();
	await page.getByTestId('reading-composer').fill('这一段讲了什么？');
	await page.getByTestId('reading-send').click();
	await waitForSettled(page, sessionId);
	await page.getByTestId('mentor-activity-toggle').last().click();
	const citation = page.getByTestId('mentor-citation').first();
	await expect(citation).toContainText('第 2 段');
	expect(await documentFits(page)).toBe(true);

	await page.goto(`/mentor?session=${sessionId}`);
	await expandLastActivity(page);
	await expect(page.getByTestId('mentor-activity-details')).toContainText('选段');
	await expect(page.getByLabel('回答方式')).toBeVisible();
	await expect(page.getByTestId('mentor-model-trigger')).toBeVisible();
	expect(await documentFits(page)).toBe(true);
	const activityFits = await page.evaluate(() =>
		[...document.querySelectorAll('[data-testid="mentor-activity"]')].every(
			(element) => element.scrollWidth <= element.clientWidth + 1,
		),
	);
	expect(activityFits).toBe(true);
});
