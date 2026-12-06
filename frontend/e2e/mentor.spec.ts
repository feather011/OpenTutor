import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

const BOB = { username: 'bob', password: 'bob-password' } as const;
const DEMO = { username: 'demo', password: 'dev-password' } as const;

const createdProjects: string[] = [];
const createdTasks: string[] = [];
const createdSessions: string[] = [];
const createdCredentials: string[] = [];

test.afterEach(async () => {
	await cleanupTestData(BOB, {
		projectIds: createdProjects.splice(0),
		taskIds: createdTasks.splice(0),
		mentorSessionIds: createdSessions.splice(0),
		mentorCredentialIds: createdCredentials.splice(0),
	});
});

async function login(page: Page, account: { username: string; password: string }): Promise<void> {
	await page.goto('/login');
	await page.locator('#username').fill(account.username);
	await page.locator('#password').fill(account.password);
	await page.getByRole('button', { name: '登录' }).click();
	await expect(page).toHaveURL(/\/$/);
}

async function logout(page: Page): Promise<void> {
	await page.getByRole('button', { name: '退出' }).click();
	await expect(page.getByRole('link', { name: '登录' })).toBeVisible();
}

async function createProject(page: Page, name: string): Promise<string> {
	const response = await page.request.post('/api/projects', { data: { name } });
	expect(response.status()).toBe(201);
	const project = (await response.json()) as { id: string };
	createdProjects.push(project.id);
	return project.id;
}

async function createTask(page: Page, projectId: string, title: string): Promise<void> {
	const response = await page.request.post('/api/tasks', {
		data: { projectId, title, estimatedMinutes: 30 },
	});
	expect(response.status()).toBe(201);
	const task = (await response.json()) as { id: string };
	createdTasks.push(task.id);
}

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

async function credentialIds(page: Page): Promise<Set<string>> {
	const body = await credentialsOf(page);
	return new Set(body.items.map((item) => item.id));
}

/** 只登记本次测试新增的凭据，绝不动账号里原本存在的行。 */
async function trackNewCredentials(page: Page, before: ReadonlySet<string>): Promise<void> {
	const after = await credentialIds(page);
	for (const id of after) {
		if (!before.has(id) && !createdCredentials.includes(id)) createdCredentials.push(id);
	}
}

async function createSession(
	page: Page,
	projectId: string,
	title = 'E2E 导师会话',
): Promise<string> {
	const response = await page.request.post('/api/mentor/sessions', {
		data: { projectId, title },
	});
	expect(response.status()).toBe(201);
	const session = (await response.json()) as { id: string };
	createdSessions.push(session.id);
	return session.id;
}

function messageTextarea(page: Page) {
	return page.getByLabel('导师消息');
}

async function chooseGeneralScope(page: Page): Promise<void> {
	await page.getByLabel('回答方式').selectOption('general');
}

async function chooseModel(page: Page, name: string): Promise<void> {
	await page.getByTestId('mentor-model-trigger').click();
	await page.getByRole('button', { name: new RegExp(name) }).click();
	await page.keyboard.press('Escape');
}

async function sendViaApi(page: Page, sessionId: string, content: string): Promise<void> {
	const response = await page.request.post(`/api/mentor/sessions/${sessionId}/messages`, {
		data: { content },
	});
	expect(response.ok()).toBeTruthy();
	await response.text();
}

async function credentialsOf(page: Page) {
	const response = await page.request.get('/api/mentor/credentials');
	expect(response.ok()).toBeTruthy();
	return (await response.json()) as {
		items: Array<{ id: string; name: string; isActive: boolean }>;
		activeId?: string;
	};
}

async function createCredential(
	page: Page,
	name: string,
	type: string,
	model: string,
): Promise<string> {
	const response = await page.request.post('/api/mentor/credentials', {
		data: {
			credential: { type, api_key: 'e2e-secret' },
			model,
			name,
		},
	});
	expect(response.status()).toBe(201);
	const credential = (await response.json()) as { id: string };
	createdCredentials.push(credential.id);
	return credential.id;
}

