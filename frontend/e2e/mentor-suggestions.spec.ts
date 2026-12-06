import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

const BOB = { username: 'bob', password: 'bob-password' } as const;
const createdProjects: string[] = [];
const createdCredentials: string[] = [];
const createdSessions: string[] = [];

test.afterEach(async () => {
	await cleanupTestData(BOB, {
		projectIds: createdProjects.splice(0),
		mentorCredentialIds: createdCredentials.splice(0),
		mentorSessionIds: createdSessions.splice(0),
	});
});

async function login(page: Page): Promise<void> {
	await page.goto('/login');
	await page.locator('#username').fill(BOB.username);
	await page.locator('#password').fill(BOB.password);
	await page.getByRole('button', { name: '登录' }).click();
	await expect(page).toHaveURL(/\/$/);
}

function localDate(): string {
	const now = new Date();
	return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

async function setup(page: Page, stamp: number) {
	const credential = await page.request.post('/api/mentor/credentials', {
		data: {
			credential: { type: 'fake_credential', api_key: 'e2e-secret' },
			model: 'fake-model',
		},
	});
	expect(credential.status()).toBe(201);
	createdCredentials.push((await credential.json()).id);
	const project = await page.request.post('/api/projects', {
		data: { name: `E2E 建议 ${stamp}` },
	});
	expect(project.status()).toBe(201);
	const projectId = (await project.json()).id as string;
	createdProjects.push(projectId);
	const task = await page.request.post('/api/tasks', {
		data: { projectId, title: `今天复习 ${stamp}`, dueDate: localDate() },
	});
	expect(task.status()).toBe(201);
	const session = await page.request.post('/api/mentor/sessions', {
		data: { projectId },
	});
	expect(session.status()).toBe(201);
	const sessionId = (await session.json()).id as string;
	createdSessions.push(sessionId);
	return { projectId, sessionId };
}

test('建议块：无资料项目仍可从任务生成、刷新恢复，并区分普通问题', async ({ page }) => {
	const stamp = Date.now();
	await login(page);
	const { sessionId } = await setup(page, stamp);

	await page.goto(`/mentor?session=${sessionId}`);
	await page.getByLabel('回答方式').selectOption('project');
	await page.getByLabel('导师消息').fill('今天做什么');
	await page.getByRole('button', { name: '发送' }).click();

	const block = page.getByTestId('mentor-suggestions');
	await expect(block).toBeVisible({ timeout: 15_000 });
	await expect(block).toContainText('下一步建议');
	await expect(block).toContainText(`今天复习 ${stamp}`);
	await expect(block).toContainText('今天到期');

	await page.reload();
	await expect(page.getByTestId('mentor-suggestions')).toContainText(`今天复习 ${stamp}`);

	// A second, ordinary question in the same project must not inherit the block.
	await page.getByLabel('回答方式').selectOption('project');
	await page.getByLabel('导师消息').fill('解释特征值');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.getByTestId('mentor-suggestions')).toHaveCount(1);
});

test('建议块：复合问题无资料证据时保留证据不足说明并展示候选', async ({ page }) => {
	const stamp = Date.now();
	await login(page);
	const { sessionId } = await setup(page, stamp);

	await page.goto(`/mentor?session=${sessionId}`);
	await page.getByLabel('回答方式').selectOption('project');
	await page.getByLabel('导师消息').fill('解释特征值，然后告诉我今天做什么');
	await page.getByRole('button', { name: '发送' }).click();

	await expect(page.getByTestId('mentor-suggestions')).toContainText(`今天复习 ${stamp}`);
	await expect(page.getByTestId('mentor-message').last()).toContainText(/资料|没有找到/);
});

test('建议块：空已选资料下纯建议可用', async ({ page }) => {
	const stamp = Date.now();
	await login(page);
	const { sessionId } = await setup(page, stamp);

	await page.goto(`/mentor?session=${sessionId}`);
	await page.getByLabel('回答方式').selectOption('selected');
	await page.getByLabel('导师消息').fill('今天做什么');
	await page.getByRole('button', { name: '发送' }).click();

	await expect(page.getByTestId('mentor-suggestions')).toContainText(`今天复习 ${stamp}`);
});

test('建议块：停止生成后仍保留，刷新不丢失', async ({ page }) => {
	const stamp = Date.now();
	await login(page);
	const { sessionId, projectId } = await setup(page, stamp);
	const imported = await page.request.post(
		`/api/resources/import?filename=suggest-${stamp}.md&projectId=${projectId}`,
		{
			headers: { 'content-type': 'application/octet-stream' },
			data: Buffer.from('特征向量方向不变。\n\n特征值描述缩放比例。'),
		},
	);
	expect(imported.status()).toBe(201);

	await page.goto(`/mentor?session=${sessionId}`);
	await page.getByLabel('回答方式').selectOption('project');
	await page.getByLabel('导师消息').fill('慢速解释特征值，然后告诉我接下来学什么');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.getByTestId('mentor-suggestions')).toContainText(`今天复习 ${stamp}`);
	await page.getByRole('button', { name: '停止', exact: true }).click();
	await expect(page.getByText('已中断')).toBeVisible({ timeout: 15_000 });
	await expect(page.getByTestId('mentor-suggestions')).toContainText(`今天复习 ${stamp}`);

	await page.reload();
	await expect(page.getByTestId('mentor-suggestions')).toContainText(`今天复习 ${stamp}`);
});
