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
	return { projectId, resourceTitle: resourceBody.title };
}

test('学习书完整闭环与刷新恢复', async ({ page }) => {
	const stamp = Date.now();
	await login(page);
	const { projectId, resourceTitle } = await setupProject(page, stamp);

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
		'确定性假 Runtime',
	);
	await page.reload();
	await expect(page.getByTestId('learning-book-content')).toContainText(
		'确定性假 Runtime',
	);

	// 390px 下不出现页面级横向溢出。
	await page.setViewportSize({ width: 390, height: 844 });
	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth - window.innerWidth,
	);
	expect(overflow).toBeLessThanOrEqual(1);
});