/** 聊天容器已经停在底部（允许少量像素误差）。 */
async function expectAtBottom(page: Page): Promise<void> {
	await expect
		.poll(async () =>
			page
				.getByTestId('mentor-messages')
				.evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight),
		)
		.toBeLessThan(8);
}

async function messages(page: Page, sessionId: string) {
	const response = await page.request.get(`/api/mentor/sessions/${sessionId}/messages`);
	expect(response.ok()).toBeTruthy();
	return (await response.json()) as {
		items: Array<{ role: string; content: string; status: string; toolCalls: unknown[] }>;
	};
}

/**
 * Fake Runtime 现在分段输出，UI 会先显示文字、终态稍后才落库。
 * 断言持久化结果前必须等最后一轮离开 `streaming`，否则读到的是中间态。
 */
async function waitForSettled(page: Page, sessionId: string) {
	await expect
		.poll(
			async () => {
				const last = (await messages(page, sessionId)).items.at(-1);
				return last ? `${last.role}:${last.status}` : 'empty';
			},
			{ timeout: 15_000 },
		)
		.toMatch(/^assistant:(complete|interrupted|failed)$/);
}

test('导师完整工作流：凭据 → 会话 → 流式工具回复 → 刷新 → 历史 → 删除项目', async ({ page }) => {
	const stamp = Date.now();
	await login(page, BOB);
	const projectId = await createProject(page, `E2E 导师项目 ${stamp}`);
	await createTask(page, projectId, `E2E 导师任务 ${stamp}`);

	// 凭据配置入口真实可用。
	const credentialsBefore = await credentialIds(page);
	await page.goto('/settings/mentor');
	await expect(page.getByLabel('模型名称')).toHaveRole('combobox');
	await page.getByLabel('模型名称').selectOption('fake-model');
	await page.getByLabel('API Key').fill('e2e-secret');
	await page.getByRole('button', { name: '添加凭据' }).click();
	await expect(page.getByTestId('mentor-credential-row').first()).toBeVisible();
	await expect(page.getByText('e2e-secret')).toHaveCount(0);
	await trackNewCredentials(page, credentialsBefore);

	// 项目页进入导师：先看到预新建页面，不产生空会话。
	await page.goto(`/mentor?project=${projectId}`);
	await expect(page.getByTestId('mentor-new-session')).toBeVisible();
	const sessionsBefore = await page.request.get(
		`/api/mentor/sessions?projectId=${projectId}`,
	);
	expect(((await sessionsBefore.json()) as { items: unknown[] }).items).toHaveLength(0);

	const question = `E2E 问题 ${stamp}`;
	await expect(page.getByLabel('回答方式')).toHaveValue('project');
	await chooseGeneralScope(page);
	await messageTextarea(page).fill(question);
	await page.getByRole('button', { name: '发送' }).click();
	// 只有发送第一条消息后才创建会话。
	await expect(page).toHaveURL(/session=/);
	const sessionId = new URL(page.url()).searchParams.get('session');
	expect(sessionId).toBeTruthy();
	createdSessions.push(sessionId as string);
	const sessionsAfter = await page.request.get(
		`/api/mentor/sessions?projectId=${projectId}`,
	);
	expect(((await sessionsAfter.json()) as { items: unknown[] }).items).toHaveLength(1);
	await expect(page.getByText('E2E 导师任务').first()).toBeVisible({ timeout: 15_000 });
	const activity = page.getByTestId('mentor-activity-toggle').first();
	await expect(activity).toContainText('工具 1 次');
	await activity.click();
	await expect(page.getByTestId('mentor-activity-details').first()).toContainText('查看任务');
	await waitForSettled(page, sessionId as string);

	const persisted = await messages(page, sessionId as string);
	expect(persisted.items.map((item) => item.role)).toEqual(['user', 'assistant']);
	expect(persisted.items[1]?.status).toBe('complete');
	expect(persisted.items[1]?.toolCalls.length).toBeGreaterThan(0);

	// 刷新后恢复。
	await page.reload();
	await expect(page.getByText('E2E 导师任务').first()).toBeVisible();

	// 历史会话可见并打开。
	await page.goto('/mentor/history');
	await expect(page.getByText(question).first()).toBeVisible();
	await page
		.getByRole('link', { name: new RegExp(question) })
		.first()
		.click();
	await expect(page).toHaveURL(new RegExp(`session=${sessionId}`));

	// 项目删除后历史仍在，生成被拒绝。
	expect((await page.request.delete(`/api/projects/${projectId}`)).status()).toBe(204);
	await page.reload();
	await expect(page.getByText('项目已删除', { exact: true })).toBeVisible();
	await expect(messageTextarea(page)).toBeDisabled();
	const blocked = await page.request.post(`/api/mentor/sessions/${sessionId}/messages`, {
		data: { content: '继续' },
	});
	expect(blocked.status()).toBe(409);
	expect(((await blocked.json()) as { code: string }).code).toBe('project_unavailable');
	await page.goto('/mentor/history');
	await expect(page.getByText(question).first()).toBeVisible();

	// 跨账号不可见。
	await page.goto('/');
	await logout(page);
	await login(page, DEMO);
	const other = await page.request.get(`/api/mentor/sessions/${sessionId}`);
	expect(other.status()).toBe(404);
	const otherMessages = await page.request.get(`/api/mentor/sessions/${sessionId}/messages`);
	expect(otherMessages.status()).toBe(404);
});

