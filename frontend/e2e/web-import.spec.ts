import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

const BOB = { username: 'bob', password: 'bob-password' } as const;
const createdProjects: string[] = [];
const createdResources: string[] = [];
const createdSessions: string[] = [];
const createdCredentials: string[] = [];

test.afterEach(async ({ page }) => {
	const pending = await page.request.get('/api/resources/web/previews');
	if (pending.ok()) {
		const body = (await pending.json()) as { items: Array<{ candidateId: string }> };
		for (const item of body.items) {
			await page.request.delete(
				`/api/resources/web/previews/${encodeURIComponent(item.candidateId)}`,
			);
		}
	}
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

async function createProject(page: Page, stamp: number): Promise<string> {
	const response = await page.request.post('/api/projects', {
		data: { name: `E2E 网页 ${stamp}` },
	});
	expect(response.status()).toBe(201);
	const id = ((await response.json()) as { id: string }).id;
	createdProjects.push(id);
	return id;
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

async function createSession(page: Page, projectId: string, resourceId: string): Promise<string> {
	await saveCredential(page);
	const session = await page.request.post('/api/mentor/sessions', {
		data: { projectId },
	});
	expect(session.status()).toBe(201);
	const sessionId = ((await session.json()) as { id: string }).id;
	createdSessions.push(sessionId);
	const selected = await page.request.put(`/api/mentor/sessions/${sessionId}/resources`, {
		data: { resourceIds: [resourceId] },
	});
	expect(selected.status()).toBe(200);
	return sessionId;
}

async function openWebImport(page: Page, projectId: string): Promise<void> {
	await page.goto('/library');
	await page.getByRole('button', { name: /添加网页/ }).click();
	await page.getByLabel('关联项目').selectOption(projectId);
}

async function previewAndConfirm(page: Page, url: string): Promise<string> {
	await page.getByLabel('网页地址').fill(url);
	await page.getByRole('button', { name: '获取预览' }).click();
	await expect(page.getByTestId('web-preview-title')).toContainText('E2E 网页快照');
	await page.getByRole('button', { name: '保存为资料' }).click();
	const readLink = page.getByRole('link', { name: '开始阅读' });
	await expect(readLink).toBeVisible();
	const href = await readLink.getAttribute('href');
	expect(href).toMatch(/^\/read\/[^?]+\?projectId=/);
	const resourceId = new URL(href as string, 'http://127.0.0.1').pathname.split('/').pop();
	expect(resourceId).toBeTruthy();
	createdResources.push(resourceId as string);
	return resourceId as string;
}

async function askAboutParagraph(page: Page, paragraphId: string): Promise<void> {
	await page.locator(`[data-paragraph-id="${paragraphId}"]`).selectText();
	await page.getByTestId('reading-pane').dispatchEvent('pointerup');
	await expect(page.getByTestId('reading-focus-context')).toBeVisible();
	await page.getByTestId('reading-composer').fill('这一段讲了什么？只依据所选段落回答。');
	await page.getByTestId('reading-send').click();
	await page.getByTestId('mentor-activity-toggle').last().click();
	await expect(page.getByTestId('mentor-citation')).toHaveCount(1);
}

test('网页快照：预览、完整正文、确认、阅读、选段引用与回跳', async ({ page }) => {
	const stamp = Date.now();
	await login(page);
	const projectId = await createProject(page, stamp);
	await openWebImport(page, projectId);

	await page.getByLabel('网页地址').fill('https://example.org/article');
	await page.getByRole('button', { name: '获取预览' }).click();
	await expect(page.getByTestId('web-preview-title')).toContainText('E2E 网页快照 A');
	await page.getByRole('button', { name: '查看完整提取内容' }).click();
	await expect(page.getByTestId('web-preview-full-text')).toContainText('WEB-MARKER-A');
	await page.screenshot({
		path: '../.scratch/web-immersive-reading/e2e-web-preview.png',
		fullPage: true,
	});

	await page.getByRole('button', { name: '保存为资料' }).click();
	const readLink = page.getByRole('link', { name: '开始阅读' });
	await expect(readLink).toBeVisible();
	const href = await readLink.getAttribute('href');
	const resourceId = new URL(href as string, 'http://127.0.0.1').pathname
		.split('/')
		.pop() as string;
	createdResources.push(resourceId);
	await readLink.click();
	await expect(page).toHaveURL(new RegExp(`/read/${resourceId}\\?projectId=${projectId}`));
	await expect(page.getByTestId('reading-pane')).toContainText('WEB-MARKER-A');
	await expect(page.getByText(/^网页快照 ·/)).toBeVisible();
	const sourceLink = page.getByTestId('reading-source-link');
	await expect(sourceLink).toHaveAttribute('rel', 'noopener noreferrer');
	await expect(page.getByTestId('reading-download')).toHaveCount(0);
	await expect(page.getByTestId('reading-practice')).toHaveCount(0);
	await page.screenshot({
		path: '../.scratch/web-immersive-reading/e2e-web-reading.png',
		fullPage: true,
	});

	const sessionId = await createSession(page, projectId, resourceId);
	await page.goto(`/read/${resourceId}?projectId=${projectId}&session=${sessionId}`);
	await askAboutParagraph(page, 'p1');
	const citation = page.getByTestId('mentor-citation').first();
	await citation.getByRole('button', { name: '展开' }).click();
	await expect(citation).toContainText('WEB-MARKER-A');
	const jump = citation.getByTestId('citation-jump');
	await expect(jump).toBeVisible();
	await jump.click();
	const highlight = page.getByTestId('reading-highlight');
	await expect(highlight).toHaveAttribute('data-paragraph-id', 'p1');
	await expect(highlight).toBeInViewport();
});

test('网页快照：关闭恢复、显式取消、容量满与失败提示', async ({ page }) => {
	const stamp = Date.now();
	await login(page);
	const projectId = await createProject(page, stamp);
	await openWebImport(page, projectId);

	await page.getByLabel('网页地址').fill('https://example.org/article');
	await page.getByRole('button', { name: '获取预览' }).click();
	await expect(page.getByTestId('web-preview-title')).toContainText('E2E 网页快照 A');
	await page.getByRole('button', { name: '关闭' }).click();
	await page.reload();

	await page.getByRole('button', { name: /添加网页/ }).click();
	const list = page.getByTestId('web-preview-list');
	await expect(list).toContainText('E2E 网页快照 A');
	await page.getByRole('button', { name: '继续查看' }).click();
	await expect(page.getByTestId('web-preview-title')).toBeVisible();
	await page.getByRole('button', { name: '取消预览' }).click();
	await expect(page.getByTestId('web-preview-list')).toHaveCount(0);

	await page.getByLabel('网页地址').fill('https://example.org/empty');
	await page.getByRole('button', { name: '获取预览' }).click();
	await expect(page.getByRole('alert')).toContainText(/未能从网页提取正文|没有/);

	for (let index = 0; index < 10; index += 1) {
		const response = await page.request.post('/api/resources/web/previews', {
			data: { url: `https://example.org/article?slot=${index}`, projectId },
		});
		expect(response.status()).toBe(201);
	}
	await page.getByRole('button', { name: '关闭' }).click();
	await page.getByRole('button', { name: /添加网页/ }).click();
	await page.getByLabel('网页地址').fill('https://example.org/article?slot=overflow');
	await page.getByRole('button', { name: '获取预览' }).click();
	await expect(page.getByText(/未完成的网页预览已达上限/)).toBeVisible();
	await expect(page.getByTestId('web-preview-list')).toContainText('E2E 网页快照 A');
	await page.screenshot({
		path: '../.scratch/web-immersive-reading/e2e-web-capacity.png',
		fullPage: true,
	});
});

test('网页快照：重新导入保留旧快照；390px 无横向溢出', async ({ page }) => {
	const stamp = Date.now();
	await login(page);
	const projectId = await createProject(page, stamp);

	await openWebImport(page, projectId);
	const firstId = await previewAndConfirm(page, 'https://example.org/article');
	await page.getByRole('button', { name: '完成' }).click();
	await openWebImport(page, projectId);
	const secondId = await previewAndConfirm(page, 'https://example.org/changed');
	expect(secondId).not.toBe(firstId);

	const oldText = await page.request.get(
		`/api/resources/${firstId}/text?projectId=${projectId}`,
	);
	const newText = await page.request.get(
		`/api/resources/${secondId}/text?projectId=${projectId}`,
	);
	expect(oldText.ok()).toBe(true);
	expect(newText.ok()).toBe(true);
	expect(JSON.stringify(await oldText.json())).toContain('WEB-MARKER-A');
	expect(JSON.stringify(await newText.json())).toContain('WEB-MARKER-B');

	await page.getByRole('button', { name: '完成' }).click();
	await page.setViewportSize({ width: 390, height: 844 });
	await openWebImport(page, projectId);
	await page.getByLabel('网页地址').fill('https://example.org/article');
	await page.getByRole('button', { name: '获取预览' }).click();
	await expect(page.getByTestId('web-preview-title')).toBeVisible();
	await page.getByRole('button', { name: '查看完整提取内容' }).click();
	await expect(page.getByTestId('web-preview-full-text')).toBeVisible();
	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth - window.innerWidth,
	);
	expect(overflow).toBeLessThanOrEqual(1);
	await page.screenshot({
		path: '../.scratch/web-immersive-reading/e2e-web-390.png',
		fullPage: true,
	});
});
