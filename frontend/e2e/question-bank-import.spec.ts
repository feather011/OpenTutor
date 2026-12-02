import fs from 'node:fs';
import path from 'node:path';

import { type Page, expect, test } from '@playwright/test';

import { cleanupTestData } from './test-data';

/**
 * 阶段 2 第二批：CSV 批量导入与知识点关联的浏览器验收。
 *
 * 选择器约定见 `openspec/changes/question-bank-import-and-knowledge/design.md` D6。
 */

const DEMO = { username: 'demo', password: 'dev-password' } as const;
const FIXTURE = path.resolve('e2e/fixtures/question-import-mixed.csv');

const createdProjects: string[] = [];
const createdChapters: string[] = [];
const createdNodes: string[] = [];

test.afterEach(async () => {
	await cleanupTestData(DEMO, {
		projectIds: createdProjects.splice(0),
		chapterIds: createdChapters.splice(0),
		knowledgeNodeIds: createdNodes.splice(0),
	});
});

test.describe('阶段 2 题库导入与知识点关联', () => {
	async function login(page: Page): Promise<void> {
		await page.goto('/login');
		await page.locator('#username').fill(DEMO.username);
		await page.locator('#password').fill(DEMO.password);
		await page.getByRole('button', { name: '登录' }).click();
		await expect(page).toHaveURL(/\/$/);
	}

	async function createProject(page: Page, name: string): Promise<string> {
		const response = await page.request.post('/api/projects', {
			data: { name },
		});
		expect(response.status()).toBe(201);
		const id = ((await response.json()) as { id: string }).id;
		createdProjects.push(id);
		return id;
	}

	async function createNode(
		page: Page,
		projectId: string,
		title: string,
	): Promise<{ chapterId: string; nodeId: string }> {
		const chapter = await page.request.post('/api/knowledge/chapters', {
			data: { projectId, title: `${title} 章节` },
		});
		expect(chapter.status()).toBe(201);
		const chapterId = ((await chapter.json()) as { id: string }).id;
		createdChapters.push(chapterId);
		const node = await page.request.post('/api/knowledge/nodes', {
			data: { chapterId, title },
		});
		expect(node.status()).toBe(201);
		const nodeId = ((await node.json()) as { id: string }).id;
		createdNodes.push(nodeId);
		return { chapterId, nodeId };
	}

	async function importPreview(page: Page, projectId: string) {
		await page.goto(`/question-bank?projectId=${projectId}&view=manage`);
		await page.getByTestId('import-open').click();
		await page.getByTestId('import-file').setInputFiles(FIXTURE);
		const preview = await page.request.post(
			`/api/question-bank/imports/preview?projectId=${projectId}`,
			{
				headers: { 'content-type': 'text/csv; charset=utf-8' },
				data: fs.readFileSync(FIXTURE),
			},
		);
		expect(preview.status()).toBe(200);
		return (await preview.json()) as {
			total: number;
			importable: number;
			duplicate: number;
			invalid: number;
		};
	}

	test('混合 CSV 导入、重复导入、知识点关联与删节点保留题目', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E 导入 ${Date.now()}`);
		const otherProject = await createProject(page, `E2E 别的项目 ${Date.now()}`);
		const { nodeId } = await createNode(page, projectId, '光合作用');
		const { nodeId: foreignNode } = await createNode(page, otherProject, '别项目知识点');

		// 预览：1 可导入、1 重复、2 错误，且不写库。
		const bankBefore = await page.request.get(`/api/question-bank/items?projectId=${projectId}`);
		expect(((await bankBefore.json()) as { items: unknown[] }).items).toHaveLength(0);
		const preview = await importPreview(page, projectId);
		expect(preview).toMatchObject({
			total: 4,
			importable: 1,
			duplicate: 1,
			invalid: 2,
		});
		await expect(page.getByTestId('import-preview-summary')).toContainText('可导入 1');
		await expect(page.getByTestId('import-row')).toHaveCount(4);
		// 预览零写入：题库行数不变。
		const bankAfterPreview = await page.request.get(
			`/api/question-bank/items?projectId=${projectId}`,
		);
		expect(((await bankAfterPreview.json()) as { items: unknown[] }).items).toHaveLength(0);

		// 确认导入：只保存有效行。
		await page.getByTestId('import-confirm').click();
		await expect(page.getByTestId('import-result')).toContainText('已导入 1 题');
		const items = await page.request.get(`/api/question-bank/items?projectId=${projectId}`);
		expect(((await items.json()) as { items: unknown[] }).items).toHaveLength(1);

		// 重复文件：预览里没有可导入项，确认按钮禁用；API 直接提交返回 0 新增。
		await page.getByTestId('import-open').click();
		await page.getByTestId('import-file').setInputFiles(FIXTURE);
		await expect(page.getByTestId('import-preview-summary')).toContainText('可导入 0');
		await expect(page.getByTestId('import-confirm')).toBeDisabled();
		const repeated = await page.request.post(`/api/question-bank/imports?projectId=${projectId}`, {
			headers: { 'content-type': 'text/csv; charset=utf-8' },
			data: fs.readFileSync(FIXTURE),
		});
		expect([200, 201]).toContain(repeated.status());
		expect(((await repeated.json()) as { imported: number }).imported).toBe(0);
		const bankAfterRepeat = await page.request.get(
			`/api/question-bank/items?projectId=${projectId}`,
		);
		expect(((await bankAfterRepeat.json()) as { items: unknown[] }).items).toHaveLength(1);

		// 知识点关联与筛选。
		await page.reload();
		await page.getByLabel('关联知识点').selectOption({ label: '光合作用' });
		await page.getByTestId('node-save').click();
		await page.getByLabel('按知识点筛选').selectOption({ label: '光合作用' });
		await expect(page.getByTestId('question-bank-item')).toHaveCount(1);

		// 跨项目节点被拒绝。
		const [item] = (
			(await (
				await page.request.get(`/api/question-bank/items?projectId=${projectId}`)
			).json()) as { items: { id: string }[] }
		).items;
		const cross = await page.request.put(`/api/question-bank/items/${item.id}/nodes`, {
			data: { knowledgeNodeIds: [foreignNode] },
		});
		expect(cross.status()).toBe(404);

		// 删知识点后题目仍保留，关联消失。
		await page.goto(`/question-bank?projectId=${projectId}&view=manage`);
		await page.request.delete(`/api/knowledge/nodes/${nodeId}`);
		await page.reload();
		await expect(page.getByTestId('question-bank-item')).toHaveCount(1);
		const afterNodeDelete = await page.request.get(`/api/question-bank/items/${item.id}`);
		expect(
			((await afterNodeDelete.json()) as { knowledgeNodeIds: string[] }).knowledgeNodeIds,
		).toEqual([]);

		// 导入题可复练；首次提交前隐藏答案，界面如实说明无原始错答。
		await page.getByTestId('question-bank-item').getByRole('link', { name: '去复练' }).click();
		await expect(page.getByTestId('imported-origin')).toContainText('导入题');
		await expect(page.getByTestId('practice-original')).toHaveCount(0);
		await expect(page.getByTestId('practice-explanation')).toHaveCount(0);
		await page.getByRole('radio').nth(0).check();
		await page.getByTestId('practice-submit').click();
		await expect(page.getByTestId('practice-attempt')).toHaveCount(1);
		await expect(page.getByTestId('practice-explanation')).toBeVisible();

		await page.reload();
		await expect(page.getByTestId('practice-attempt')).toHaveCount(1);
		await expect(page.getByTestId('imported-origin')).toBeVisible();
	});

	test('切换项目会丢弃旧预览，不会把旧 CSV 提交到新项目', async ({ page }) => {
		await login(page);
		const first = `E2E 预览项目 ${Date.now()}`;
		const second = `E2E 另一项目 ${Date.now()}`;
		const firstId = await createProject(page, first);
		await createProject(page, second);

		await page.goto(`/question-bank?projectId=${firstId}&view=manage`);
		await page.getByTestId('import-open').click();
		await page.getByTestId('import-file').setInputFiles(FIXTURE);
		await expect(page.getByTestId('import-preview-summary')).toContainText('可导入 1');

		await page.getByLabel('按项目筛选').selectOption({ label: second });
		await expect(page.getByTestId('import-preview-summary')).toHaveCount(0);
		await expect(page.getByTestId('import-confirm')).toHaveCount(0);

		const bank = await page.request.get(`/api/question-bank/items?projectId=${firstId}`);
		expect(((await bank.json()) as { items: unknown[] }).items).toHaveLength(0);
	});

	test('已收藏的错题参与导入去重：相同内容零新增', async ({ page }) => {
		await login(page);
		const projectId = await createProject(page, `E2E 导入去重 ${Date.now()}`);
		const assessment = await page.request.post('/api/assessments', {
			data: {
				projectId,
				title: '导入去重来源',
				questions: [
					{
						kind: 'single-choice',
						prompt: '光合作用的主要场所是哪里？',
						options: ['叶绿体', '线粒体', '细胞核'],
						correctIndex: 0,
						points: 1,
					},
				],
			},
		});
		expect(assessment.status()).toBe(201);
		const assessmentId = ((await assessment.json()) as { id: string }).id;
		const detail = await page.request.get(`/api/assessments/${assessmentId}`);
		const questionId = ((await detail.json()) as { questions: { id: string }[] }).questions[0].id;
		const submitted = await page.request.post(`/api/assessments/${assessmentId}/submit`, {
			data: { answers: [{ questionId, selectedIndex: 1 }] },
		});
		expect(submitted.status()).toBe(200);
		const collected = await page.request.post('/api/question-bank/items', {
			data: { assessmentId, questionId },
		});
		expect(collected.status()).toBe(201);

		const preview = await page.request.post(
			`/api/question-bank/imports/preview?projectId=${projectId}`,
			{
				headers: { 'content-type': 'text/csv; charset=utf-8' },
				data: fs.readFileSync(FIXTURE),
			},
		);
		expect(preview.status()).toBe(200);
		expect((await preview.json()) as Record<string, unknown>).toMatchObject({
			importable: 0,
			duplicate: 2,
			invalid: 2,
		});
		const confirmed = await page.request.post(`/api/question-bank/imports?projectId=${projectId}`, {
			headers: { 'content-type': 'text/csv; charset=utf-8' },
			data: fs.readFileSync(FIXTURE),
		});
		expect([200, 201]).toContain(confirmed.status());
		expect(((await confirmed.json()) as { imported: number }).imported).toBe(0);
		const bank = await page.request.get(`/api/question-bank/items?projectId=${projectId}`);
		expect(((await bank.json()) as { items: unknown[] }).items).toHaveLength(1);
	});
});