test('停止生成保留部分内容，失败消息可以重试且不重复用户消息', async ({ page }) => {
	const stamp = Date.now();
	await login(page, BOB);
	const projectId = await createProject(page, `E2E 导师停止项目 ${stamp}`);
	await saveCredential(page);
	const sessionId = await createSession(page, projectId);

	await page.goto(`/mentor?session=${sessionId}`);
	await chooseGeneralScope(page);
	await messageTextarea(page).fill('慢速回答一下');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.getByText('正在慢慢思考…')).toBeVisible();
	const conflict = await page.request.post(`/api/mentor/sessions/${sessionId}/messages`, {
		data: { content: '并发消息' },
	});
	expect(conflict.status()).toBe(409);
	expect(((await conflict.json()) as { code: string }).code).toBe('mentor_run_conflict');
	await page.getByRole('button', { name: '停止', exact: true }).click();
	await expect(page.getByText('已中断')).toBeVisible({ timeout: 15_000 });
	await page.reload();
	await expect(page.getByText('正在慢慢思考…')).toBeVisible();
	const interrupted = await messages(page, sessionId);
	expect(interrupted.items.at(-1)?.status).toBe('interrupted');
	expect(interrupted.items.at(-1)?.content).toContain('正在慢慢思考…');

	await chooseGeneralScope(page);
	await messageTextarea(page).fill('触发失败');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.getByText('导师暂时无法回答，请稍后重试。')).toBeVisible({
		timeout: 15_000,
	});
	await expect(page.getByTestId('mentor-retry-message')).toHaveCount(1);
	await page.getByTestId('mentor-retry-message').click();
	await expect(page.getByText(/当前项目没有可读取的开放任务|根据当前项目的数据/)).toBeVisible({
		timeout: 15_000,
	});
	await waitForSettled(page, sessionId);
	await expect(page.getByTestId('mentor-retry-message')).toHaveCount(0);

	const afterRetry = await messages(page, sessionId);
	const userMessages = afterRetry.items.filter((item) => item.role === 'user');
	expect(userMessages.filter((item) => item.content === '触发失败')).toHaveLength(1);
	expect(afterRetry.items.at(-1)?.status).toBe('complete');
});

