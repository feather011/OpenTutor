import { createRequire } from 'node:module';

import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

/**
 * 学习书首版闭环：资料 → 大纲 → 章节 → 预览确认 → 练习确认 → 作答 → 刷新恢复。
 *
 * 前置条件：后端使用确定性 Fake Runtime（`OT_MENTOR_FAKE_RUNTIME=true`），
 * 前端以 API 模式连接后端（`VITE_OT_DATA_SOURCE=api`），详见 e2e/README.md。
 */

const BOB = { username: 'bob', password: 'bob-password' } as const;

const createdProjects: string[] = [];
const createdResources: string[] = [];
const createdAssessments: string[] = [];
const createdCredentials: string[] = [];
const requireForSqlite = createRequire(import.meta.url);

/** Test-only: rewrite the imported file so the next read reports a changed paragraph. */
function changeResourceText(resourceId: string, text: string): void {
	const dbPath = process.env.OT_E2E_DB_PATH;
	if (!dbPath) {
		throw new Error('OT_E2E_DB_PATH is required for the changed-citation check');
	}
	const { DatabaseSync } = requireForSqlite('node:sqlite') as {
		DatabaseSync: new (path: string) => {
			prepare: (sql: string) => {
				run: (content: Uint8Array, id: string) => void;
			};
			close: () => void;
		};
	};
	const database = new DatabaseSync(dbPath);
	try {
		database
			.prepare('UPDATE resource_files SET content = ? WHERE resource_id = ?')
			.run(Buffer.from(text), resourceId);
	} finally {
		database.close();
	}
}

