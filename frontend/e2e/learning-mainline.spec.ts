import fs from 'node:fs';
import path from 'node:path';

import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

/**
 * 学习主线：导入资料 → 继续阅读 → 选段提问 → 引用回跳 → 练两题 →
 * 错题加入复习 → 从今天找回并复练。桌面与手机各一条。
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

async function createSession(page: Page, projectId: string, resourceId: string): Promise<string> {
	const credential = await page.request.post('/api/mentor/credentials', {
		data: {
			credential: { type: 'fake_credential', api_key: 'e2e-secret' },
			model: 'fake-model',
		},
	});
	expect(credential.status()).toBe(201);
	createdCredentials.push(((await credential.json()) as { id: string }).id);

	const session = await page.request.post('/api/mentor/sessions', { data: { projectId } });
	expect(session.status()).toBe(201);
	const sessionId = ((await session.json()) as { id: string }).id;
	createdSessions.push(sessionId);
	const selected = await page.request.put(`/api/mentor/sessions/${sessionId}/resources`, {
		data: { resourceIds: [resourceId] },
	});
	expect(selected.status()).toBe(200);
	return sessionId;
}

function readingUrl(resourceId: string, projectId: string, sessionId: string): string {
	return `/read/${resourceId}?projectId=${projectId}&session=${sessionId}`;
}

async function askAbout(page: Page, paragraphId: string): Promise<void> {
	await page.locator(`[data-paragraph-id="${paragraphId}"]`).focus();
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('reading-focus-context')).toBeVisible();
	await expect(page.getByTestId('reading-composer')).toBeFocused();
	await page.getByTestId('reading-composer').fill('这一段讲了什么？只依据所选段落回答。');
	await page.getByTestId('reading-send').click();
	await page.getByTestId('mentor-activity-toggle').last().click();
	await expect(page.getByTestId('mentor-citation')).toHaveCount(1);
}

async function answerOneWrong(page: Page): Promise<void> {
	await expect(page.getByTestId('assessment-answering')).toBeVisible();
	const questions = page.getByTestId('assessment-answer-question');
	await expect(questions).toHaveCount(2);
	await questions.nth(0).getByRole('radio').nth(1).check();
	await questions.nth(1).getByRole('radio').nth(1).check();
	await page.getByTestId('assessment-submit').click();
	await expect(page.getByTestId('assessment-result')).toBeVisible();
}

test('桌面主线：阅读 → 提问 → 引用 → 练两题 → 加入复习 → 今天复练', async ({ page }) => {
	await login(page);
	const projectId = await createProject(page, `E2E 主线 ${Date.now()}`);
	const resource = await uploadNote(page, projectId);
	const sessionId = await createSession(page, projectId, resource.id);

	await page.goto(readingUrl(resource.id, projectId, sessionId));
	await expect(page.getByTestId('reading-pane')).toBeVisible();
	await askAbout(page, 'p2');
	const citation = page.getByTestId('mentor-citation').first();
	await citation.getByRole('button', { name: '展开' }).click();
	const jump = citation.getByTestId('citation-jump');
	await jump.focus();
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('reading-highlight')).toHaveAttribute(
		'data-paragraph-id',
		'p2',
	);

	// 首页能继续阅读同一份资料。
	await page.goto('/');
	await expect(page.getByTestId('continue-reading')).toContainText(resource.title);
	await page.getByRole('link', { name: /继续阅读/ }).click();
	await expect(page.getByTestId('reading-pane')).toBeVisible();

	// 练两题 → 一错一对 → 结果页加入复习（按钮均可键盘触发）。
	await page.getByTestId('reading-practice').focus();
	await page.keyboard.press('Enter');
	await answerOneWrong(page);
	await page.getByTestId('add-review-question-1').focus();
	await page.keyboard.press('Enter');
	const scheduled = page.getByRole('link', { name: /已加入复习/ });
	await expect(scheduled).toBeVisible();

	// 从今天找回并再次进入复练。
	await page.goto('/');
	const due = page.getByTestId('home-review-item').first();
	await expect(due).toBeVisible();
	await due.getByRole('link', { name: '开始复练' }).click();
	await expect(page).toHaveURL(/\/question-bank\//);

	// 实际提交复练：结果落库，刷新后仍保留；今天的复习条目完成。
	await page.getByRole('radio').first().check();
	await page.getByTestId('practice-submit').click();
	await expect(page.getByTestId('practice-attempt')).toHaveCount(1);
	const attemptText = await page.getByTestId('practice-attempt').first().textContent();
	await page.reload();
	await expect(page.getByTestId('practice-attempt')).toHaveCount(1);
	expect(await page.getByTestId('practice-attempt').first().textContent()).toBe(attemptText);
	await page.goto('/');
	await expect(page.getByTestId('home-review-item')).toHaveCount(0);
	await page.reload();
	await expect(page.getByTestId('home-review-item')).toHaveCount(0);
});

test('手机主线：菜单 → 阅读 → 提问 → 引用 → 练两题', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 800 });
	await login(page);
	const projectId = await createProject(page, `E2E 手机主线 ${Date.now()}`);
	const resource = await uploadNote(page, projectId);
	const sessionId = await createSession(page, projectId, resource.id);

	await page.goto(readingUrl(resource.id, projectId, sessionId));
	await expect(page.getByTestId('reading-pane')).toBeVisible();

	// 全局菜单可打开、可关闭。
	await page.getByTestId('mobile-nav-trigger').focus();
	await page.keyboard.press('Enter');
	const sheet = page.getByRole('dialog');
	await expect(sheet).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(sheet).toHaveCount(0);

	await page.locator('[data-paragraph-id="p2"]').focus();
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('reading-focus-context')).toBeVisible();
	await expect(page.getByTestId('reading-composer')).toBeFocused();
	await page.getByTestId('reading-composer').fill('这一段讲了什么？只依据所选段落回答。');
	await page.getByTestId('reading-send').click();
	await page.getByTestId('mentor-activity-toggle').last().click();
	await expect(page.getByTestId('mentor-citation')).toHaveCount(1);
	const citation = page.getByTestId('mentor-citation').first();
	await citation.getByRole('button', { name: '展开' }).click();
	await citation.getByTestId('citation-jump').focus();
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('reading-pane')).toBeVisible();
	await expect(page.getByTestId('reading-highlight')).toBeInViewport();

	await page.getByTestId('reading-practice').focus();
	await page.keyboard.press('Enter');
	await expect(page.getByTestId('assessment-answering')).toBeVisible();
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
		),
	).toBe(true);
});