test('进入长会话定位最新消息，切换会话重新定位', async ({ page }) => {
	const stamp = Date.now();
	await page.setViewportSize({ width: 1280, height: 360 });
	await login(page, BOB);
	const projectId = await createProject(page, `E2E 滚动项目 ${stamp}`);
	await createCredential(page, `滚动凭据 ${stamp}`, 'fake_credential', 'fake-model');
	const first = await createSession(page, projectId, `滚动会话一 ${stamp}`);
	for (const question of [
		'滚动问题一',
		'滚动问题二',
		'滚动问题三',
		'滚动问题四',
		'滚动问题五',
		'滚动问题六',
		'滚动问题七',
		'滚动问题八',
	]) {
		await sendViaApi(page, first, `${question} ${stamp}`);
	}
	const second = await createSession(page, projectId, `滚动会话二 ${stamp}`);
	await sendViaApi(page, second, `第二个会话的问题 ${stamp}`);

	await page.goto(`/mentor?session=${first}`);
	await expect(page.getByText(`滚动问题八 ${stamp}`)).toBeVisible();
	// 内容确实溢出容器，否则"定位到底部"会是一个空断言。
	expect(
		await page
			.getByTestId('mentor-messages')
			.evaluate((element) => element.scrollHeight > element.clientHeight),
	).toBe(true);
	await expectAtBottom(page);

	// 回到底部后发送新消息：发送后应继续停在最新内容。
	await page.getByTestId('mentor-messages').evaluate((element) => {
		element.scrollTop = element.scrollHeight;
		element.dispatchEvent(new Event('scroll'));
	});
	await messageTextarea(page).fill(`滚动发送 ${stamp}`);
	await page.getByRole('button', { name: '发送' }).click();
	await waitForSettled(page, first);
	await expectAtBottom(page);

	await page.goto(`/mentor?session=${second}`);
	await expect(page.getByText(`第二个会话的问题 ${stamp}`)).toBeVisible();
	await expectAtBottom(page);

	// 返回原会话：历史仍在，并重新定位到最新消息。
	await page.goto(`/mentor?session=${first}`);
	await expect(page.getByText(`滚动问题八 ${stamp}`)).toBeVisible();
	await expectAtBottom(page);
});

test('对话界面切换账号级模型，删除 active 后回退', async ({ page }) => {
	const stamp = Date.now();
	await login(page, BOB);
	const projectId = await createProject(page, `E2E 模型切换项目 ${stamp}`);
	const sessionId = await createSession(page, projectId, `模型切换会话 ${stamp}`);
	const primary = await createCredential(page, `主凭据 ${stamp}`, 'fake_credential', 'fake-model');
	const backup = await createCredential(
		page,
		`备用 DashScope ${stamp}`,
		'dashscope_credential',
		'qwen-plus',
	);

	await page.request.post(`/api/mentor/credentials/${primary}/activate`);
	await page.goto(`/mentor?session=${sessionId}`);
	await chooseGeneralScope(page);
	const switcher = page.getByTestId('mentor-model-trigger');
	await expect(switcher).toBeVisible();
	await expect(switcher).toContainText('fake-model');

	// 切换前的一轮使用主凭据模型。
	await messageTextarea(page).fill(`主模型问题 ${stamp}`);
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.getByText('（模型：fake-model）').first()).toBeVisible({ timeout: 15_000 });
	await waitForSettled(page, sessionId);

	await chooseModel(page, `备用 DashScope ${stamp}`);
	await expect
		.poll(async () => (await credentialsOf(page)).activeId, { timeout: 10_000 })
		.toBe(backup);
	await expect(switcher).toContainText('qwen-plus');

	await messageTextarea(page).fill(`切换后的问题 ${stamp}`);
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.getByText('（模型：qwen-plus）').first()).toBeVisible({ timeout: 15_000 });
	await waitForSettled(page, sessionId);
	expect((await credentialsOf(page)).activeId).toBe(backup);

	// active 是账号级的：另一个会话打开时也显示新模型。
	const otherSession = await createSession(page, projectId, `另一会话 ${stamp}`);
	await page.goto(`/mentor?session=${otherSession}`);
	await expect(page.getByTestId('mentor-model-trigger')).toContainText('qwen-plus');

	// 删除当前 active 凭据：账号回退到另一条，界面同步。
	await page.goto('/settings/mentor');
	const backupRow = page.getByTestId('mentor-credential-row').filter({
		hasText: `备用 DashScope ${stamp}`,
	});
	await backupRow.getByRole('button', { name: '删除' }).click();
	await expect(backupRow).toHaveCount(0);
	await expect
		.poll(async () => (await credentialsOf(page)).activeId, { timeout: 10_000 })
		.toBeTruthy();
	expect((await credentialsOf(page)).activeId).not.toBe(backup);

	await page.goto(`/mentor?session=${sessionId}`);
	const afterDelete = await credentialsOf(page);
	if (afterDelete.items.length === 0) {
		await expect(page.getByRole('link', { name: '去设置添加凭据' })).toBeVisible();
	} else {
		await expect(page.getByTestId('mentor-model-trigger')).toBeVisible();
	}

	// 删除全部凭据：显示去设置页添加的入口。
	await page.goto('/settings/mentor');
	const primaryRow = page.getByTestId('mentor-credential-row').filter({
		hasText: `主凭据 ${stamp}`,
	});
	await primaryRow.getByRole('button', { name: '删除' }).click();
	await expect(primaryRow).toHaveCount(0);

	await page.goto(`/mentor?session=${sessionId}`);
	const remaining = await credentialsOf(page);
	if (remaining.items.length === 0) {
		await page.getByTestId('mentor-model-trigger').click();
		await expect(page.getByRole('link', { name: '去添加模型凭据' })).toBeVisible();
	} else {
		await expect(page.getByTestId('mentor-model-trigger')).toBeVisible();
	}
});