test.afterEach(async () => {
	await cleanupTestData(BOB, {
		projectIds: createdProjects.splice(0),
		resourceIds: createdResources.splice(0),
		assessmentIds: createdAssessments.splice(0),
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

async function setupProject(page: Page, stamp: number) {
	const project = await page.request.post('/api/projects', {
		data: { name: `E2E 学习书 ${stamp}` },
	});
	expect(project.status()).toBe(201);
	const projectId = (await project.json()).id as string;
	createdProjects.push(projectId);
	const resource = await page.request.post(
		`/api/resources/import?filename=book-${stamp}.md&projectId=${projectId}`,
		{
			headers: { 'content-type': 'application/octet-stream' },
			data: Buffer.from(
				'第一段：判别式 Δ = b² − 4ac，用来判断根的情况。\n\n第二段：当 Δ < 0 时没有实数根。',
			),
		},
	);
	expect(resource.status()).toBe(201);
	const resourceBody = (await resource.json()) as { id: string; title: string };
	createdResources.push(resourceBody.id);
	const credential = await page.request.post('/api/mentor/credentials', {
		data: {
			credential: { type: 'fake_credential', api_key: 'e2e-secret' },
			model: 'fake-model',
		},
	});
	expect(credential.status()).toBe(201);
	createdCredentials.push(((await credential.json()) as { id: string }).id);
	return { projectId, resourceTitle: resourceBody.title, resourceId: resourceBody.id };
}

test('学习书完整闭环与刷新恢复', async ({ page }) => {
	const stamp = Date.now();
	await login(page);
	const { projectId, resourceTitle, resourceId } = await setupProject(page, stamp);

	await page.goto(`/projects/${projectId}/book`);
	await expect(page.getByTestId('learning-book-empty')).toBeVisible();
	await page.getByTestId('learning-book-goal').fill('理解一元二次方程的判别式');
	await page.getByRole('checkbox', { name: resourceTitle }).check();
	await page.getByTestId('learning-book-create').click();

	await expect(page.getByTestId('learning-book-outline')).toBeVisible();
	await page.getByTestId('learning-book-generate-outline').click();
	await expect(
		page.locator('[data-testid^="learning-book-outline-chapter-"]').first(),
	).toBeVisible({ timeout: 15_000 });
	await page.getByTestId('learning-book-confirm-outline').click();
	await expect(page.getByTestId('learning-book-reader')).toBeVisible();

	await page.getByRole('button', { name: /资料概览/ }).click();
	await page.getByTestId('learning-book-generate-chapter').click();
	await expect(page.getByTestId('learning-book-preview')).toBeVisible({
		timeout: 15_000,
	});
	await page.getByTestId('learning-book-preview-confirm').click();
	await expect(page.getByTestId('learning-book-content')).toContainText(
		'确定性假 Runtime',
	);

	// 刷新后章节正文与已确认状态仍在，待审预览不再出现。
	await page.reload();
	await expect(page.getByTestId('learning-book-content')).toContainText(
		'确定性假 Runtime',
	);
	await expect(page.getByTestId('learning-book-preview')).toHaveCount(0);

	// 章节编辑与保存：刷新后仍是用户写下的正文。
	const longContent = [
		'用户编辑后的章节正文。',
		...Array.from(
			{ length: 80 },
			(_, index) => `长章节第 ${index + 1} 段：用于验证章节内滚动与刷新恢复。`,
		),
	].join(String.fromCharCode(10).repeat(2));
	await page.getByTestId('learning-book-edit').click();
	await page.getByTestId('learning-book-content-input').fill(longContent);
	await page.getByTestId('learning-book-save').click();
	await expect(page.getByTestId('learning-book-content')).toContainText(
		'用户编辑后的章节正文',
	);
	const scrollBox = page.getByTestId('learning-book-scroll');
	await scrollBox.evaluate((element) => {
		element.scrollTop = 420;
		element.dispatchEvent(new Event('scroll'));
	});
	await expect.poll(() => scrollBox.evaluate((element) => element.scrollTop)).toBeGreaterThan(300);
	await page.reload();
	await expect(page.getByTestId('learning-book-content')).toContainText(
		'用户编辑后的章节正文',
	);
	await expect
		.poll(() => page.getByTestId('learning-book-scroll').evaluate((element) => element.scrollTop))
		.toBeGreaterThan(300);

	// 引用重新核验：一致时明确标注，并可打开资料段落。
	await page.getByTestId('learning-book-chapter-citations-verify-p0').click();
	await expect(
		page.getByTestId('learning-book-chapter-citations-current-p0'),
	).toContainText('与生成时一致');
	await page.getByTestId('learning-book-chapter-citations-open-p0').click();
	await expect(page).toHaveURL(/\/read\/.*paragraph=p0/);
	await page.goBack();
	await expect(page.getByTestId('learning-book-reader')).toBeVisible();

	// 章节练习：出题 → 确认创建评估 → 实际作答。
	await page.getByTestId('learning-book-create-practice').click();
	await expect(page.getByTestId('learning-book-practice-draft')).toBeVisible({
		timeout: 15_000,
	});
	await page.getByTestId('learning-book-confirm-practice').click();
	const openAssessment = page.getByTestId('learning-book-open-assessment');
	await expect(openAssessment).toBeVisible();
	await openAssessment.click();
	await expect(page).toHaveURL(/\/assessments\//);
	const assessmentId = page.url().split('/').pop() ?? '';
	if (assessmentId) {
		createdAssessments.push(assessmentId);
	}
	const radios = page.getByRole('radio');
	await expect(radios.first()).toBeVisible();
	const count = await radios.count();
	const chosenNames = new Set<string>();
	for (let index = 0; index < count; index += 1) {
		const name = await radios.nth(index).getAttribute('name');
		if (!name || chosenNames.has(name)) {
			continue;
		}
		chosenNames.add(name);
		await radios.nth(index).check();
	}
	await page.getByTestId('assessment-submit').click();
	await expect(page.getByText('回答正确。').first()).toBeVisible();

	// 回到学习书并刷新：已确认章节仍可读，阅读位置恢复。
	await page.goto(`/projects/${projectId}/book`);
	await expect(page.getByTestId('learning-book-content')).toContainText(
		'用户编辑后的章节正文',
	);
	await page.reload();
	await expect(page.getByTestId('learning-book-content')).toContainText(
		'用户编辑后的章节正文',
	);

	// 先完成一次成功核验，随后资料在页面停留期间变化，再通过章节保存让
	// 服务端返回新的引用数据（不刷新页面），旧核验状态必须立即失效。
	const verifyCitation = page.getByTestId('learning-book-chapter-citations-verify-p0');
	await verifyCitation.click();
	await expect(
		page.getByTestId('learning-book-chapter-citations-current-p0'),
	).toContainText('与生成时一致');
	changeResourceText(
		resourceId,
		['完全不同的当前段落。', '', '第二段也已变化。'].join(String.fromCharCode(10)),
	);
	await page.getByTestId('learning-book-edit').click();
	await page.getByTestId('learning-book-content-input').fill('触发服务端引用刷新。');
	await page.getByTestId('learning-book-save').click();
	await expect(
		page.getByTestId('learning-book-chapter-citations-status-p0'),
	).toContainText('与生成时不同');
	await expect(
		page.getByTestId('learning-book-chapter-citations-current-p0'),
	).toHaveCount(0);
	await verifyCitation.click();
	await expect(
		page.getByTestId('learning-book-chapter-citations-current-p0'),
	).toContainText('完全不同的当前段落');
	const changedCitation = page.getByTestId('learning-book-citation-p0');
	await expect(changedCitation).not.toContainText('确定性假 Runtime');

	// 同一页面内第二次核验也必须重新读取，不能沿用上一次结果。
	changeResourceText(resourceId, '第二次变化的当前段落。');
	await verifyCitation.click();
	await expect(
		page.getByTestId('learning-book-chapter-citations-current-p0'),
	).toContainText('第二次变化的当前段落');
	await expect(
		page.getByTestId('learning-book-chapter-citations-status-p0'),
	).toContainText('与生成时不同');

	// 刷新后服务端仍报告 changed，旧 quote 不回来；再次核验仍可读取当前段落。
	await page.reload();
	await expect(
		page.getByTestId('learning-book-chapter-citations-status-p0'),
	).toContainText('与生成时不同');
	await expect(page.getByTestId('learning-book-citation-p0')).not.toContainText(
		'确定性假 Runtime',
	);
	await page.getByTestId('learning-book-chapter-citations-verify-p0').click();
	await expect(
		page.getByTestId('learning-book-chapter-citations-current-p0'),
	).toContainText('第二次变化的当前段落');

	// 页面停留期间资料被删除：下一次核验必须转为不可用，不再显示已核验或旧 quote。
	const removed = await page.request.delete(`/api/resources/${resourceId}`);
	expect(removed.status()).toBe(204);
	await page.getByTestId('learning-book-chapter-citations-verify-p0').click();
	await expect(
		page.getByTestId('learning-book-chapter-citations-status-p0'),
	).toContainText('不可用');
	await expect(
		page.getByTestId('learning-book-chapter-citations-current-error-p0'),
	).toBeVisible();
	await expect(page.getByTestId('learning-book-citation-p0')).not.toContainText(
		'确定性假 Runtime',
	);

	// 390px 下不出现页面级横向溢出；引用操作仍可用。
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(
		page.getByTestId('learning-book-chapter-citations-verify-p0'),
	).toBeVisible();
	await expect(
		page.getByTestId('learning-book-chapter-citations-open-p0'),
	).toBeVisible();
	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth - window.innerWidth,
	);
	expect(overflow).toBeLessThanOrEqual(1);
});
