import { type Page, expect, request as playwrightRequest, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

/**
 * 阶段 2 题库与复习的浏览器验收脚本。
 *
 * 选择器与路由见 `openspec/changes/question-bank-and-review/design.md` D6/D7。
 * 需要后端以 `OT_MENTOR_FAKE_RUNTIME=true` 启动（出题步骤使用确定性假运行时）。
 *
 * 覆盖：结果页收藏错题（重复只留一条）→ 题库页加入待复习与改期 → 学习计划中出现并可打开 →
 * 复练两次并对比尝试/解析/原文 → 移出资料后原文失效 → 刷新后状态恢复 → 跨账号/跨项目隔离。
 */

const DEMO = { username: 'demo', password: 'dev-password' } as const;
const BOB = { username: 'bob', password: 'bob-password' } as const;

function localToday(): string {
	const now = new Date();
	return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
		now.getDate(),
	).padStart(2, '0')}`;
}

const createdProjects: string[] = [];
const createdResources: string[] = [];
const createdAssessments: string[] = [];
const createdSessions: string[] = [];
const createdCredentials: string[] = [];

test.afterEach(async () => {
	await cleanupTestData(DEMO, {
		projectIds: createdProjects.splice(0),
		resourceIds: createdResources.splice(0),
		assessmentIds: createdAssessments.splice(0),
		mentorSessionIds: createdSessions.splice(0),
		mentorCredentialIds: createdCredentials.splice(0),
	});
});

test.describe('阶段 2 题库与复习', () => {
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
		const project = (await response.json()) as { id: string };
		createdProjects.push(project.id);
		return project.id;
	}

	async function importNote(page: Page, projectId: string): Promise<string> {
		const text = [
			'光合作用把光能转化为化学能。',
			'叶绿体是光合作用的主要场所，含有叶绿素。',
			'光反应产生 ATP 和 NADPH，暗反应固定二氧化碳。',
			'温度过高会使酶失活，从而降低光合速率。',
		].join('\n\n');
		const response = await page.request.post(
			`/api/resources/import?filename=photosynthesis.md&projectId=${projectId}`,
			{
				headers: { 'content-type': 'application/octet-stream' },
				data: Buffer.from(text, 'utf-8'),
			},
		);
		expect(response.status()).toBe(201);
		const resourceId = ((await response.json()) as { id: string }).id;
		createdResources.push(resourceId);
		return resourceId;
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

	/** 用 Fake Runtime 生成并确认一份带原文依据的评估。 */
	async function createGradedAssessment(
		page: Page,
		projectId: string,
		resourceId: string,
	): Promise<{ assessmentId: string; questions: { id: string; options: string[]; correctIndex: number }[] }> {
		await saveCredential(page);
		const sessionResponse = await page.request.post('/api/mentor/sessions', {
			data: { projectId },
		});
		expect(sessionResponse.status()).toBe(201);
		const sessionId = ((await sessionResponse.json()) as { id: string }).id;
		createdSessions.push(sessionId);

		const select = await page.request.put(`/api/mentor/sessions/${sessionId}/resources`, {
			data: { resourceIds: [resourceId] },
		});
		expect(select.status()).toBe(200);

		const draftResponse = await page.request.post(
			`/api/mentor/sessions/${sessionId}/exercise-drafts`,
		);
		expect(draftResponse.status()).toBe(201);
		const draft = (await draftResponse.json()) as {
			id: string;
			questions: { correctIndex: number; options: string[] }[];
		};
		const confirmed = await page.request.post(
			`/api/mentor/exercise-drafts/${draft.id}/confirm`,
		);
		expect(confirmed.status()).toBe(200);
		const assessmentId = ((await confirmed.json()) as { assessmentId: string }).assessmentId;
		createdAssessments.push(assessmentId);

		const detail = await page.request.get(`/api/assessments/${assessmentId}`);
		const body = (await detail.json()) as {
			questions: { id: string; options: string[]; correctIndex?: number }[];
		};
		const generated = draft.questions;
		return {
			assessmentId,
			questions: body.questions.map((question, index) => ({
				id: question.id,
				options: question.options,
				correctIndex: generated[index].correctIndex,
			})),
		};
	}

	/** 第一题答对、第二题答错，形成一份可收藏的错题结果。 */
	async function submitOneWrong(
		page: Page,
		assessmentId: string,
		questions: { id: string; options: string[]; correctIndex: number }[],
	): Promise<void> {
		const answers = questions.map((question, index) => ({
			questionId: question.id,
			selectedIndex:
				index === 0
					? question.correctIndex
					: (question.correctIndex + 1) % question.options.length,
		}));
		const response = await page.request.post(`/api/assessments/${assessmentId}/submit`, {
			data: { answers },
		});
		expect(response.status()).toBe(200);
	}

	async function bankItems(page: Page, projectId: string): Promise<{ id: string }[]> {
		const response = await page.request.get(
			`/api/question-bank/items?projectId=${projectId}`,
		);
		expect(response.status()).toBe(200);
		return ((await response.json()) as { items: { id: string }[] }).items;
	}

	test('错误题收藏两次只留一条，并在题库与计划中完成复习闭环', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E 题库 ${Date.now()}`);
		const resourceId = await importNote(page, projectId);
		const { assessmentId, questions } = await createGradedAssessment(
			page,
			projectId,
			resourceId,
		);
		await submitOneWrong(page, assessmentId, questions);

		// 结果页：只有错题出现再练/复习入口；再练先收藏再进入题库条目。
		await page.goto(`/assessments/${assessmentId}`);
		await expect(page.getByTestId('assessment-result')).toBeVisible();
		await expect(page.getByTestId('repractice-question-1')).toHaveCount(0);
		await page.getByTestId('repractice-question-2').click();
		await expect(page).toHaveURL(/\/question-bank\//);
		await expect.poll(async () => (await bankItems(page, projectId)).length).toBe(1);
		const [item] = await bankItems(page, projectId);
		// 重开结果页时收藏状态来自服务端，可再次复练。
		await page.goto(`/assessments/${assessmentId}`);
		await expect(page.getByTestId('repractice-question-2')).toBeVisible();
		await expect(page.getByText(/已进入错题记录/)).toBeVisible();

		// 重复收藏用 API 验证返回同一 id。
		const duplicateFavorite = await page.request.post('/api/question-bank/items', {
			data: { assessmentId, questionId: questions[1].id },
		});
		expect(duplicateFavorite.status()).toBe(200);
		expect(((await duplicateFavorite.json()) as { id: string }).id).toBe(item.id);

		// 基线必须在加入复习之前取。
		const reviewDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
			.toISOString()
			.slice(0, 10);
		const planBefore = await page.request.get(
			`/api/plan?from=${reviewDate}&to=${reviewDate}`,
		);
		const summaryBefore = ((await planBefore.json()) as { summary: unknown }).summary;

		// 题库页：加入待复习一次；重复加入用 API 验证同一 id 且不改日期。
		await page.goto(`/question-bank?projectId=${projectId}&view=manage`);
		await expect(page.getByTestId('question-bank-item')).toHaveCount(1);
		await page.getByTestId('review-add').click();
		const duplicateReview = await page.request.post('/api/review-items', {
			data: { bankItemId: item.id },
		});
		expect([200, 201]).toContain(duplicateReview.status());
		const review = (await duplicateReview.json()) as { id: string };
		const repeatedReview = await page.request.post('/api/review-items', {
			data: { bankItemId: item.id },
		});
		expect(repeatedReview.status()).toBe(200);
		expect(((await repeatedReview.json()) as { id: string }).id).toBe(review.id);

		await page.getByLabel('复习日期').fill(reviewDate);
		await page.getByTestId('review-date-save').click();

		// 计划页：条目出现在对应日期，任务摘要与加入前一致，可打开复练。
		await page.goto(`/plan?date=${reviewDate}`);
		await expect(page.getByTestId('plan-review-entry')).toHaveCount(1);
		await page.getByTestId('plan-review-entry').getByRole('link', { name: '复练' }).click();
		await expect(page).toHaveURL(new RegExp(`/question-bank/${item.id}`));
		const planAfter = await page.request.get(
			`/api/plan?from=${reviewDate}&to=${reviewDate}`,
		);
		const summaryAfter = ((await planAfter.json()) as { summary: unknown }).summary;
		expect(summaryAfter).toEqual(summaryBefore);

		// 首次提交前只显示题干与选项；来源评估链接不能提前暴露答案。
		await expect(page.getByTestId('practice-explanation')).toHaveCount(0);
		await expect(page.getByTestId('practice-source')).toHaveCount(0);
		await expect(page.getByTestId('item-source-assessment')).toContainText(
			'首次复练提交后可查看评估结果',
		);
		await expect(page.getByRole('link', { name: '查看来源评估结果' })).toHaveCount(0);
		await expect(page.getByTestId('item-knowledge-status')).toContainText('未关联知识点');

		// 复练两次：从夹具的正确答案推导错选与对选，并断言先错后对。
		const practiceCorrect = questions[1].correctIndex;
		const practiceWrong = (practiceCorrect + 1) % questions[1].options.length;
		await page.getByRole('radio').nth(practiceWrong).check();
		await page.getByTestId('practice-submit').click();
		await expect(page.getByTestId('practice-attempt')).toHaveCount(1);
		await expect(page.getByTestId('practice-explanation')).toBeVisible();
		await expect(page.getByTestId('practice-source').first()).toBeVisible();
		await expect(page.getByRole('link', { name: '查看来源评估结果' })).toHaveAttribute(
			'href',
			`/assessments/${assessmentId}`,
		);

		// 关联知识点后可见；节点接口失败时明确显示不可用，不回退成“未关联”。
		const chapter = await page.request.post('/api/knowledge/chapters', {
			data: { projectId, title: `E2E 题库章节 ${Date.now()}` },
		});
		expect(chapter.status()).toBe(201);
		const node = await page.request.post('/api/knowledge/nodes', {
			data: { chapterId: ((await chapter.json()) as { id: string }).id, title: 'E2E 题库节点' },
		});
		expect(node.status()).toBe(201);
		const nodeId = ((await node.json()) as { id: string }).id;
		const linked = await page.request.put(`/api/question-bank/items/${item.id}/nodes`, {
			data: { knowledgeNodeIds: [nodeId] },
		});
		expect(linked.status()).toBe(200);
		await page.reload();
		await expect(page.getByTestId('item-knowledge-status')).toContainText('E2E 题库节点');
		await page.route('**/api/knowledge/nodes*', (route) =>
			route.fulfill({ status: 500, body: 'nodes unavailable' }),
		);
		await page.reload();
		await expect(page.getByTestId('item-knowledge-status')).toContainText(
			'知识点状态暂不可用',
		);
		await expect(page.getByTestId('item-knowledge-status')).not.toContainText('未关联');
		await page.unroute('**/api/knowledge/nodes*');

		const afterWrong = await page.request.get(`/api/question-bank/items/${item.id}`);
		const afterWrongBody = (await afterWrong.json()) as {
			originalSelectedIndex: number;
			originalAnsweredAt: string;
			attempts: { selectedIndex: number; isCorrect: boolean }[];
		};
		expect(afterWrongBody.attempts).toHaveLength(1);
		expect(afterWrongBody.attempts[0]).toMatchObject({
			selectedIndex: practiceWrong,
			isCorrect: false,
		});
		expect(afterWrongBody.originalSelectedIndex).toBe(practiceWrong);

		await page.getByRole('radio').nth(practiceCorrect).check();
		await page.getByTestId('practice-submit').click();
		await expect(page.getByTestId('practice-attempt')).toHaveCount(2);
		await expect(page.getByTestId('practice-original')).toContainText('原始错答');
		const afterCorrect = await page.request.get(`/api/question-bank/items/${item.id}`);
		const afterCorrectBody = (await afterCorrect.json()) as {
			attempts: { isCorrect: boolean }[];
		};
		expect(afterCorrectBody.attempts.map((attempt) => attempt.isCorrect)).toEqual([
			false,
			true,
		]);

		// 刷新后仍在。
		await page.reload();
		await expect(page.getByTestId('practice-attempt')).toHaveCount(2);
		await expect(page.getByTestId('practice-explanation')).toBeVisible();

		// 原文移出项目后只剩失效标记，解析与尝试保留。
		await page.request.patch(`/api/resources/${resourceId}`, {
			data: { projectIds: [] },
		});
		await page.reload();
		await expect(page.getByTestId('practice-attempt')).toHaveCount(2);
		await expect(page.getByTestId('practice-explanation')).toBeVisible();
		await expect(page.getByText(/来源已失效/).first()).toBeVisible();

		// 来源评估删除后仍保留题目快照，并明确不再有来源评估链接。
		const deletedAssessment = await page.request.delete(`/api/assessments/${assessmentId}`);
		expect(deletedAssessment.status()).toBe(204);
		await page.reload();
		await expect(page.getByTestId('item-source-assessment')).toContainText(
			'来源评估已删除，题目快照仍保留',
		);
		await expect(page.getByRole('link', { name: '查看来源评估结果' })).toHaveCount(0);
	});

	test('跨项目与跨账号都拿不到题库数据', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E 题库隔离 ${Date.now()}`);
		const otherProject = await createProject(page, `E2E 另一个项目 ${Date.now()}`);
		const resourceId = await importNote(page, projectId);
		const { assessmentId, questions } = await createGradedAssessment(
			page,
			projectId,
			resourceId,
		);
		await submitOneWrong(page, assessmentId, questions);
		await page.goto(`/assessments/${assessmentId}`);
		await page.getByTestId('repractice-question-2').click();
		await expect(page).toHaveURL(/\/question-bank\//);
		await expect.poll(async () => (await bankItems(page, projectId)).length).toBe(1);
		const [item] = await bankItems(page, projectId);

		// 同一账号的另一个项目：列表为空，不含该项目之外的条目。
		const otherList = await page.request.get(
			`/api/question-bank/items?projectId=${otherProject}`,
		);
		expect(otherList.status()).toBe(200);
		expect(((await otherList.json()) as { items: unknown[] }).items).toHaveLength(0);

		// 另一个账号直接按 id 访问：404，且不泄露标题。
		const bobContext = await playwrightRequest.newContext({
			baseURL: process.env.OT_E2E_BASE_URL ?? 'http://127.0.0.1:5180',
		});
		try {
			const loginBob = await bobContext.post('/api/auth/login', { data: BOB });
			expect(loginBob.ok()).toBe(true);
			const foreign = await bobContext.get(`/api/question-bank/items/${item.id}`);
			expect(foreign.status()).toBe(404);
			expect(await foreign.text()).not.toContain('光合作用');
		} finally {
			await bobContext.dispose();
		}
	});
	test('结果页加入复习使用本地今天，并可再练一次', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E 结果复习 ${Date.now()}`);
		const resourceId = await importNote(page, projectId);
		const { assessmentId, questions } = await createGradedAssessment(
			page,
			projectId,
			resourceId,
		);
		await submitOneWrong(page, assessmentId, questions);

		await page.goto(`/assessments/${assessmentId}`);
		await page.getByTestId('add-review-question-2').click();
		const scheduled = page.getByRole('link', { name: /已加入复习/ });
		await expect(scheduled).toContainText(localToday());
		await expect(scheduled).toHaveAttribute('href', '/question-bank');

		const items = await bankItems(page, projectId);
		const detail = await page.request.get(`/api/question-bank/items/${items[0]?.id}`);
		const body = (await detail.json()) as { review?: { plannedDate: string } };
		expect(body.review?.plannedDate).toBe(localToday());

		await page.getByTestId('repractice-question-2').click();
		await expect(page).toHaveURL(new RegExp(`/question-bank/${items[0]?.id}`));
	});

});