test('运行中切换账号级模型不中断当前回答，下一轮使用新模型', async ({ page }) => {
	const stamp = Date.now();
	await login(page, BOB);
	const projectId = await createProject(page, `E2E 运行中切换 ${stamp}`);
	const sessionId = await createSession(page, projectId, `运行中切换会话 ${stamp}`);
	const primary = await createCredential(
		page,
		`运行主凭据 ${stamp}`,
		'fake_credential',
		'fake-model',
	);
	const backup = await createCredential(
		page,
		`运行备用 ${stamp}`,
		'dashscope_credential',
		'qwen-plus',
	);
	await page.request.post(`/api/mentor/credentials/${primary}/activate`);

	await page.goto(`/mentor?session=${sessionId}`);
	await chooseGeneralScope(page);
	await messageTextarea(page).fill('慢速回答一下');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.getByText('正在慢慢思考…')).toBeVisible({ timeout: 10_000 });

	// 向上阅读：后续流式内容不得把视图拉回底部。
	const container = page.getByTestId('mentor-messages');
	await container.evaluate((element) => {
		element.scrollTop = 0;
		element.dispatchEvent(new Event('scroll'));
	});

	await chooseModel(page, `运行备用 ${stamp}`);
	await expect
		.poll(async () => (await credentialsOf(page)).activeId, { timeout: 10_000 })
		.toBe(backup);

	// 当前运行继续使用启动时的模型，且没有被中断。
	await expect(page.getByText('（模型：fake-model）')).toBeVisible({ timeout: 15_000 });
	await expect(page.getByRole('button', { name: '停止', exact: true })).toBeVisible();
	expect(await container.evaluate((element) => element.scrollTop)).toBeLessThan(50);

	await page.getByRole('button', { name: '停止', exact: true }).click();
	await expect(page.getByText('已中断')).toBeVisible({ timeout: 15_000 });

	// 下一轮使用新的 active 模型。
	await messageTextarea(page).fill('下一轮用什么模型？');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.getByText('（模型：qwen-plus）').first()).toBeVisible({ timeout: 15_000 });
	await waitForSettled(page, sessionId);
	expect((await credentialsOf(page)).activeId).toBe(backup);
});

