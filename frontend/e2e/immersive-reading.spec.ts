import fs from 'node:fs';
import path from 'node:path';

import { type Locator, type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

/**
 * 沉浸阅读首批的浏览器验收。
 *
 * 选择器约定见 `openspec/changes/immersive-reading-first-batch/design.md` D6/D8。
 */

const DEMO = { username: 'demo', password: 'dev-password' } as const;
const MARKDOWN = path.resolve('e2e/fixtures/reading-long.md');
const LINK_TARGET_MARKDOWN = path.resolve('e2e/fixtures/reading-links-a.md');
const TEXT_PDF = path.resolve('e2e/fixtures/reading-multipage.pdf');
const SCANNED_PDF = path.resolve('e2e/fixtures/reading-scanned.pdf');
const OVER_LIMIT_PDF = path.resolve('e2e/fixtures/reading-over-limit.pdf');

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

test.describe('阶段 3 沉浸阅读首批', () => {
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

	async function uploadResource(page: Page, projectId: string, file: string): Promise<string> {
		const response = await page.request.post(
			`/api/resources/import?filename=${encodeURIComponent(path.basename(file))}&projectId=${projectId}`,
			{
				headers: { 'content-type': 'application/octet-stream' },
				data: fs.readFileSync(file),
			},
		);
		expect(response.status()).toBe(201);
		const id = ((await response.json()) as { id: string }).id;
		createdResources.push(id);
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

	function readingUrl(resourceId: string, projectId: string, sessionId: string): string {
		return `/read/${resourceId}?projectId=${projectId}&session=${sessionId}`;
	}

	async function expandCitation(citation: Locator): Promise<void> {
		await citation.getByRole('button', { name: '展开' }).click();
		await expect(citation.getByTestId('citation-jump')).toBeVisible();
	}

	async function selectCodeLine(
		page: Page,
		unitId: string,
		text: string,
		occurrence = 0,
	): Promise<void> {
		const selected = await page
			.locator(`[data-paragraph-id="${unitId}"] pre code`)
			.evaluate(
				(code, { wanted, index }) => {
					const line = Array.from(code.children).filter(
						(element) => element.textContent === wanted,
					)[index];
					if (!line) return false;
					const range = document.createRange();
					range.selectNodeContents(line);
					const selection = window.getSelection();
					selection?.removeAllRanges();
					selection?.addRange(range);
					return true;
				},
				{ wanted: text, index: occurrence },
			);
		expect(selected).toBe(true);
	}

	async function askAboutParagraph(page: Page, paragraphId: string): Promise<void> {
		await page.locator(`[data-paragraph-id="${paragraphId}"]`).selectText();
		await page.getByTestId('reading-pane').dispatchEvent('pointerup');
		await expect(page.getByTestId('reading-focus-context')).toBeVisible();
		await expect(page.getByTestId('reading-composer')).toBeFocused();
		await page.getByTestId('reading-composer').fill('这一段讲了什么？只依据所选段落回答。');
		await page.getByTestId('reading-send').click();
		await page.getByTestId('mentor-activity-toggle').last().click();
		await expect(page.getByTestId('mentor-citation')).toHaveCount(1);
	}

	test('Markdown 常见格式渲染后仍可选段提问并核对引用', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E Markdown 格式 ${Date.now()}`);
		const upload = await page.request.post(`/api/resources/import?filename=format.md&projectId=${projectId}`, {
			headers: { 'content-type': 'application/octet-stream' },
			data: Buffer.from('# 标题\n\n这是一段 **重点** 内容。\n\n- 条目一\n- 条目二'),
		});
		expect(upload.status()).toBe(201);
		const resourceId = ((await upload.json()) as { id: string }).id;
		createdResources.push(resourceId);
		const sessionId = await createSession(page, projectId, resourceId);
		await page.goto(readingUrl(resourceId, projectId, sessionId));
		await expect(page.locator('[data-paragraph-id="p0"] h1')).toHaveText('标题');
		await expect(page.locator('[data-paragraph-id="p1"] [data-streamdown="strong"]')).toHaveText('重点');
		await expect(page.locator('[data-paragraph-id="p2"] li')).toHaveCount(2);
		await askAboutParagraph(page, 'p1');
		await expandCitation(page.getByTestId('mentor-citation').first());
		await page.getByTestId('citation-jump').first().click();
		await expect(page.getByTestId('reading-highlight')).toHaveAttribute('data-paragraph-id', 'p1');
	});

	test('代码块跨空段、表格与相对链接按整份文档渲染', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E Markdown 文档级 ${Date.now()}`);
		const content = [
			'# 文档标题',
			'',
			'这是 **重点**，包含 [相对链接](guide.md) 和 [远程链接](https://example.com)。',
			'',
			'```js',
			'const a = 1;',
			'',
			'const b = 2;',
			'```',
			'',
			'- 条目一',
			'- 条目二',
			'',
			'| 列 A | 列 B |',
			'| --- | --- |',
			'| 值 1 | 值 2 |',
		].join(String.fromCharCode(10));
		const upload = await page.request.post(`/api/resources/import?filename=document.md&projectId=${projectId}`, {
			headers: { 'content-type': 'application/octet-stream' },
			data: Buffer.from(content),
		});
		expect(upload.status()).toBe(201);
		const resourceId = ((await upload.json()) as { id: string }).id;
		createdResources.push(resourceId);
		const sessionId = await createSession(page, projectId, resourceId);
		await page.goto(readingUrl(resourceId, projectId, sessionId));

		await expect(page.locator('[data-paragraph-id="p0"] h1')).toHaveText('文档标题');
		await expect(page.locator('[data-paragraph-id="p1"] [data-streamdown="strong"]')).toHaveText(
			'重点',
		);
		// Server still splits at blank lines (p2/p3); display groups them back into one code block.
		await expect(page.locator('[data-paragraph-id="p2"] pre code')).toContainText('const a = 1;');
		await expect(page.locator('[data-paragraph-id="p2"] pre code')).toContainText('const b = 2;');
		await expect(page.locator('[data-paragraph-id="p2"]')).toHaveAttribute(
			'data-paragraph-ids',
			JSON.stringify(['p2', 'p3']),
		);
		await expect(page.locator('[data-paragraph-id="p4"] li')).toHaveCount(2);
		await expect(page.locator('[data-paragraph-id="p5"] table')).toBeVisible();
		await expect(page.locator('[data-paragraph-id="p5"] th')).toHaveCount(2);
		await expect(page.locator('[data-paragraph-id="p5"] td')).toHaveCount(2);

		// A selection inside the grouped block still maps to one server paragraph.
		await selectCodeLine(page, 'p2', 'const b = 2;');
		await page.getByTestId('reading-pane').dispatchEvent('pointerup');
		await expect(page.getByTestId('reading-focus-context')).toContainText('p3');

		// Selecting the whole grouped block spans p2 and p3, so it is rejected.
		await page.locator('[data-paragraph-id="p2"]').selectText();
		await page.getByTestId('reading-pane').dispatchEvent('pointerup');
		await expect(page.getByTestId('reading-selection-hint')).toContainText(
			'请只在单个段落内选择文字',
		);

		// Narrow screen: the grouped block and table stay readable without page overflow.
		await page.setViewportSize({ width: 390, height: 844 });
		await page.getByRole('button', { name: '阅读', exact: true }).click();
		await expect(page.locator('[data-paragraph-id="p2"] pre code')).toContainText('const b = 2;');
		await expect(page.locator('[data-paragraph-id="p5"] table')).toBeVisible();
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - window.innerWidth,
		);
		expect(overflow).toBeLessThanOrEqual(1);

		// A document-relative link keeps its text but must not resolve against this site.
		const prose = page.locator('[data-paragraph-id="p1"]');
		await expect(prose).toContainText('相对链接');
		await expect(prose).not.toContainText('[blocked]');
		await expect(prose.locator('a[href*="guide.md"]')).toHaveCount(0);
		// Absolute web links stay clickable; the confirmation shows the original URL.
		await page.getByRole('button', { name: '远程链接' }).click();
		await expect(page.getByText('https://example.com')).toBeVisible();
	});

	test('段落达到服务端上限时提示只显示了部分原文', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E 截断提示 ${Date.now()}`);
		const upload = await page.request.post(
			`/api/resources/import?filename=truncated.md&projectId=${projectId}`,
			{
				headers: { 'content-type': 'application/octet-stream' },
				data: Buffer.from(['# 标题', '', '第一段。'].join(String.fromCharCode(10))),
			},
		);
		expect(upload.status()).toBe(201);
		const resourceId = ((await upload.json()) as { id: string }).id;
		createdResources.push(resourceId);
		const sessionId = await createSession(page, projectId, resourceId);
		// The 5000-paragraph limit needs a huge document; only the response flag is
		// overridden so the page's truncation notice can be verified cheaply.
		await page.route(/\/api\/resources\/[^/]+\/text(\?|$)/, async (route) => {
			const response = await route.fetch();
			const body = (await response.json()) as Record<string, unknown>;
			await route.fulfill({ response, json: { ...body, truncated: true } });
		});
		await page.goto(readingUrl(resourceId, projectId, sessionId));
		await expect(page.locator('[data-paragraph-id="p0"] h1')).toHaveText('标题');
		await expect(page.getByTestId('reading-truncated')).toContainText('只显示了前面的段落');
	});

	test('硬切续段按服务端标记合并，自然两千字符不合并', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E 硬切边界 ${Date.now()}`);
		const uploadText = async (filename: string, content: string): Promise<string> => {
			const response = await page.request.post(
				`/api/resources/import?filename=${filename}&projectId=${projectId}`,
				{
					headers: { 'content-type': 'application/octet-stream' },
					data: Buffer.from(content),
				},
			);
			expect(response.status()).toBe(201);
			const id = ((await response.json()) as { id: string }).id;
			createdResources.push(id);
			return id;
		};
		const naturalId = await uploadText(
			'natural.md',
			`${'x'.repeat(2000)}${String.fromCharCode(10, 10)}下一段`,
		);
		const cutId = await uploadText(
			'emoji.md',
			`${'😀'.repeat(2003)}${String.fromCharCode(10, 10)}尾段`,
		);
		const sessionId = await createSession(page, projectId, naturalId);

		// Exactly 2000 characters followed by a blank line is two paragraphs.
		await page.goto(readingUrl(naturalId, projectId, sessionId));
		await expect(page.locator('[data-paragraph-id="p1"]')).toHaveText('下一段');
		await expect(page.locator('[data-paragraph-id="p0"]')).not.toHaveAttribute(
			'data-paragraph-ids',
			/.*/,
		);

		// A real hard cut is joined even though emoji double the UTF-16 length.
		await page.goto(readingUrl(cutId, projectId, sessionId));
		const unit = page.locator('[data-paragraph-id="p0"]');
		await expect(unit).toHaveAttribute('data-paragraph-ids', JSON.stringify(['p0', 'p1']));
		const points = await unit.evaluate((element) =>
			Array.from(element.textContent ?? '').filter((char) => char === '😀').length,
		);
		expect(points).toBe(2003);
		await expect(page.locator('[data-paragraph-id="p1"]')).toHaveCount(0);
	});

	test('键盘 Enter 使用当前选区，分组块不绑定到首段', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E 键盘选段 ${Date.now()}`);
		const content = [
			'# 键盘',
			'',
			'第一段。',
			'',
			'```js',
			'const a = 1;',
			'',
			'const b = 2;',
			'```',
		].join(String.fromCharCode(10));
		const upload = await page.request.post(
			`/api/resources/import?filename=keyboard.md&projectId=${projectId}`,
			{
				headers: { 'content-type': 'application/octet-stream' },
				data: Buffer.from(content),
			},
		);
		expect(upload.status()).toBe(201);
		const resourceId = ((await upload.json()) as { id: string }).id;
		createdResources.push(resourceId);
		const sessionId = await createSession(page, projectId, resourceId);
		await page.goto(readingUrl(resourceId, projectId, sessionId));
		await expect(page.locator('[data-paragraph-id="p2"]')).toHaveAttribute(
			'data-paragraph-ids',
			JSON.stringify(['p2', 'p3']),
		);

		// Enter without a selection on a grouped unit must not claim p2.
		await page.locator('[data-paragraph-id="p2"]').focus();
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('reading-selection-hint')).toContainText('多个原文段落');
		await expect(page.getByTestId('reading-focus-context')).toHaveCount(0);

		// A single-paragraph unit still attaches the whole paragraph.
		await page.locator('[data-paragraph-id="p1"]').focus();
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('reading-focus-context')).toContainText('p1');
		await expect(page.getByTestId('reading-focus-context')).toContainText('第一段。');
		await page.getByRole('button', { name: '移除选文上下文' }).click();

		// A selection spanning p2/p3 is rejected instead of guessed.
		await page.locator('[data-paragraph-id="p2"]').focus();
		await page.locator('[data-paragraph-id="p2"]').evaluate((unit) => {
			const range = document.createRange();
			range.selectNodeContents(unit);
			const selection = window.getSelection();
			selection?.removeAllRanges();
			selection?.addRange(range);
		});
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('reading-selection-hint')).toContainText(
			'请只在单个段落内选择文字',
		);
		await expect(page.getByTestId('reading-focus-context')).toHaveCount(0);

		// A selection inside p3 on Enter is the same evidence as a mouse selection.
		await page.locator('[data-paragraph-id="p2"]').focus();
		await selectCodeLine(page, 'p2', 'const b = 2;');
		await page.keyboard.press('Enter');
		const focus = page.getByTestId('reading-focus-context');
		await expect(focus).toContainText('p3');
		await expect(focus).toContainText('const b = 2;');
		await expect(focus).not.toContainText('p2');

		// The submitted message's server citation must match the visible selection.
		await page.getByTestId('reading-composer').fill('这一段是什么？只依据所选段落回答。');
		await page.getByTestId('reading-send').click();
		await page.getByTestId('mentor-activity-toggle').last().click();
		const citation = page.getByTestId('mentor-citation').first();
		await expect(citation).toContainText('第 4 段');
		await expandCitation(citation);
		await expect(citation).toContainText('const b = 2;');
		const segment = await page.request.get(
			`/api/resources/${resourceId}/segments/p3?projectId=${projectId}`,
		);
		expect(segment.status()).toBe(200);
		expect(((await segment.json()) as { text: string }).text).toContain('const b = 2;');
		await citation.getByTestId('citation-jump').click();
		// The grouped unit is anchored on p2 but carries p3, so the jump highlights it.
		await expect(page.getByTestId('reading-highlight')).toHaveAttribute(
			'data-paragraph-ids',
			JSON.stringify(['p2', 'p3']),
		);
	});

	test('TXT 仍按段落纯文本渲染并可选段引用', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E TXT ${Date.now()}`);
		const upload = await page.request.post(
			`/api/resources/import?filename=notes.txt&projectId=${projectId}`,
			{
				headers: { 'content-type': 'application/octet-stream' },
				data: Buffer.from(
					['第一段 TXT-A。', '', '第二段 TXT-B。'].join(String.fromCharCode(10)),
				),
			},
		);
		expect(upload.status()).toBe(201);
		const resourceId = ((await upload.json()) as { id: string }).id;
		createdResources.push(resourceId);
		const sessionId = await createSession(page, projectId, resourceId);
		await page.goto(readingUrl(resourceId, projectId, sessionId));

		await expect(page.locator('[data-paragraph-id="p0"]')).toHaveText('第一段 TXT-A。');
		await expect(page.locator('[data-paragraph-id="p1"]')).toHaveText('第二段 TXT-B。');
		await expect(page.locator('[data-paragraph-id="p0"] h1')).toHaveCount(0);
		await askAboutParagraph(page, 'p1');
		await expandCitation(page.getByTestId('mentor-citation').first());
		await page.getByTestId('citation-jump').first().click();
		await expect(page.getByTestId('reading-highlight')).toHaveAttribute(
			'data-paragraph-id',
			'p1',
		);
	});

	test('选区归属按 DOM 位置判定：跨段同文、重复段落与段内重复', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E 选区归属 ${Date.now()}`);
		const content = [
			'```',
			'alpha',
			'',
			'beta',
			'',
			'alpha beta',
			'```',
			'',
			'```',
			'dup',
			'',
			'dup',
			'```',
			'',
			'重复 重复',
		].join(String.fromCharCode(10));
		const upload = await page.request.post(
			`/api/resources/import?filename=attribution.md&projectId=${projectId}`,
			{
				headers: { 'content-type': 'application/octet-stream' },
				data: Buffer.from(content),
			},
		);
		expect(upload.status()).toBe(201);
		const resourceId = ((await upload.json()) as { id: string }).id;
		createdResources.push(resourceId);
		const sessionId = await createSession(page, projectId, resourceId);
		await page.goto(readingUrl(resourceId, projectId, sessionId));

		// Selecting p0→p1 spells "alpha beta", exactly the text of p2. Old text
		// matching would attribute it to p2; the DOM position must refuse instead.
		await expect(page.locator('[data-paragraph-id="p0"]')).toHaveAttribute(
			'data-paragraph-ids',
			JSON.stringify(['p0', 'p1', 'p2']),
		);
		await page.locator('[data-paragraph-id="p0"] pre code').evaluate((code) => {
			const lines = Array.from(code.children);
			const first = lines.find((element) => element.textContent === 'alpha');
			const second = lines.find((element) => element.textContent === 'beta');
			if (!first || !second) throw new Error('code lines missing');
			const range = document.createRange();
			range.setStart(first, 0);
			range.setEnd(second, second.childNodes.length);
			const selection = window.getSelection();
			selection?.removeAllRanges();
			selection?.addRange(range);
		});
		expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('alpha\n\nbeta');
		await page.getByTestId('reading-pane').dispatchEvent('pointerup');
		await expect(page.getByTestId('reading-selection-hint')).toContainText(
			'请只在单个段落内选择文字',
		);
		await expect(page.getByTestId('reading-focus-context')).toHaveCount(0);

		// Two identical lines: the mouse maps the first to p3 ...
		const dupUnit = page.locator('[data-paragraph-id="p3"]');
		await expect(dupUnit).toHaveAttribute('data-paragraph-ids', JSON.stringify(['p3', 'p4']));
		await selectCodeLine(page, 'p3', 'dup', 0);
		await page.getByTestId('reading-pane').dispatchEvent('pointerup');
		await expect(page.getByTestId('reading-focus-context')).toContainText('p3');
		await expect(page.getByTestId('reading-focus-context')).toContainText('dup');

		// ... and the keyboard maps the second identical line to p4, then sends it.
		await selectCodeLine(page, 'p3', 'dup', 1);
		await dupUnit.focus();
		await page.keyboard.press('Enter');
		const focus = page.getByTestId('reading-focus-context');
		await expect(focus).toContainText('p4');
		await expect(focus).not.toContainText('p3');
		await page.getByTestId('reading-composer').fill('这一段是什么？只依据所选段落回答。');
		await page.getByTestId('reading-send').click();
		await page.getByTestId('mentor-activity-toggle').last().click();
		const citation = page.getByTestId('mentor-citation').first();
		await expect(citation).toContainText('第 5 段');
		await expandCitation(citation);
		await expect(citation).toContainText('dup');
		const segment = await page.request.get(
			`/api/resources/${resourceId}/segments/p4?projectId=${projectId}`,
		);
		expect(segment.status()).toBe(200);
		expect(((await segment.json()) as { text: string }).text).toContain('dup');

		// Repeating text inside one paragraph still belongs to that paragraph.
		const repeatUnit = page.locator('[data-paragraph-id="p5"]');
		await repeatUnit.evaluate((element) => {
			const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
			for (let node = walker.nextNode(); node; node = walker.nextNode()) {
				const value = node.textContent ?? '';
				if (!value.includes('重复 重复')) continue;
				const index = value.indexOf('重复 重复') + '重复 '.length;
				const range = document.createRange();
				range.setStart(node, index);
				range.setEnd(node, index + '重复'.length);
				const selection = window.getSelection();
				selection?.removeAllRanges();
				selection?.addRange(range);
				return;
			}
		});
		await page.getByTestId('reading-pane').dispatchEvent('pointerup');
		await expect(page.getByTestId('reading-focus-context')).toContainText('p5');
		await expect(page.getByTestId('reading-focus-context')).toContainText('重复');
	});

	test('列表选区仅在结构可证明时归属，混合列表类型拒绝', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E 列表归属 ${Date.now()}`);
		const upload = async (filename: string, content: string): Promise<string> => {
			const response = await page.request.post(
				`/api/resources/import?filename=${filename}&projectId=${projectId}`,
				{
					headers: { 'content-type': 'application/octet-stream' },
					data: Buffer.from(content),
				},
			);
			expect(response.status()).toBe(201);
			const id = ((await response.json()) as { id: string }).id;
			createdResources.push(id);
			return id;
		};
		const mixedId = await upload(
			'mixed-list.md',
			['- alpha', '- beta', '', '1. gamma'].join(String.fromCharCode(10)),
		);
		const dupId = await upload(
			'dup-list.md',
			['- dup', '', '- dup'].join(String.fromCharCode(10)),
		);
		const mixedSession = await createSession(page, projectId, mixedId);
		await page.goto(readingUrl(mixedId, projectId, mixedSession));

		// p0 contains two bullet items, p1 is an ordered list: the old first-list
		// count (2) equalled the paragraph count (2) and mapped beta to p1.
		const mixedUnit = page.locator('[data-paragraph-id="p0"]');
		await expect(mixedUnit).toHaveAttribute('data-paragraph-ids', JSON.stringify(['p0', 'p1']));
		await mixedUnit
			.locator('li', { hasText: 'beta' })
			.evaluate((item) => {
				const range = document.createRange();
				range.selectNodeContents(item);
				const selection = window.getSelection();
				selection?.removeAllRanges();
				selection?.addRange(range);
			});
		await page.getByTestId('reading-pane').dispatchEvent('pointerup');
		await expect(page.getByTestId('reading-selection-hint')).toContainText(
			'无法确认选文属于哪一段',
		);
		await expect(page.getByTestId('reading-focus-context')).toHaveCount(0);

		// One item per paragraph is provable; repeated text maps by element order.
		const dupSession = await createSession(page, projectId, dupId);
		await page.goto(readingUrl(dupId, projectId, dupSession));
		const dupUnit = page.locator('[data-paragraph-id="p0"]');
		await expect(dupUnit).toHaveAttribute('data-paragraph-ids', JSON.stringify(['p0', 'p1']));
		const items = dupUnit.locator('li');
		await items.nth(0).evaluate((item) => {
			const range = document.createRange();
			range.selectNodeContents(item);
			const selection = window.getSelection();
			selection?.removeAllRanges();
			selection?.addRange(range);
		});
		await page.getByTestId('reading-pane').dispatchEvent('pointerup');
		await expect(page.getByTestId('reading-focus-context')).toContainText('p0');

		await items.nth(1).evaluate((item) => {
			const range = document.createRange();
			range.selectNodeContents(item);
			const selection = window.getSelection();
			selection?.removeAllRanges();
			selection?.addRange(range);
		});
		await dupUnit.focus();
		await page.keyboard.press('Enter');
		const focus = page.getByTestId('reading-focus-context');
		await expect(focus).toContainText('p1');
		await expect(focus).not.toContainText('p0');

		// The submitted paragraph id matches the second item's server segment.
		await page.getByTestId('reading-composer').fill('这一段是什么？只依据所选段落回答。');
		await page.getByTestId('reading-send').click();
		await page.getByTestId('mentor-activity-toggle').last().click();
		const citation = page.getByTestId('mentor-citation').first();
		await expect(citation).toContainText('第 2 段');
		await expandCitation(citation);
		const segment = await page.request.get(
			`/api/resources/${dupId}/segments/p1?projectId=${projectId}`,
		);
		expect(segment.status()).toBe(200);
		expect(((await segment.json()) as { text: string }).text).toContain('dup');
		await citation.getByTestId('citation-jump').click();
		await expect(page.getByTestId('reading-highlight')).toHaveAttribute(
			'data-paragraph-ids',
			JSON.stringify(['p0', 'p1']),
		);
	});

	test('硬切续段选区按位置归属，跨切点拒绝', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E 硬切选区 ${Date.now()}`);
		const content = `${'A'.repeat(2000)}BCDE`;
		const upload = await page.request.post(
			`/api/resources/import?filename=hardcut.md&projectId=${projectId}`,
			{
				headers: { 'content-type': 'application/octet-stream' },
				data: Buffer.from(content),
			},
		);
		expect(upload.status()).toBe(201);
		const resourceId = ((await upload.json()) as { id: string }).id;
		createdResources.push(resourceId);
		const sessionId = await createSession(page, projectId, resourceId);
		await page.goto(readingUrl(resourceId, projectId, sessionId));
		const unit = page.locator('[data-paragraph-id="p0"]');
		await expect(unit).toHaveAttribute('data-paragraph-ids', JSON.stringify(['p0', 'p1']));

		const selectOffsets = async (start: number, end: number) => {
			await unit.evaluate(
				(element, { from, to }) => {
					const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
					for (let node = walker.nextNode(); node; node = walker.nextNode()) {
						if ((node.textContent ?? '').length < to) continue;
						const range = document.createRange();
						range.setStart(node, from);
						range.setEnd(node, to);
						const selection = window.getSelection();
						selection?.removeAllRanges();
						selection?.addRange(range);
						return;
					}
					throw new Error('text node missing');
				},
				{ from: start, to: end },
			);
		};

		// The tail belongs to the continuation paragraph.
		await selectOffsets(2000, 2004);
		await page.getByTestId('reading-pane').dispatchEvent('pointerup');
		await expect(page.getByTestId('reading-focus-context')).toContainText('p1');
		await expect(page.getByTestId('reading-focus-context')).toContainText('BCDE');

		// A selection crossing the hard cut cannot be attributed to one chunk.
		await selectOffsets(1998, 2002);
		await unit.focus();
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('reading-selection-hint')).toContainText(
			'请只在单个段落内选择文字',
		);
		await expect(page.getByTestId('reading-focus-context')).toHaveCount(0);
	});

	test('Markdown 阅读、选段提问、引用高亮与位置恢复', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E 阅读 ${Date.now()}`);
		const resourceId = await uploadResource(page, projectId, MARKDOWN);
		const sessionId = await createSession(page, projectId, resourceId);

		// Resource detail is the product entry; it navigates without changing selection.
		await page.goto(`/library/${resourceId}`);
		await expect(page.getByTestId('reading-open')).toContainText('读原文');
		await page.getByTestId('reading-open').click();
		await expect(page).toHaveURL(`/read/${resourceId}?projectId=${projectId}`);

		await page.goto(readingUrl(resourceId, projectId, sessionId));
		await expect(page.getByTestId('reading-pane')).toBeVisible();
		await expect(page.locator('[data-paragraph-id="p0"] h1')).toHaveText('长文档阅读材料');
		await expect(page.locator('[data-paragraph-id="p2"]')).toContainText('READING-MARKER-P2');
		const projectQuestion = page.getByRole('link', { name: /直接问项目资料/ });
		await expect(projectQuestion).toHaveAttribute(
			'href',
			`/mentor?project=${projectId}&scope=project`,
		);

		// A selection across paragraphs is rejected before any request is sent.
		await page.evaluate(() => {
			const first = document.querySelector('[data-paragraph-id="p1"]');
			const second = document.querySelector('[data-paragraph-id="p2"]');
			if (!first || !second) return;
			const firstText = document.createTreeWalker(first, NodeFilter.SHOW_TEXT).nextNode();
			const secondText = document.createTreeWalker(second, NodeFilter.SHOW_TEXT).nextNode();
			if (!firstText || !secondText) return;
			const range = document.createRange();
			range.setStart(firstText, 0);
			range.setEnd(secondText, 2);
			const selected = window.getSelection();
			selected?.removeAllRanges();
			selected?.addRange(range);
			document.dispatchEvent(new Event('selectionchange'));
		});
		await expect(page.getByTestId('reading-selection-hint')).toBeVisible();
		await expect(page.getByTestId('reading-focus-context')).toHaveCount(0);
		await expect(page.getByTestId('mentor-citation')).toHaveCount(0);
		await page.evaluate(() => window.getSelection()?.removeAllRanges());

		await askAboutParagraph(page, 'p2');
		const citation = page.getByTestId('mentor-citation').first();
		await expect(citation).toContainText('第 3 段');
		await expandCitation(citation);
		await page.getByTestId('citation-jump').first().click();
		await expect(page.getByTestId('reading-highlight')).toHaveAttribute('data-paragraph-id', 'p2');
		await expect(page.getByTestId('reading-highlight')).toContainText('READING-MARKER-P2');

		// 位置恢复：p50 起初在视口外；记录实际段落与 scrollTop，重开后核对恢复。
		const pane = page.getByTestId('reading-pane');
		const target = page.locator('[data-paragraph-id="p50"]');
		await expect(target).not.toBeInViewport();
		await target.scrollIntoViewIfNeeded();
		await page.waitForTimeout(500);
		const saved = (await page.evaluate(() => {
			const key = Object.keys(window.localStorage).find((item) =>
				item.startsWith('opentutor.reading-position.v1.'),
			);
			return key ? (JSON.parse(window.localStorage.getItem(key) as string) as unknown) : null;
		})) as { paragraphId?: string; scrollTop?: number } | null;
		expect(saved?.paragraphId).toBeTruthy();
		const before = await pane.evaluate((element) => element.scrollTop);
		expect(before).toBeGreaterThan(0);
		expect(Math.abs((saved?.scrollTop ?? 0) - before)).toBeLessThan(2);

		await page.goto(readingUrl(resourceId, projectId, sessionId));
		await expect(page.getByTestId('reading-pane')).toBeVisible();
		await expect(target).toBeAttached();
		await page.waitForTimeout(100);
		await expect(target).toBeInViewport();
		const after = await pane.evaluate((element) => element.scrollTop);
		expect(Math.abs(after - before)).toBeLessThan(2);

		// 移出项目后阅读页与旧引用都不再可用。
		const unlinked = await page.request.patch(`/api/resources/${resourceId}`, {
			data: { projectIds: [] },
		});
		expect(unlinked.status()).toBe(200);
		await page.goto(readingUrl(resourceId, projectId, sessionId));
		await expect(page.getByTestId('reading-not-found')).toBeVisible();

		// 旧引用仍在会话里，但展开时只能得到“原文暂不可读”，不能伪造内容。
		await page.goto(`/mentor?session=${sessionId}&project=${projectId}&scope=selected`);
		await page.getByTestId('mentor-activity-toggle').first().click();
		const oldCitation = page.getByTestId('mentor-citation').first();
		await oldCitation.getByRole('button', { name: /展开/ }).click();
		await expect(oldCitation).toContainText('原文暂不可读');
	});

	test('文本 PDF 按物理页阅读，第 2 页引用可跳回', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E PDF ${Date.now()}`);
		const resourceId = await uploadResource(page, projectId, TEXT_PDF);
		const sessionId = await createSession(page, projectId, resourceId);

		await page.goto(readingUrl(resourceId, projectId, sessionId));
		await expect(page.locator('[data-page]')).toHaveCount(3);
		await expect(page.locator('[data-page="2"]')).toContainText('PAGE-TWO');
		await page.getByTestId('reading-pdf-toggle').click();
		await expect(page.getByTestId('reading-pdf-preview')).toHaveAttribute('src', /^blob:/);
		const pdfType = await page.getByTestId('reading-pdf-preview').evaluate(async (frame) => {
			const response = await fetch((frame as HTMLIFrameElement).src);
			return response.headers.get('content-type');
		});
		expect(pdfType).toBe('application/pdf');
		await page.getByTestId('reading-pdf-toggle').click();
		await expect(page.getByTestId('reading-pdf-preview')).toHaveCount(0);

		const pageTwoParagraph = page
			.locator('[data-page="2"] [data-paragraph-id]')
			.filter({ hasText: 'PAGE-TWO' })
			.first();
		const paragraphId = await pageTwoParagraph.getAttribute('data-paragraph-id');
		expect(paragraphId).toBeTruthy();
		await pageTwoParagraph.selectText();
		await page.getByTestId('reading-pane').dispatchEvent('pointerup');
		await expect(page.getByTestId('reading-focus-context')).toBeVisible();
		await expect(page.getByTestId('reading-composer')).toBeFocused();
		await page.getByTestId('reading-composer').fill('第 2 页的关键句是什么？');
		await page.getByTestId('reading-send').click();
		await page.getByTestId('mentor-activity-toggle').last().click();

		const citation = page.getByTestId('mentor-citation').first();
		await expect(citation).toContainText('第 2 页');
		await expandCitation(citation);
		await page.getByTestId('citation-jump').first().click();
		await expect(page.getByTestId('reading-highlight')).toHaveAttribute(
			'data-paragraph-id',
			paragraphId as string,
		);

		await page.locator(`[data-paragraph-id="${paragraphId}"]`).scrollIntoViewIfNeeded();
		await page.waitForTimeout(400);
		await page.goto(readingUrl(resourceId, projectId, sessionId));
		await expect(page.locator(`[data-paragraph-id="${paragraphId}"]`)).toBeInViewport();
	});

	test('扫描件提示无可提取文本，禁用选段并保留原件下载', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E 扫描件 ${Date.now()}`);
		const resourceId = await uploadResource(page, projectId, SCANNED_PDF);
		const sessionId = await createSession(page, projectId, resourceId);

		await page.goto(readingUrl(resourceId, projectId, sessionId));
		await expect(page.getByTestId('reading-unreadable')).toContainText('扫描件');
		await expect(page.getByTestId('reading-focus-context')).toHaveCount(0);
		await expect(page.getByTestId('reading-composer')).toBeDisabled();

		const downloadPromise = page.waitForEvent('download');
		await page.getByTestId('reading-download').click();
		const download = await downloadPromise;
		expect(download.suggestedFilename()).toBe('reading-scanned.pdf');
		const downloadPath = await download.path();
		expect(downloadPath).toBeTruthy();
		expect(fs.readFileSync(downloadPath as string).equals(fs.readFileSync(SCANNED_PDF))).toBe(true);
	});

	test('超出页数上限的 PDF 只处理前 200 页并提示覆盖有限', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E 超限 PDF ${Date.now()}`);
		const resourceId = await uploadResource(page, projectId, OVER_LIMIT_PDF);
		const sessionId = await createSession(page, projectId, resourceId);

		await page.goto(readingUrl(resourceId, projectId, sessionId));
		const coverage = page.getByTestId('reading-coverage');
		await expect(coverage).toContainText('200');
		await expect(coverage).toContainText('205');
		await expect(page.locator('[data-page]')).toHaveCount(200);
		await expect(page.locator('[data-page="201"]')).toHaveCount(0);
	});

	test('跨资料引用不刷新也能滚动并高亮目标段落', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E 跨资料 ${Date.now()}`);
		const resourceA = await uploadResource(page, projectId, TEXT_PDF);
		const resourceB = await uploadResource(page, projectId, MARKDOWN);
		const sessionId = await createSession(page, projectId, resourceA);
		const selected = await page.request.put(`/api/mentor/sessions/${sessionId}/resources`, {
			data: { resourceIds: [resourceA, resourceB] },
		});
		expect(selected.status()).toBe(200);

		// Persisted selected-scope answer cites B/p50; open A and jump across.
		const answered = await page.request.post(`/api/mentor/sessions/${sessionId}/messages`, {
			data: {
				content: 'LONG-RESTORE-P50',
				answerScope: 'selected',
			},
		});
		expect(answered.ok()).toBeTruthy();

		await page.goto(readingUrl(resourceA, projectId, sessionId));
		await page.getByTestId('mentor-activity-toggle').last().click();
		const citation = page.getByTestId('mentor-citation').first();
		await expect(citation).toBeVisible();
		await expect(citation).toContainText('第 51 段');

		await expandCitation(citation);
		await page.getByTestId('citation-jump').first().click();
		await expect(page).toHaveURL(new RegExp(`/read/${resourceB}`));
		await expect(page.getByTestId('reading-highlight')).toHaveAttribute('data-paragraph-id', 'p50');
		await expect(page.locator('[data-paragraph-id="p50"]')).toBeInViewport();
		await expect(page.getByTestId('reading-highlight')).toContainText('LONG-RESTORE-P50');
	});

	test('阅读页练两题直接进入作答页，提交前不显示答案', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E 阅读练两题 ${Date.now()}`);
		const resourceId = await uploadResource(page, projectId, MARKDOWN);
		await saveCredential(page);

		await page.goto(`/read/${resourceId}?projectId=${projectId}`);
		await expect(page.getByTestId('reading-practice')).toBeVisible();
		await page.getByTestId('reading-practice').click();

		await expect(page).toHaveURL(/\/assessments\//);
		await expect(page.getByTestId('assessment-answering')).toBeVisible();
		await expect(page.getByTestId('assessment-answer-question')).toHaveCount(2);
		await expect(page.getByTestId('assessment-result')).toHaveCount(0);
		await expect(page.getByText('正确答案')).toHaveCount(0);
	});

	test('切换资料后，旧练习响应不会抢走当前页面', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E 练习切资料 ${Date.now()}`);
		const resourceA = await uploadResource(page, projectId, MARKDOWN);
		const resourceB = await uploadResource(page, projectId, LINK_TARGET_MARKDOWN);
		const sessionId = await createSession(page, projectId, resourceA);
		const selected = await page.request.put(`/api/mentor/sessions/${sessionId}/resources`, {
			data: { resourceIds: [resourceA, resourceB] },
		});
		expect(selected.status()).toBe(200);
		const answered = await page.request.post(
			`/api/mentor/sessions/${sessionId}/messages`,
			{ data: { content: 'A-LINK-TARGET', answerScope: 'selected' } },
		);
		expect(answered.ok()).toBeTruthy();
		await answered.text();

		await page.goto(readingUrl(resourceA, projectId, sessionId));
		await expect(page.getByTestId('reading-practice')).toBeVisible();
		await page.getByTestId('mentor-activity-toggle').last().click();
		await page.route('**/api/resources/*/quick-practice', async (route) => {
			await new Promise((resolve) => setTimeout(resolve, 1500));
			await route.continue();
		});
		await page.getByTestId('reading-practice').click();

		// Navigate to B while A's generation is still in flight.
		await expandCitation(page.getByTestId('mentor-citation').first());
		await page.getByTestId('citation-jump').first().click();
		await expect(page).toHaveURL(new RegExp(`/read/${resourceB}`));
		await page.waitForTimeout(2200);
		await expect(page).toHaveURL(new RegExp(`/read/${resourceB}`));
		await expect(page.getByTestId('reading-pane')).toBeVisible();
	});

	test('手机阅读选段后切到导师，引用后切回阅读并高亮', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 800 });
		await login(page);
		const projectId = await createProject(page, `E2E 手机阅读 ${Date.now()}`);
		const resourceId = await uploadResource(page, projectId, MARKDOWN);
		const sessionId = await createSession(page, projectId, resourceId);

		await page.goto(readingUrl(resourceId, projectId, sessionId));
		await expect(page.getByTestId('reading-pane')).toBeVisible();

		await page.locator('[data-paragraph-id="p50"]').selectText();
		await page.getByTestId('reading-pane').dispatchEvent('pointerup');
		await expect(page.getByTestId('reading-focus-context')).toBeVisible();
		await expect(page.getByTestId('reading-composer')).toBeVisible();
		await expect(page.getByTestId('reading-composer')).toBeFocused();
		await page.getByTestId('reading-composer').fill('这一段讲了什么？只依据所选段落回答。');
		await page.getByTestId('reading-send').click();
		await page.getByTestId('mentor-activity-toggle').last().click();
		await expect(page.getByTestId('mentor-citation')).toHaveCount(1);

		// Simulate reading from the top: the hidden pane would stay at the top
		// if the jump ran while it was not displayed.
		await page.getByTestId('reading-pane').evaluate((element) => {
			element.scrollTop = 0;
		});
		await expandCitation(page.getByTestId('mentor-citation').first());
		await page.getByTestId('citation-jump').first().click();
		await expect(page.getByTestId('reading-pane')).toBeVisible();
		await expect(page.getByTestId('reading-highlight')).toHaveAttribute(
			'data-paragraph-id',
			'p50',
		);
		await expect(page.locator('[data-paragraph-id="p50"]')).toBeInViewport();
	});

	test('B → A → B 引用往返不刷新，返回已读资料仍滚动并高亮', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E 跨资料往返 ${Date.now()}`);
		const resourceA = await uploadResource(page, projectId, LINK_TARGET_MARKDOWN);
		const resourceB = await uploadResource(page, projectId, MARKDOWN);
		const sessionId = await createSession(page, projectId, resourceA);
		const selected = await page.request.put(`/api/mentor/sessions/${sessionId}/resources`, {
			data: { resourceIds: [resourceA, resourceB] },
		});
		expect(selected.status()).toBe(200);

		// B 的回答引用 A/p2；A 的会话里另有一条引用 B/p50 的回答。
		for (const content of ['A-LINK-TARGET', 'LONG-RESTORE-P50']) {
			const answered = await page.request.post(`/api/mentor/sessions/${sessionId}/messages`, {
				data: { content, answerScope: 'selected' },
			});
			expect(answered.ok()).toBeTruthy();
			await answered.text();
		}

		// 先读 B：目标 p50 起初远在视口外，没有任何本地阅读位置。
		await page.goto(readingUrl(resourceB, projectId, sessionId));
		const target = page.locator('[data-paragraph-id="p50"]');
		await expect(page.getByTestId('reading-pane')).toBeVisible();
		await expect(target).toBeVisible();
		await expect(target).not.toBeInViewport();
		await page.getByTestId('mentor-activity-toggle').first().click();
		await page.getByTestId('mentor-activity-toggle').last().click();

		// 第一次跨资料：B → A。
		const toA = page.getByTestId('mentor-citation').filter({ hasText: '第 3 段' }).first();
		await expect(toA).toBeVisible();
		await expandCitation(toA);
		await toA.getByTestId('citation-jump').click();
		await expect(page).toHaveURL(new RegExp(`/read/${resourceA}`));
		await expect(page.getByTestId('reading-highlight')).toContainText('A-LINK-TARGET');

		// 再点回 B：B 正文已缓存，仍须滚到 p50 并高亮，不能停在顶部。
		const lastActivity = page.getByTestId('mentor-activity-toggle').last();
		if ((await lastActivity.getAttribute('aria-expanded')) !== 'true') {
			await lastActivity.click();
		}
		const toB = page.getByTestId('mentor-citation').filter({ hasText: '第 51 段' }).first();
		await expect(toB).toBeVisible();
		await expandCitation(toB);
		await toB.getByTestId('citation-jump').click();
		await expect(page).toHaveURL(new RegExp(`/read/${resourceB}`));
		await expect(page.getByTestId('reading-highlight')).toHaveAttribute(
			'data-paragraph-id',
			'p50',
		);
		await expect(target).toBeInViewport();
		await expect(page.getByTestId('reading-highlight')).toContainText('LONG-RESTORE-P50');
		expect(
			await page.getByTestId('reading-pane').evaluate((element) => element.scrollTop),
		).toBeGreaterThan(0);
	});
});
