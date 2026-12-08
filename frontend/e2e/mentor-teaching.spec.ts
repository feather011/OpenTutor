import fs from 'node:fs';
import path from 'node:path';

import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

/**
 * Per-turn teaching approach: both composers send the captured value, history
 * labels the user request, retry reuses the recorded value, and the exercise
 * entry explains missing materials.
 */

const DEMO = { username: 'demo', password: 'dev-password' } as const;
const NOTE = path.resolve('e2e/fixtures/reading-long.md');
const createdProjects: string[] = [];
const createdResources: string[] = [];
const createdSessions: string[] = [];
const createdCredentials: string[] = [];

test.afterEach(async () => {
	await cleanupTestData(DEMO, {
		projectIds: createdProjects.splice(0),
		resourceIds: createdResources.splice(0),
		mentorSessionIds: createdSessions.splice(0),
		mentorCredentialIds: createdCredentials.splice(0),
	});
});

async function login(page: Page): Promise<void> {
	await page.goto('/login');
	await page.locator('#username').fill(DEMO.username);
	await page.locator('#password').fill(DEMO.password);
	await page.getByRole('button', { name: '登录' }).click();
	await expect(page).toHaveURL(/\/$/);
}

async function createProject(page: Page, name: string): Promise<string> {
	const response = await page.request.post('/api/projects', { data: { name } });
	expect(response.status()).toBe(201);
	const id = ((await response.json()) as { id: string }).id;
	createdProjects.push(id);
	return id;
}

async function uploadNote(page: Page, projectId: string): Promise<{ id: string; title: string }> {
	const response = await page.request.post(
		`/api/resources/import?filename=reading-long.md&projectId=${projectId}`,
		{
			headers: { 'content-type': 'application/octet-stream' },
			data: fs.readFileSync(NOTE),
		},
	);
	expect(response.status()).toBe(201);
	const resource = (await response.json()) as { id: string; title: string };
	createdResources.push(resource.id);
	return resource;
}

async function saveCredential(page: Page): Promise<void> {
	const response = await page.request.post('/api/mentor/credentials', {
		data: {
			credential: { type: 'fake_credential', api_key: 'e2e-secret' },
			model: 'fake-model',
		},
	});
	expect(response.status()).toBe(201);
	createdCredentials.push(((await response.json()) as { id: string }).id);
}

async function createSession(page: Page, projectId: string): Promise<string> {
	const session = await page.request.post('/api/mentor/sessions', { data: { projectId } });
	expect(session.status()).toBe(201);
	const sessionId = ((await session.json()) as { id: string }).id;
	createdSessions.push(sessionId);
	return sessionId;
}

function readingUrl(resourceId: string, projectId: string, sessionId: string): string {
	return `/read/${resourceId}?projectId=${projectId}&session=${sessionId}`;
}

test('导师工作区：请求标签、刷新、重试沿用原方式与练习入口说明', async ({ page }) => {
	await login(page);
	const projectId = await createProject(page, `E2E 教学方式 ${Date.now()}`);
	await saveCredential(page);
	const sessionId = await createSession(page, projectId);

	await page.goto(`/mentor?session=${sessionId}&project=${projectId}`);
	await expect(page.getByTestId('exercise-unavailable-hint')).toContainText('选择至少一份资料');

	await page.getByLabel('回答方式').selectOption('general');
	await page.getByLabel('教学方式').selectOption('hint');
	await page.getByLabel('导师消息').fill('你好');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.getByTestId('mentor-teaching-request').last()).toContainText(
		'请求：先给提示',
	);

	await page.reload();
	await expect(page.getByTestId('mentor-teaching-request').last()).toContainText(
		'请求：先给提示',
	);
	await expect(page.getByTestId('mentor-teaching-notice')).toHaveCount(0);

	// 失败后改控件，再重试：仍使用该轮记录的引导思考。
	await page.getByLabel('回答方式').selectOption('general');
	await page.getByLabel('教学方式').selectOption('guided');
	await page.getByLabel('导师消息').fill('触发失败');
	await page.getByRole('button', { name: '发送' }).click();
	await expect(page.getByTestId('mentor-retry-message')).toBeVisible();
	await page.getByLabel('教学方式').selectOption('auto');
	await page.getByTestId('mentor-retry-message').click();
	await expect(page.getByTestId('mentor-retry-message')).toHaveCount(0);

	const guidedTurns = page.getByTestId('mentor-teaching-request').filter({ hasText: '引导思考' });
	await expect(guidedTurns).toHaveCount(1);
	await expect(page.getByText('触发失败')).toHaveCount(1);
});

test('阅读面板：选段提问携带点击瞬间的教学方式并刷新保留', async ({ page }) => {
	await login(page);
	const projectId = await createProject(page, `E2E 阅读教学 ${Date.now()}`);
	await saveCredential(page);
	const resource = await uploadNote(page, projectId);
	const sessionId = await createSession(page, projectId);
	await page.request.put(`/api/mentor/sessions/${sessionId}/resources`, {
		data: { resourceIds: [resource.id] },
	});

	await page.goto(readingUrl(resource.id, projectId, sessionId));
	await expect(page.getByTestId('reading-pane')).toBeVisible();
	await page.locator('[data-paragraph-id="p2"]').focus();
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('reading-focus-context')).toBeVisible();

	await page.getByLabel('教学方式').selectOption('hint');
	await page.getByTestId('reading-composer').fill('这一段讲了什么？只依据所选段落回答。');
	await page.getByTestId('reading-send').click();
	await expect(page.getByTestId('mentor-teaching-request').last()).toContainText(
		'请求：先给提示',
	);
	await expect(page.getByTestId('reading-teaching-notice')).toHaveCount(0);

	await page.reload();
	await expect(page.getByTestId('mentor-teaching-request').last()).toContainText(
		'请求：先给提示',
	);
});