test('手机宽度下导师工作区不横向溢出，活动与输入区可用', async ({ page }) => {
	const stamp = Date.now();
	await page.setViewportSize({ width: 390, height: 844 });
	await login(page, BOB);
	const projectId = await createProject(page, `E2E 手机导师 ${stamp}`);
	await saveCredential(page);
	const sessionId = await createSession(page, projectId, `手机导师会话 ${stamp}`);
	await sendViaApi(page, sessionId, `手机问题 ${stamp}`);

	await page.goto(`/mentor?session=${sessionId}`);
	await expect(page.getByTestId('mentor-current-project')).toContainText(`E2E 手机导师 ${stamp}`);
	await expect(page.getByLabel('回答方式')).toBeVisible();
	await expect(page.getByTestId('mentor-model-trigger')).toBeVisible();
	await expect(messageTextarea(page)).toBeVisible();

	const activity = page.getByTestId('mentor-activity-toggle').last();
	await expect(activity).toContainText('工具 1 次');
	await activity.click();
	await expect(page.getByTestId('mentor-activity-details')).toBeVisible();
	await expect(page.getByTestId('mentor-activity-details')).toContainText('查看任务');

	const overflow = await page.evaluate(() => {
		const doc = document.documentElement;
		const activities = [...document.querySelectorAll('[data-testid="mentor-activity"]')];
		return {
			documentClientWidth: doc.clientWidth,
			documentScrollWidth: doc.scrollWidth,
			activityOverflow: activities.some(
				(element) => element.scrollWidth > element.clientWidth + 1,
			),
		};
	});
	expect(overflow.documentScrollWidth).toBeLessThanOrEqual(overflow.documentClientWidth + 1);
	expect(overflow.activityOverflow).toBe(false);
});

test('历史会话页可以删除会话，删除后接口也不再可见', async ({ page }) => {
	const stamp = Date.now();
	const title = `待删除会话 ${stamp}`;
	await login(page, BOB);
	const projectId = await createProject(page, `E2E 删除会话 ${stamp}`);
	const sessionId = await createSession(page, projectId, title);

	await page.goto('/mentor/history');
	const sessionLink = page.getByRole('link', { name: new RegExp(title) });
	await expect(sessionLink).toBeVisible();
	await page.getByRole('button', { name: `永久删除会话 ${title}` }).click();
	await page.getByRole('button', { name: '永久删除' }).click();

	await expect(page.getByRole('link', { name: new RegExp(title) })).toHaveCount(0);
	const gone = await page.request.get(`/api/mentor/sessions/${sessionId}`);
	expect(gone.status()).toBe(404);
});

test('删除项目后历史会话仍可查看并显式删除', async ({ page }) => {
	const stamp = Date.now();
	const title = `待删项目会话 ${stamp}`;
	await login(page, BOB);
	const projectId = await createProject(page, `E2E 删项目会话 ${stamp}`);
	const sessionId = await createSession(page, projectId, title);

	expect((await page.request.delete(`/api/projects/${projectId}`)).status()).toBe(204);
	await page.goto('/mentor/history');
	const sessionLink = page.getByRole('link', { name: new RegExp(title) });
	await expect(sessionLink).toBeVisible();
	await expect(page.getByText('项目已删除').first()).toBeVisible();

	await page.getByRole('button', { name: `永久删除会话 ${title}` }).click();
	await page.getByRole('button', { name: '永久删除' }).click();
	await expect(sessionLink).toHaveCount(0);
	expect((await page.request.get(`/api/mentor/sessions/${sessionId}`)).status()).toBe(404);
});

test('侧栏最近会话下拉可直接打开已有会话', async ({ page }) => {
	const stamp = Date.now();
	const title = `最近会话 ${stamp}`;
	await login(page, BOB);
	const projectId = await createProject(page, `E2E 最近会话 ${stamp}`);
	const sessionId = await createSession(page, projectId, title);

	await page.goto('/mentor');
	await page.getByRole('button', { name: '最近会话' }).click();
	await page.getByRole('link', { name: new RegExp(title) }).click();
	await expect(page).toHaveURL(new RegExp(`session=${sessionId}`));
});


test('已有会话发送在保存前失败时保留草稿', async ({ page }) => {
	const stamp = Date.now();
	await login(page, BOB);
	const projectId = await createProject(page, `E2E 草稿 ${stamp}`);
	const sessionId = await createSession(page, projectId, `草稿会话 ${stamp}`);

	await page.route('**/api/mentor/sessions/*/messages', async (route) => {
		if (route.request().method() === 'POST') {
			await route.fulfill({
				status: 503,
				contentType: 'application/json',
				body: JSON.stringify({ code: 'unavailable', message: '服务暂时不可用' }),
			});
			return;
		}
		await route.continue();
	});

	await page.goto(`/mentor?session=${sessionId}`);
	const draft = `未发送的问题 ${stamp}`;
	await messageTextarea(page).fill(draft);
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.getByRole('alert')).toBeVisible();
	await expect(messageTextarea(page)).toHaveValue(draft);
});


test('归档会话在设置中查看、只读打开并恢复', async ({ page }) => {
	const stamp = Date.now();
	const title = `归档会话 ${stamp}`;
	await login(page, BOB);
	const projectId = await createProject(page, `E2E 归档 ${stamp}`);
	const sessionId = await createSession(page, projectId, title);

	await page.goto('/mentor/history');
	await page.getByRole('button', { name: `归档会话 ${title}` }).click();
	await expect(page.getByRole('link', { name: new RegExp(title) })).toHaveCount(0);

	await page.goto('/settings');
	await page.getByRole('link', { name: '已归档会话' }).click();
	await expect(page.getByRole('link', { name: new RegExp(title) })).toBeVisible();
	await page.getByRole('link', { name: new RegExp(title) }).click();
	await expect(page.getByTestId('mentor-session-archived')).toBeVisible();
	await expect(messageTextarea(page)).toBeDisabled();

	await page.getByRole('button', { name: '恢复会话' }).click();
	await expect(page.getByTestId('mentor-session-archived')).toHaveCount(0);
	await expect(messageTextarea(page)).toBeEnabled();

	await page.goto('/mentor/history');
	await expect(page.getByRole('link', { name: new RegExp(title) })).toBeVisible();
	expect((await page.request.get(`/api/mentor/sessions/${sessionId}`)).status()).toBe(200);
});

test('永久删除会话清理导师草稿但保留已确认评估', async ({ page }) => {
	const stamp = Date.now();
	const title = `删除评估会话 ${stamp}`;
	await login(page, BOB);
	const projectId = await createProject(page, `E2E 删评估 ${stamp}`);
	const sessionId = await createSession(page, projectId, title);
	await saveCredential(page);

	const imported = await page.request.post(
		`/api/resources/import?filename=note-${stamp}.md&projectId=${projectId}`,
		{
			headers: { 'content-type': 'application/octet-stream' },
			data: '光合作用把光能转化为化学能。\n\n叶绿体是光合作用的主要场所。\n\n光反应产生 ATP 和 NADPH。',
		},
	);
	expect(imported.status()).toBe(201);
	const resourceId = ((await imported.json()) as { id: string }).id;
	await page.request.put(`/api/mentor/sessions/${sessionId}/resources`, {
		data: { resourceIds: [resourceId] },
	});
	const draft = await page.request.post(
		`/api/mentor/sessions/${sessionId}/exercise-drafts`,
	);
	expect(draft.status()).toBe(201);
	const draftId = ((await draft.json()) as { id: string }).id;
	const confirmed = await page.request.post(
		`/api/mentor/exercise-drafts/${draftId}/confirm`,
	);
	expect(confirmed.status()).toBe(200);
	const assessmentId = ((await confirmed.json()) as { assessmentId: string }).assessmentId;
	expect(assessmentId).toBeTruthy();

	await page.goto('/mentor/history');
	await page.getByRole('button', { name: `永久删除会话 ${title}` }).click();
	await expect(page.getByText(/独立评估、作答与学习证据会保留/)).toBeVisible();
	await page.getByRole('button', { name: '永久删除' }).click();
	await expect(page.getByRole('link', { name: new RegExp(title) })).toHaveCount(0);

	expect((await page.request.get(`/api/mentor/sessions/${sessionId}`)).status()).toBe(404);
	expect((await page.request.get(`/api/mentor/exercise-drafts/${draftId}`)).status()).toBe(404);
	expect((await page.request.get(`/api/assessments/${assessmentId}`)).status()).toBe(200);
});
