/**
 * `learning.ts` 的数据源分派测试。
 *
 * 三种模式都要覆盖，并且重点盯住两条硬规则：
 *
 * - **API 模式绝不回落 Mock**：没有 API 实现的领域必须显式抛
 *   `ApiNotImplementedError`，而不是悄悄返回演示数据；
 * - **两种实现同形**：Mock 与 API 返回同一种 `LearningProject`，
 *   换数据源不改变"取不到就是 null / undefined"这类既有语义。
 */

import { describe, expect, it } from 'vitest';

import { DATA_DOMAINS, type DataDomain } from './source';
import {
	activityPayload,
	assessmentDetailPayload,
	assessmentPayload,
	assessmentResultPayload,
	chapterPayload,
	draftPayload,
	installFetch,
	jsonResponse,
	knowledgeNodePayload,
	loadLearning,
	patchPayload,
	projectPayload,
	taskPayload,
} from './test-support';
import { NO_EVIDENCE_SUMMARY } from '@/domain/project-rules';

type LearningModule = typeof import('./learning');

/** 演示数据集里的项目 id（见 `src/mock/learning-data.ts`）。 */
const MOCK_PROJECT_IDS = [
	'p-linear-algebra',
	'p-ml-basics',
	'p-tsdb',
	'p-academic-writing',
	'p-k8s-ops',
];

/**
 * 演示数据集按**统一排序规则**排出来的顺序。
 *
 * 规则（`@/domain/project-rules`）：创建时间倒序；创建时间相同时按 id 升序。
 * 演示数据集的时间分别是 2026-10-20 / 10-02 / 09-14 / 08-05 / 05-11，
 * 因此顺序与数据集的书写顺序不同——这正是"排序规则统一"要钉住的地方。
 */
const MOCK_PROJECT_IDS_SORTED = [
	'p-tsdb',
	'p-ml-basics',
	'p-linear-algebra',
	'p-academic-writing',
	'p-k8s-ops',
];

/**
 * 每个导出函数属于哪个领域。
 *
 * `learning.ts` 里的领域名是 28 处**手写字面量**（`'resources'`、`'knowledge'`…）。
 * 只要有一处写错（例如把 `listKnowledgeNodesByResource` 归到 `'resources'`），
 * 在 hybrid 模式下就会表现为"配置里明明给 knowledge 开了 API，它却报没实现"，
 * 而且不会崩、很难查。
 *
 * 因此这里把映射**写死成一张表**：领域归属写错时，断言会直接指出是哪个函数。
 */
interface ExportCase {
	/** 导出函数名。 */
	name: string;
	/** 该导出所属的领域。 */
	domain: DataDomain;
	/** 调用该导出（api 模式下会抛错，入参只需合法到不会自己先崩）。 */
	call: (learning: LearningModule) => Promise<unknown>;
}

/**
 * 不参与"领域分派"的导出。
 *
 * 这些导出**不是**取数函数：错误类（`ApiNotImplementedError` /
 * `ApiRequestError`）与错误提示解析（`describeApiError`）是给上层用的工具，
 * 不属于任何数据领域，因此不进分派清单。
 */
const NON_DISPATCH_EXPORTS: ReadonlySet<string> = new Set([
	'ApiNotImplementedError',
	'ApiRequestError',
	'describeApiError',
]);

/** 已经有后端接口的领域：api 模式下走真实 HTTP。 */
const API_EXPORTS: ReadonlyArray<readonly [string, (m: LearningModule) => Promise<unknown>]> = [
	['listProjects', (m) => m.listProjects()],
	['getProject', (m) => m.getProject('p-1')],
	['listProjectsByStatus', (m) => m.listProjectsByStatus('active')],
	['createProject', (m) => m.createProject(draftPayload())],
	['updateProject', (m) => m.updateProject('p-1', patchPayload())],
	['deleteProject', (m) => m.deleteProject('p-1')],
	['listResources', (m) => m.listResources()],
	['getResource', (m) => m.getResource('r-1')],
	['importResourceFile', (m) => m.importResourceFile(new File(['notes'], 'notes.txt'))],
	['downloadResourceFile', (m) => m.downloadResourceFile('r-1')],
	['listResourcesByProject', (m) => m.listResourcesByProject('p-1')],
	['createResource', (m) => m.createResource({ title: '新资源' })],
	['updateResource', (m) => m.updateResource('r-1', { title: '改名' })],
	['deleteResource', (m) => m.deleteResource('r-1')],
	[
		'createWebPreview',
		(m) => m.createWebPreview({ url: 'https://example.org/article' }),
	],
	['listWebPreviews', (m) => m.listWebPreviews()],
	['getWebPreview', (m) => m.getWebPreview('c-1')],
	['confirmWebPreview', (m) => m.confirmWebPreview('c-1')],
	['cancelWebPreview', (m) => m.cancelWebPreview('c-1')],
	['listTasks', (m) => m.listTasks()],
	['getTask', (m) => m.getTask('t-01')],
	['listTasksByProject', (m) => m.listTasksByProject('p-1')],
	['listPendingTasks', (m) => m.listPendingTasks()],
	['createTask', (m) => m.createTask({ projectId: 'p-1', title: '新任务' })],
	['updateTask', (m) => m.updateTask('t-01', { title: '改名' })],
	['deleteTask', (m) => m.deleteTask('t-01')],
	['setTaskStatus', (m) => m.setTaskStatus('t-01', 'done')],
	['completeTask', (m) => m.completeTask('t-01')],
	['listChapters', (m) => m.listChapters()],
	['getChapter', (m) => m.getChapter('ch-1')],
	['createChapter', (m) => m.createChapter({ projectId: 'p-1', title: '新章节' })],
	['updateChapter', (m) => m.updateChapter('ch-1', { title: '改名' })],
	['deleteChapter', (m) => m.deleteChapter('ch-1')],
	['listKnowledgeNodes', (m) => m.listKnowledgeNodes()],
	['getKnowledgeNode', (m) => m.getKnowledgeNode('n-1')],
	['listKnowledgeNodesByProject', (m) => m.listKnowledgeNodesByProject('p-1')],
	['listKnowledgeNodesByResource', (m) => m.listKnowledgeNodesByResource('r-1')],
	['createKnowledgeNode', (m) => m.createKnowledgeNode({ chapterId: 'ch-1', title: '新节点' })],
	['updateKnowledgeNode', (m) => m.updateKnowledgeNode('n-1', { title: '改名' })],
	['deleteKnowledgeNode', (m) => m.deleteKnowledgeNode('n-1')],
	['listAssessments', (m) => m.listAssessments()],
	['listAssessmentsByProject', (m) => m.listAssessmentsByProject('p-1')],
	['getAssessmentDetail', (m) => m.getAssessmentDetail('a-1')],
	[
		'createAssessment',
		(m) => m.createAssessment({ projectId: 'p-1', title: '自测', questions: [] }),
	],
	['updateAssessment', (m) => m.updateAssessment('a-1', { title: '改名' })],
	['deleteAssessment', (m) => m.deleteAssessment('a-1')],
	['submitAssessment', (m) => m.submitAssessment('a-1', [{ questionId: 'q-1', selectedIndex: 0 }])],
	['getAssessmentResult', (m) => m.getAssessmentResult('a-1')],
	['listActivities', (m) => m.listActivities()],
	['listActivitiesByProject', (m) => m.listActivitiesByProject('p-1')],
	['listPlan', (m) => m.listPlan({ from: '2026-11-16', to: '2026-11-22' })],
	['scheduleTask', (m) => m.scheduleTask('t-01', '2026-11-20')],
	['movePlanEntry', (m) => m.movePlanEntry('pe-1', '2026-11-21')],
	['unschedulePlanEntry', (m) => m.unschedulePlanEntry('pe-1')],
	['listMentorSessions', (m) => m.listMentorSessions()],
	['createMentorSession', (m) => m.createMentorSession('p-1')],
	['getMentorSession', (m) => m.getMentorSession('s-1')],
	['listMentorMessages', (m) => m.listMentorMessages('s-1')],
	['setMentorSessionResources', (m) => m.setMentorSessionResources('s-01', [])],
	['getResourceSegment', (m) => m.getResourceSegment('r-linalg-notes', 'p0', 'p-linear-algebra')],
	['getResourceText', (m) => m.getResourceText('r-linalg-notes', 'p-linear-algebra')],
	['generateMentorExerciseDraft', (m) => m.generateMentorExerciseDraft('s-01')],
	['getMentorExerciseDraft', (m) => m.getMentorExerciseDraft('d-seed')],
	['confirmMentorExerciseDraft', (m) => m.confirmMentorExerciseDraft('d-seed')],
	['collectQuestion', (m) => m.collectQuestion('missing', 'missing')],
	['listQuestionBankItems', (m) => m.listQuestionBankItems()],
	[
		'previewQuestionBankImport',
		(m) =>
			m.previewQuestionBankImport(
				'p-1',
				new Blob(['prompt,options,correct_index,explanation\n导入题,甲|乙,0,\n']),
			),
	],
	[
		'confirmQuestionBankImport',
		(m) =>
			m.confirmQuestionBankImport(
				'p-1',
				new Blob(['prompt,options,correct_index,explanation\n导入题,甲|乙,0,\n']),
			),
	],
	['setQuestionBankItemNodes', (m) => m.setQuestionBankItemNodes('missing', [])],
	['getQuestionBankItem', (m) => m.getQuestionBankItem('missing')],
	['submitPracticeAttempt', (m) => m.submitPracticeAttempt('missing', 0)],
	['addReviewItem', (m) => m.addReviewItem('missing')],
	['rescheduleReviewItem', (m) => m.rescheduleReviewItem('missing', '2026-11-20')],
	['archiveMentorSession', (m) => m.archiveMentorSession('s-1')],
	['restoreMentorSession', (m) => m.restoreMentorSession('s-1')],
	['deleteMentorSession', (m) => m.deleteMentorSession('s-1')],
	['interruptMentorSession', (m) => m.interruptMentorSession('s-1')],
	['listMentorCredentials', (m) => m.listMentorCredentials()],
	[
		'createMentorCredential',
		(m) => m.createMentorCredential({ type: 'fake_credential' }, 'fake-model'),
	],
	[
		'updateMentorCredential',
		(m) => m.updateMentorCredential('c-1', { type: 'fake_credential' }, 'fake-model'),
	],
	['activateMentorCredential', (m) => m.activateMentorCredential('c-1')],
	[
		'testMentorCredential',
		(m) => m.testMentorCredential({ type: 'fake_credential' }, 'fake-model'),
	],
	['deleteMentorCredential', (m) => m.deleteMentorCredential('c-1')],
	['listMentorProviders', (m) => m.listMentorProviders()],

	['listMentorModels', (m) => m.listMentorModels('fake_credential')],
	['startQuickPractice', (m) => m.startQuickPractice('r-1', 'p-1', 'req-1')],
];

/** Streaming functions are dispatched too, but calling them returns a generator. */
const STREAM_EXPORTS = ['streamMentorMessage', 'retryMentorMessage'] as const;

/** 尚无后端接口的领域：api 模式下必须显式抛错。 */
const NON_API_EXPORTS: ReadonlyArray<ExportCase> = [
	{
		name: 'listExperiments',
		domain: 'experiments',
		call: (m) => m.listExperiments(),
	},
	{
		name: 'getExperiment',
		domain: 'experiments',
		call: (m) => m.getExperiment('e-01'),
	},
	{
		name: 'getLearnerProfile',
		domain: 'profile',
		call: (m) => m.getLearnerProfile(),
	},
];

/* ------------------------------ mock 模式 ------------------------------ */

describe('mock 模式', () => {
	it('导师发送和重试不生成模拟回答，提示连接真实模型', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });
		await expect(learning.streamMentorMessage('s-1', '你好').next()).rejects.toMatchObject({ code: 'mentor_real_model_required' });
		await expect(learning.retryMentorMessage('s-1', 'm-1').next()).rejects.toMatchObject({ code: 'mentor_real_model_required' });
	});
	it('返回演示项目，且不发任何网络请求', async () => {
		const fetchStub = installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const projects = await learning.listProjects();

		expect(projects).toHaveLength(5);
		expect(projects.map((project) => project.id)).toEqual(MOCK_PROJECT_IDS_SORTED);
		expect(fetchStub.calls).toHaveLength(0);
	});

	it('每个演示项目都带 relationsAvailability 五类，且都是 available', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const projects = await learning.listProjects();

		for (const project of projects) {
			expect(Object.keys(project.relationsAvailability).sort()).toEqual([
				'assessmentIds',
				'knowledgeNodeIds',
				'mentorSessionIds',
				'resourceIds',
				'taskIds',
			]);
			for (const value of Object.values(project.relationsAvailability)) {
				expect(value).toBe('available');
			}
		}
	});

	it('按状态过滤只返回匹配的项目', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const active = await learning.listProjectsByStatus('active');
		const paused = await learning.listProjectsByStatus('paused');
		const completed = await learning.listProjectsByStatus('completed');

		expect(active.map((project) => project.id)).toEqual([
			'p-tsdb',
			'p-ml-basics',
			'p-linear-algebra',
		]);
		expect(paused.map((project) => project.id)).toEqual(['p-academic-writing']);
		expect(completed.map((project) => project.id)).toEqual(['p-k8s-ops']);
	});

	it('取不到的项目返回 null，更新不存在的项目返回 undefined', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await expect(learning.getProject('p-not-exist')).resolves.toBeNull();
		await expect(learning.updateProject('p-not-exist', patchPayload())).resolves.toBeUndefined();
	});

	it('其它领域同样走演示数据，且不发网络请求', async () => {
		const fetchStub = installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const resources = await learning.listResources();
		const tasks = await learning.listTasks();

		expect(resources.length).toBeGreaterThan(0);
		expect(tasks.length).toBeGreaterThan(0);
		expect(fetchStub.calls).toHaveLength(0);
	});
});

/* ------------------------------ api 模式 ------------------------------ */

describe('api 模式', () => {
	it('学习项目走真实接口，请求不带开发身份头（session 模式）', async () => {
		const fetchStub = installFetch(() => jsonResponse([projectPayload()]));
		const learning = await loadLearning<LearningModule>({ mode: 'api' });

		const projects = await learning.listProjects();

		expect(projects).toHaveLength(1);
		expect(projects[0].id).toBe('p-1');
		expect(fetchStub.calls).toHaveLength(1);
		expect(fetchStub.calls[0].url).toBe('/api/projects');
		expect(fetchStub.calls[0].method).toBe('GET');
		// 默认 session 身份模式：凭据在 Cookie 里，请求头里没有 X-User-ID。
		expect(fetchStub.calls[0].headers['X-User-ID']).toBeUndefined();
	});

	it('按状态过滤带 status 查询参数', async () => {
		const fetchStub = installFetch(() => jsonResponse([]));
		const learning = await loadLearning<LearningModule>({ mode: 'api' });

		await learning.listProjectsByStatus('paused');

		expect(fetchStub.calls[0].url).toBe('/api/projects?status=paused');
	});

	it('取回单个项目时把 id 放进路径', async () => {
		const fetchStub = installFetch(() => jsonResponse(projectPayload({ id: 'p-9' })));
		const learning = await loadLearning<LearningModule>({ mode: 'api' });

		const project = await learning.getProject('p-9');

		expect(project?.id).toBe('p-9');
		expect(fetchStub.calls[0].url).toBe('/api/projects/p-9');
	});

	it('创建项目时请求体不含用户标识', async () => {
		const fetchStub = installFetch(() => jsonResponse(projectPayload(), 201));
		const learning = await loadLearning<LearningModule>({ mode: 'api' });

		await learning.createProject(draftPayload());

		const call = fetchStub.calls[0];
		expect(call.method).toBe('POST');
		expect(call.url).toBe('/api/projects');
		const body = JSON.parse(call.body as string) as Record<string, unknown>;
		expect(Object.keys(body).sort()).toEqual(['description', 'goal', 'name', 'status', 'subject']);
		expect(body).not.toHaveProperty('userId');
		expect(body).not.toHaveProperty('user_id');
	});

	it('更新项目走 PATCH，只提交给定的字段', async () => {
		const fetchStub = installFetch(() => jsonResponse(projectPayload()));
		const learning = await loadLearning<LearningModule>({ mode: 'api' });

		await learning.updateProject('p-1', patchPayload({ name: '新名字' }));

		const call = fetchStub.calls[0];
		expect(call.method).toBe('PATCH');
		expect(call.url).toBe('/api/projects/p-1');
		const body = JSON.parse(call.body as string) as Record<string, unknown>;
		expect(body).toEqual({ name: '新名字' });
	});

	it('尚无 API 实现的领域显式报错，且不发任何请求', async () => {
		const fetchStub = installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'api' });

		await expect(learning.listExperiments()).rejects.toBeInstanceOf(
			learning.ApiNotImplementedError,
		);
		await expect(learning.listExperiments()).rejects.toMatchObject({
			code: 'api_not_implemented',
			domain: 'experiments',
		});
		expect(fetchStub.calls).toHaveLength(0);
	});

	it('后端报错时抛 ApiRequestError，不回落到演示数据', async () => {
		installFetch(() => jsonResponse({ code: 'internal_error', message: '后端炸了' }, 500));
		const learning = await loadLearning<LearningModule>({ mode: 'api' });

		await expect(learning.listProjects()).rejects.toBeInstanceOf(learning.ApiRequestError);
		await expect(learning.listProjects()).rejects.toMatchObject({
			status: 500,
			code: 'internal_error',
			message: '后端炸了',
		});
	});

	it('公共出口导出的 ApiRequestError 与 API 实现是同一个类', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'api' });
		const api = await import('./learning.api');

		expect(learning.ApiRequestError).toBe(api.ApiRequestError);
	});

	it('每一个尚无 API 实现的导出都显式报错，且全程零网络请求', async () => {
		const fetchStub = installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'api' });

		for (const exportCase of NON_API_EXPORTS) {
			await expect(exportCase.call(learning), exportCase.name).rejects.toMatchObject({
				name: 'ApiNotImplementedError',
				code: 'api_not_implemented',
				domain: exportCase.domain,
			});
		}

		expect(fetchStub.calls).toHaveLength(0);
	});

	it('ApiNotImplementedError 的对外契约：错误名、错误码、领域、消息', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'api' });

		const error = await learning.listExperiments().then(
			() => undefined,
			(reason: unknown) => reason,
		);

		expect(error).toBeInstanceOf(Error);
		expect(error).toBeInstanceOf(learning.ApiNotImplementedError);
		expect((error as Error).name).toBe('ApiNotImplementedError');
		expect((error as { code: string }).code).toBe('api_not_implemented');
		expect((error as { domain: string }).domain).toBe('experiments');
		// 消息里要指出是哪个领域，否则界面无法给出可操作的提示。
		expect((error as Error).message).toContain('experiments');
	});

	it('学习项目的导出确实走真实接口（防止把 api 实现传漏）', async () => {
		const fetchStub = installFetch(() => jsonResponse([projectPayload()]));
		const learning = await loadLearning<LearningModule>({ mode: 'api' });

		for (const [name, call] of API_EXPORTS) {
			const before = fetchStub.calls.length;
			await call(learning).catch(() => undefined);
			expect(fetchStub.calls.length, name).toBeGreaterThan(before);
		}
	});
});

/* ----------------------------- hybrid 模式 ---------------------------- */

describe('hybrid 模式', () => {
	it('列出的领域走 API，其余领域走演示数据', async () => {
		const fetchStub = installFetch(() => jsonResponse([projectPayload()]));
		const learning = await loadLearning<LearningModule>({
			mode: 'hybrid',
			domains: 'projects',
		});

		const projects = await learning.listProjects();
		expect(projects[0].id).toBe('p-1');
		expect(fetchStub.calls).toHaveLength(1);

		const resources = await learning.listResources();
		expect(resources.length).toBeGreaterThan(0);
		expect(fetchStub.calls).toHaveLength(1);
	});

	it('未列出的领域完全不发网络请求', async () => {
		const fetchStub = installFetch();
		const learning = await loadLearning<LearningModule>({
			mode: 'hybrid',
			domains: 'projects',
		});

		await learning.listTasks();
		await learning.listAssessments();
		await learning.listPlan({ from: '2026-11-16', to: '2026-11-22' });
		await learning.getLearnerProfile();

		expect(fetchStub.calls).toHaveLength(0);
	});

	it('列了尚无 API 实现的领域时显式报错，其它领域仍走演示数据', async () => {
		const fetchStub = installFetch();
		const learning = await loadLearning<LearningModule>({
			mode: 'hybrid',
			domains: 'experiments',
		});

		await expect(learning.listExperiments()).rejects.toMatchObject({
			code: 'api_not_implemented',
			domain: 'experiments',
		});
		expect(fetchStub.calls).toHaveLength(0);

		const projects = await learning.listProjects();
		expect(projects).toHaveLength(5);
		expect(fetchStub.calls).toHaveLength(0);
	});

	it('领域列表为空时全部走演示数据', async () => {
		const fetchStub = installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'hybrid' });

		const projects = await learning.listProjects();

		expect(projects).toHaveLength(5);
		expect(fetchStub.calls).toHaveLength(0);
	});
});

/* ------------------------- 导出清单与分派归属 ------------------------- */

describe('导出清单与分派归属', () => {
	it('公共出口的函数导出与清单完全一致（新增导出必须登记）', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const exported = Object.entries(learning)
			.filter(([name]) => !NON_DISPATCH_EXPORTS.has(name))
			.filter(([, value]) => typeof value === 'function')
			.map(([name]) => name)
			.sort();

		const expected = [
			...API_EXPORTS.map(([name]) => name),
			...NON_API_EXPORTS.map((item) => item.name),
			...STREAM_EXPORTS,
		].sort();

		expect(exported).toEqual(expected);
	});

	it('mock 模式下全部导出都能正常返回演示数据，且零网络请求', async () => {
		const fetchStub = installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		for (const exportCase of NON_API_EXPORTS) {
			const outcome = await exportCase.call(learning).then(
				() => 'resolved',
				() => 'rejected',
			);
			expect(outcome, exportCase.name).toBe('resolved');
		}

		expect(fetchStub.calls).toHaveLength(0);
	});

	it('hybrid 下逐领域独立：命中的领域报错，未命中的领域照常返回演示数据', async () => {
		const fetchStub = installFetch();
		const learning = await loadLearning<LearningModule>({
			mode: 'hybrid',
			domains: 'experiments',
		});

		// experiments 被列进 API 领域 → 尚无实现 → 显式报错。
		await expect(learning.listExperiments()).rejects.toMatchObject({
			code: 'api_not_implemented',
			domain: 'experiments',
		});
		// 其它领域照常走演示数据。
		await expect(learning.listResources()).resolves.toBeInstanceOf(Array);
		await expect(learning.listTasks()).resolves.toBeInstanceOf(Array);
		expect(fetchStub.calls).toHaveLength(0);
	});
});

/* --------------------------- mock 模式的写操作 --------------------------- */

describe('mock 模式的写操作', () => {
	it('创建项目：id 可读、字段裁剪、进度记为 0 且 basis 是 mock（演示数据不得显示成系统估算）', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const project = await learning.createProject(draftPayload({ name: '  线性代数  ' }));

		expect(project.id).toMatch(/^p-local-\d+$/);
		expect(project.name).toBe('线性代数');
		expect(project.progress.percent).toBe(0);
		expect(project.progress.basis).toBe('mock');
		expect(project.progress.evidenceCount).toBe(0);
		expect(project.createdAt).toBe(project.updatedAt);
		expect(project.resourceIds).toEqual([]);
		expect(project.taskIds).toEqual([]);
	});

	it('新建的项目插在列表最前面', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const project = await learning.createProject(draftPayload());
		const projects = await learning.listProjects();

		expect(projects).toHaveLength(MOCK_PROJECT_IDS.length + 1);
		expect(projects[0].id).toBe(project.id);
	});

	it('更新项目：改名裁剪空白，但不产生新的学习证据', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const before = await learning.getProject('p-linear-algebra');
		const updated = await learning.updateProject('p-linear-algebra', {
			name: '  新名字  ',
		});

		expect(updated?.name).toBe('新名字');
		// 改名不是学习证据，进度刻意保持不变。
		expect(updated?.progress).toEqual(before?.progress);
		expect(updated?.updatedAt).not.toBe(before?.updatedAt);
		// 写操作真的落到了 store 上。
		await expect(learning.getProject('p-linear-algebra')).resolves.toMatchObject({
			name: '新名字',
		});
	});

	it('完成任务只改任务状态，不伪造活动记录（活动领域尚未接入后端）', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const before = await learning.listActivitiesByProject('p-linear-algebra');
		expect(before.length).toBeGreaterThan(0);

		const task = await learning.setTaskStatus('t-03', 'done');
		expect(task?.status).toBe('done');
		expect(task?.completedAt).toBeTruthy();

		/*
		 * 活动领域仍是演示数据集。任务一旦接入真实后端，完成操作就不再产生任何
		 * 活动记录（后端没有 activities 表）；如果 mock 还在追加，同一句
		 * 「完成任务」在两种数据源下就会给出不同的事实。宁可不动，也不伪造。
		 */
		const after = await learning.listActivitiesByProject('p-linear-algebra');
		expect(after).toHaveLength(before.length);
	});

	it('completeTask 与 setTaskStatus(taskId, done) 语义一致', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const task = await learning.completeTask('t-03');

		expect(task?.status).toBe('done');
		expect(task?.completedAt).toBeTruthy();
	});

	/* ------------------------- mock 模式的任务写操作 ------------------------- */

	describe('mock 模式的任务写操作', () => {
		it('创建：项目必须存在；默认值与后端一致', async () => {
			installFetch();
			const learning = await loadLearning<LearningModule>({ mode: 'mock' });

			await expect(
				learning.createTask({ projectId: 'p-missing', title: '孤儿任务' }),
			).rejects.toMatchObject({ status: 404, code: 'not_found' });

			const task = await learning.createTask({
				projectId: 'p-linear-algebra',
				title: '  新任务  ',
				estimatedMinutes: 15,
			});

			expect(task.id).toMatch(/^t-local-/);
			expect(task.title).toBe('新任务');
			expect(task.status).toBe('todo');
			expect(task.priority).toBe('normal');
			expect(task.estimatedMinutes).toBe(15);
			expect(task.completedAt).toBeUndefined();
		});

		it('非法状态 / 优先级 / 负时长被拒绝（与后端同一口径）', async () => {
			installFetch();
			const learning = await loadLearning<LearningModule>({ mode: 'mock' });
			const base = { projectId: 'p-linear-algebra', title: '任务' };

			await expect(
				learning.createTask({ ...base, status: 'archived' as never }),
			).rejects.toMatchObject({ code: 'invalid_input', status: 422 });
			await expect(
				learning.createTask({ ...base, priority: 'urgent' as never }),
			).rejects.toMatchObject({ code: 'invalid_input', status: 422 });
			await expect(learning.createTask({ ...base, estimatedMinutes: -5 })).rejects.toMatchObject({
				message: '预计投入时长不能是负数',
			});
		});

		it('更新只改提供的字段；dueDate: null 清空截止日期', async () => {
			installFetch();
			const learning = await loadLearning<LearningModule>({ mode: 'mock' });
			const created = await learning.createTask({
				projectId: 'p-linear-algebra',
				title: '原名',
				priority: 'high',
				dueDate: '2026-12-01',
			});

			const updated = await learning.updateTask(created.id, { dueDate: null });

			expect(updated.dueDate).toBeUndefined();
			expect(updated.title).toBe('原名');
			expect(updated.priority).toBe('high');
			expect(updated.status).toBe('todo');
		});

		it('更新时的非法输入不改动原任务', async () => {
			installFetch();
			const learning = await loadLearning<LearningModule>({ mode: 'mock' });
			const created = await learning.createTask({
				projectId: 'p-linear-algebra',
				title: '原标题',
			});

			await expect(learning.updateTask(created.id, { title: '   ' })).rejects.toMatchObject({
				message: '任务标题不能为空',
			});

			await expect(learning.getTask(created.id)).resolves.toMatchObject({
				title: '原标题',
			});
		});

		it('删除任务后列表与详情都不再有它', async () => {
			installFetch();
			const learning = await loadLearning<LearningModule>({ mode: 'mock' });
			const created = await learning.createTask({
				projectId: 'p-linear-algebra',
				title: '待删除',
			});

			await learning.deleteTask(created.id);

			expect((await learning.listTasks()).some((task) => task.id === created.id)).toBe(false);
			await expect(learning.getTask(created.id)).resolves.toBeNull();
		});

		it('删除项目时它的任务一并消失（与后端级联同一语义）', async () => {
			installFetch();
			const learning = await loadLearning<LearningModule>({ mode: 'mock' });
			const project = await learning.createProject(draftPayload({ name: '待删项目' }));
			const task = await learning.createTask({
				projectId: project.id,
				title: '会被删掉',
			});

			await learning.deleteProject(project.id);

			await expect(learning.getTask(task.id)).resolves.toBeNull();
			expect((await learning.listTasks()).some((item) => item.id === task.id)).toBe(false);
		});
	});

	it('mock 的写操作同样不发任何网络请求', async () => {
		const fetchStub = installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await learning.createProject(draftPayload());
		await learning.updateProject('p-linear-algebra', patchPayload());
		await learning.completeTask('t-03');

		expect(fetchStub.calls).toHaveLength(0);
	});
});

/* ------------------ 错误提示解析：describeApiError ------------------ */

describe('describeApiError：把错误翻译成用户可见的提示', () => {
	it('后端业务错误：原样展示它自带的措辞', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const error = new learning.ApiRequestError('项目名称不能为空', {
			status: 422,
			code: 'invalid_input',
		});

		expect(learning.describeApiError(error)).toBe('项目名称不能为空');
	});

	it('不是 ApiRequestError 的异常：返回 null（交给调用方落通用提示）', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		expect(learning.describeApiError(new Error('boom'))).toBeNull();
		expect(learning.describeApiError('boom')).toBeNull();
		expect(learning.describeApiError(undefined)).toBeNull();
	});

	it('message 为空的已知错误：返回 null，而不是一句空提示', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const error = new learning.ApiRequestError('', {
			status: 500,
			code: 'internal_error',
		});

		expect(learning.describeApiError(error)).toBeNull();
	});

	it('http_error：只给状态码，不把原始响应体暴露给用户', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const error = new learning.ApiRequestError('请求失败（HTTP 502）：<html>Bad Gateway</html>', {
			status: 502,
			code: 'http_error',
		});

		expect(learning.describeApiError(error)).toBe('请求失败（HTTP 502），请重试。');
	});

	it('network_error：原样展示它自带的措辞（网络层失败没有状态码）', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const error = new learning.ApiRequestError('网络不可达', {
			status: 0,
			code: 'network_error',
		});

		expect(learning.describeApiError(error)).toBe('网络不可达');
	});

	it('http_error 且没有状态码：给一句不带状态码的提示（不说「HTTP 0」）', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const error = new learning.ApiRequestError('请求失败（HTTP 0）：', {
			status: 0,
			code: 'http_error',
		});

		expect(learning.describeApiError(error)).toBe('请求失败，请重试。');
	});

	it('invalid_response：返回 null（开发者口径的措辞不展示给用户）', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const error = new learning.ApiRequestError('后端响应不符合契约：progress.basis 取值非法', {
			status: 200,
			code: 'invalid_response',
		});

		expect(learning.describeApiError(error)).toBeNull();
	});

	it('导出清单里的非分派导出都真的存在，且没有混进取数清单', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		// 登记了的名字必须真的被导出——否则「排除集合」会悄悄放行一个
		// 根本不存在的名字，护栏就成了摆设。
		for (const name of NON_DISPATCH_EXPORTS) {
			expect(learning, name).toHaveProperty(name);
		}
		// 反过来：这些名字不能同时出现在取数清单里，否则同一个导出既是
		// 「不参与分派」又被当成一个领域来调度。
		const dispatchNames = new Set([
			...API_EXPORTS.map(([name]) => name),
			...NON_API_EXPORTS.map((item) => item.name),
		]);
		for (const name of NON_DISPATCH_EXPORTS) {
			expect(dispatchNames.has(name), name).toBe(false);
		}
	});
});

/* --------------------------- 领域可用性快照 --------------------------- */

describe('领域可用性（mock / api / not-implemented）', () => {
	it('`API_BACKED_DOMAINS` 与实际分派行为完全一致（登记不许漂移）', async () => {
		// fetch 替身同时满足「列表返回数组」与「单个返回对象」两种契约。
		installFetch((call) => {
			const path = call.url.split('?')[0];
			if (path.includes('/api/mentor/')) {
				if (path.endsWith('/api/mentor/credentials/providers')) {
					return jsonResponse({ providers: [] });
				}
				if (path.includes('/api/mentor/credentials')) {
					if (call.method === 'DELETE') {
						return new Response(null, { status: 204 });
					}
					if (call.method === 'GET') {
						return jsonResponse({ items: [], activeId: null });
					}
					return jsonResponse({
						id: 'c-1',
						name: 'main',
						provider: 'fake',
						model: 'm',
						parameters: {},
						isActive: true,
						formatVersion: 1,
						keyVersion: 1,
						updatedAt: '2026-01-01T00:00:00.000Z',
					});
				}
				if (path.endsWith('/messages')) {
					return jsonResponse({ items: [], hasMore: false, running: false });
				}
				if (path.endsWith('/interrupt')) {
					return jsonResponse({ sessionId: 's-1', status: 'accepted' }, 202);
				}
				if (call.method === 'DELETE') {
					return new Response(null, { status: 204 });
				}
				if (path.endsWith('/api/mentor/sessions')) {
					return jsonResponse(
						call.method === 'GET'
							? {
									items: [
										{
											id: 's-1',
											projectId: 'p-1',
											projectName: '线性代数',
											title: '会话',
											projectAvailable: true,
											createdAt: '2026-11-20T00:00:00.000Z',
											updatedAt: '2026-11-20T00:00:00.000Z',
										},
									],
								}
							: {
									id: 's-1',
									projectId: 'p-1',
									projectName: '线性代数',
									title: '会话',
									projectAvailable: true,
									createdAt: '2026-11-20T00:00:00.000Z',
									updatedAt: '2026-11-20T00:00:00.000Z',
								},
					);
				}
				return jsonResponse({
					id: 's-1',
					projectId: 'p-1',
					projectName: '线性代数',
					title: '会话',
					projectAvailable: true,
					createdAt: '2026-11-20T00:00:00.000Z',
					updatedAt: '2026-11-20T00:00:00.000Z',
				});
			}
			if (path.includes('/api/activities')) {
				return jsonResponse([activityPayload()]);
			}
			const isAssessment = path.includes('/api/assessments');
			if (isAssessment) {
				// 评估有四种形状：列表、详情、提交/结果、单个评估。
				if (path.endsWith('/api/assessments')) {
					return jsonResponse([assessmentPayload()]);
				}
				if (path.endsWith('/result') || path.endsWith('/submit')) {
					return jsonResponse(assessmentResultPayload());
				}
				if (call.method === 'GET') {
					return jsonResponse(assessmentDetailPayload());
				}
				return jsonResponse(assessmentPayload());
			}
			const isList =
				path.endsWith('/api/tasks') ||
				path.endsWith('/api/projects') ||
				path.endsWith('/api/knowledge/chapters') ||
				path.endsWith('/api/knowledge/nodes');
			let payload = projectPayload();
			if (path.includes('/api/tasks')) {
				payload = taskPayload();
			} else if (path.includes('/api/knowledge/chapters')) {
				payload = chapterPayload();
			} else if (path.includes('/api/knowledge/nodes')) {
				payload = knowledgeNodePayload();
			}
			return jsonResponse(isList ? [payload] : payload);
		});
		const learning = await loadLearning<LearningModule>({ mode: 'api' });

		const notImplementedDomains = new Set<DataDomain>();

		// 已登记的领域必须真的走通 HTTP，而不是报「尚未接入」。
		for (const [name, call] of API_EXPORTS) {
			const reason = await call(learning).then(
				() => undefined,
				(error: unknown) => error,
			);
			expect(reason, name).not.toBeInstanceOf(learning.ApiNotImplementedError);
		}

		// 未登记的领域必须显式报「尚未接入」——这才是 `API_BACKED_DOMAINS` 的
		// 真实含义：登记 = 有后端接口。
		for (const exportCase of NON_API_EXPORTS) {
			const reason = await exportCase.call(learning).then(
				() => undefined,
				(error: unknown) => error,
			);
			expect(reason, exportCase.name).toBeInstanceOf(learning.ApiNotImplementedError);
			notImplementedDomains.add(exportCase.domain);
		}

		// 实际报「尚未接入」的领域集合，必须等于「全部领域去掉已登记的」。
		const expected = DATA_DOMAINS.filter((domain) => !learning.API_BACKED_DOMAINS.includes(domain));
		expect([...notImplementedDomains].sort()).toEqual([...expected].sort());
	});

	it('mock 模式下所有领域的可用性都是 mock', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		for (const domain of DATA_DOMAINS) {
			expect(learning.domainAvailability[domain], domain).toBe('mock');
		}
	});

	it('api 模式下：已登记的领域是 api，其余 2 个领域都是 not-implemented', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'api' });

		const backed: DataDomain[] = [
			'projects',
			'resources',
			'tasks',
			'knowledge',
			'assessments',
			'activities',
			'studyPlan',
			'mentorSessions',
			'learningBook',
		];
		for (const domain of backed) {
			expect(learning.domainAvailability[domain], domain).toBe('api');
		}
		for (const domain of DATA_DOMAINS) {
			if (backed.includes(domain)) {
				continue;
			}
			expect(learning.domainAvailability[domain], domain).toBe('not-implemented');
		}
	});

	it('hybrid 下按有没有后端接口分别给出 api / not-implemented，未命中的领域是 mock', async () => {
		installFetch();
		const withProjects = await loadLearning<LearningModule>({
			mode: 'hybrid',
			domains: 'projects',
		});

		expect(withProjects.domainAvailability.projects).toBe('api');
		for (const domain of DATA_DOMAINS) {
			if (domain === 'projects') {
				continue;
			}
			expect(withProjects.domainAvailability[domain], domain).toBe('mock');
		}

		const withKnowledge = await loadLearning<LearningModule>({
			mode: 'hybrid',
			domains: 'knowledge',
		});

		// knowledge 已经有后端接口 → 真实数据；未命中的领域仍是演示数据。
		expect(withKnowledge.domainAvailability.knowledge).toBe('api');
		expect(withKnowledge.domainAvailability.projects).toBe('mock');
		expect(withKnowledge.domainAvailability.resources).toBe('mock');
	});
});

/* ------------------------- mock 模式的知识结构 ------------------------- */

describe('mock 模式的知识结构写操作', () => {
	it('创建章节：必须归属已有项目，默认排在末尾', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await expect(
			learning.createChapter({ projectId: 'p-missing', title: '孤儿章节' }),
		).rejects.toMatchObject({ status: 404, code: 'not_found' });

		const chapter = await learning.createChapter({
			projectId: 'p-linear-algebra',
			title: '  新章节  ',
		});

		expect(chapter.id).toMatch(/^ch-local-/);
		expect(chapter.title).toBe('新章节');
		expect(chapter.projectId).toBe('p-linear-algebra');
		expect(chapter.nodeIds).toEqual([]);
	});

	it('删掉中间章节后，新章节的 position 取最大值 + 1（不与现有位置相撞）', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });
		const first = await learning.createChapter({
			projectId: 'p-linear-algebra',
			title: '一',
		});
		const second = await learning.createChapter({
			projectId: 'p-linear-algebra',
			title: '二',
		});

		await learning.deleteChapter(first.id);
		const third = await learning.createChapter({
			projectId: 'p-linear-algebra',
			title: '三',
		});

		// 演示数据里这个项目已经有章节，因此位置从已有最大值往后排。
		expect(second.position).toBe(first.position + 1);
		expect(third.position).toBe(second.position + 1);
	});

	it('章节标题为空时拒绝，与后端同一措辞', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await expect(
			learning.createChapter({ projectId: 'p-linear-algebra', title: '   ' }),
		).rejects.toMatchObject({ status: 422, message: '章节名称不能为空' });
	});

	it('创建知识点：章节必须存在，资源必须挂在该项目下', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await expect(
			learning.createKnowledgeNode({
				chapterId: 'ch-missing',
				title: '孤儿节点',
			}),
		).rejects.toMatchObject({ status: 404 });

		// r-linalg-book 挂在 p-linear-algebra 下，可以关联。
		const node = await learning.createKnowledgeNode({
			chapterId: 'ch-linear-algebra',
			title: '  新知识点  ',
			resourceIds: ['r-linalg-book'],
		});
		expect(node.title).toBe('新知识点');
		expect(node.projectId).toBe('p-linear-algebra');
		expect(node.resourceIds).toEqual(['r-linalg-book']);

		// 其它项目的资源不能挂到这个知识点上。
		await expect(
			learning.createKnowledgeNode({
				chapterId: 'ch-linear-algebra',
				title: '跨项目资料',
				resourceIds: ['r-ml-course'],
			}),
		).rejects.toMatchObject({ status: 422, message: '资源不属于该学习项目' });
	});

	it('前置知识点必须在同一项目内，且不能是自己', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await expect(
			learning.createKnowledgeNode({
				chapterId: 'ch-linear-algebra',
				title: '跨项目前置',
				prerequisiteIds: ['n-regression'],
			}),
		).rejects.toMatchObject({
			status: 422,
			message: '前置知识点必须属于同一个学习项目',
		});

		const node = await learning.createKnowledgeNode({
			chapterId: 'ch-linear-algebra',
			title: '带前置',
			prerequisiteIds: ['n-vector'],
		});
		expect(node.prerequisiteIds).toEqual(['n-vector']);

		await expect(
			learning.updateKnowledgeNode(node.id, { prerequisiteIds: [node.id] }),
		).rejects.toMatchObject({
			status: 422,
			message: '知识点不能以自己作为前置知识点',
		});
	});

	it('更新被拒绝时不会留下改了一半的节点（与后端事务语义一致）', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });
		const chapter = await learning.createChapter({
			projectId: 'p-linear-algebra',
			title: '另一个章节',
		});
		const node = await learning.createKnowledgeNode({
			chapterId: 'ch-linear-algebra',
			title: '原节点',
		});

		await expect(
			learning.updateKnowledgeNode(node.id, {
				chapterId: chapter.id,
				prerequisiteIds: ['n-regression'],
			}),
		).rejects.toMatchObject({ status: 422 });

		const stored = await learning.getKnowledgeNode(node.id);
		expect(stored?.chapterId).toBe('ch-linear-algebra');
	});

	it('删除节点会清掉其它节点对它的前置引用', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await learning.deleteKnowledgeNode('n-vector');

		const dependent = await learning.getKnowledgeNode('n-matrix');
		expect(dependent?.prerequisiteIds).toEqual([]);
	});

	it('删除章节连带删除其节点，资源本身保留', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await learning.deleteChapter('ch-linear-algebra');

		expect(
			(await learning.listKnowledgeNodes()).some((node) => node.chapterId === 'ch-linear-algebra'),
		).toBe(false);
		// 资源没有被知识点连带删除。
		expect((await learning.listResources()).some((item) => item.id === 'r-linalg-book')).toBe(true);
	});

	it('节点的变化会反映到项目的 knowledgeNodeIds 上', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const created = await learning.createKnowledgeNode({
			chapterId: 'ch-linear-algebra',
			title: '新节点',
		});
		const project = await learning.getProject('p-linear-algebra');

		expect(project?.knowledgeNodeIds).toContain(created.id);
		expect(project?.relationsAvailability.knowledgeNodeIds).toBe('available');
	});

	it('删除项目连带删除章节与节点，资源本身保留', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await learning.deleteProject('p-linear-algebra');

		expect(
			(await learning.listKnowledgeNodes()).some((node) => node.projectId === 'p-linear-algebra'),
		).toBe(false);
		expect(
			(await learning.listChapters()).some((chapter) => chapter.projectId === 'p-linear-algebra'),
		).toBe(false);
		expect((await learning.listResources()).some((item) => item.id === 'r-linalg-book')).toBe(true);
	});

	it('删除资源只断开引用，不删除知识点', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await learning.deleteResource('r-linalg-book');

		const node = await learning.getKnowledgeNode('n-vector');
		expect(node).not.toBeNull();
		expect(node?.resourceIds).not.toContain('r-linalg-book');
	});
});

/* --------------------------- mock 模式的评估 --------------------------- */

describe('mock 模式的评估流程', () => {
	it('创建评估：项目与知识点必须存在，题目至少要一道', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });
		const question = {
			kind: 'single-choice' as const,
			prompt: '题',
			options: ['a', 'b'],
			correctIndex: 0,
			points: 1,
		};

		await expect(
			learning.createAssessment({
				projectId: 'p-missing',
				title: '孤儿评估',
				questions: [question],
			}),
		).rejects.toMatchObject({ status: 404 });

		await expect(
			learning.createAssessment({
				projectId: 'p-linear-algebra',
				title: '没有题目',
				questions: [],
			}),
		).rejects.toMatchObject({ status: 422, message: '评估至少需要一道题目' });

		await expect(
			learning.createAssessment({
				projectId: 'p-linear-algebra',
				title: '跨项目知识点',
				knowledgeNodeIds: ['n-regression'],
				questions: [question],
			}),
		).rejects.toMatchObject({ status: 422, message: '知识点不属于该学习项目' });

		const created = await learning.createAssessment({
			projectId: 'p-linear-algebra',
			title: '  新评估  ',
			knowledgeNodeIds: ['n-vector'],
			questions: [{ ...question, correctIndex: 1, points: 2 }],
		});
		expect(created.status).toBe('draft');
		expect(created.title).toBe('新评估');
		expect(created.questionCount).toBe(1);
		expect(created.score).toBeUndefined();
	});

	it('作答视图不含正确答案，提交后按分值计分并给出结果', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });
		const created = await learning.createAssessment({
			projectId: 'p-linear-algebra',
			title: '评分测试',
			knowledgeNodeIds: ['n-vector'],
			questions: [
				{
					kind: 'single-choice',
					prompt: 'q1',
					options: ['对', '错'],
					correctIndex: 0,
					points: 3,
				},
				{
					kind: 'true-false',
					prompt: 'q2',
					options: [],
					correctIndex: 1,
					points: 1,
				},
			],
		});

		const detail = await learning.getAssessmentDetail(created.id);
		expect(detail?.questions).toHaveLength(2);
		expect(detail?.questions[0]).not.toHaveProperty('correctIndex');
		expect(detail?.questions[0]?.options).toEqual(['对', '错']);
		expect(detail?.questions[1]?.options).toEqual(['正确', '错误']);

		const questionIds = detail?.questions.map((question) => question.id) ?? [];
		const result = await learning.submitAssessment(created.id, [
			{ questionId: questionIds[0] as string, selectedIndex: 0 },
			{ questionId: questionIds[1] as string, selectedIndex: 0 },
		]);

		expect(result.assessment.status).toBe('completed');
		expect(result.assessment.score).toBe(3);
		expect(result.assessment.maxScore).toBe(4);
		expect(result.questions[1]?.isCorrect).toBe(false);
		expect(result.questions[0]?.correctIndex).toBe(0);
	});

	it('漏答、重复提交与篡改选项都被拒绝', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });
		const created = await learning.createAssessment({
			projectId: 'p-linear-algebra',
			title: '边界',
			questions: [
				{
					kind: 'single-choice',
					prompt: 'q1',
					options: ['对', '错'],
					correctIndex: 0,
					points: 1,
				},
				{
					kind: 'single-choice',
					prompt: 'q2',
					options: ['对', '错'],
					correctIndex: 0,
					points: 1,
				},
			],
		});
		const detail = await learning.getAssessmentDetail(created.id);
		const ids = detail?.questions.map((question) => question.id) ?? [];

		await expect(
			learning.submitAssessment(created.id, [{ questionId: ids[0] as string, selectedIndex: 0 }]),
		).rejects.toMatchObject({ status: 422 });
		await expect(
			learning.submitAssessment(created.id, [
				{ questionId: ids[0] as string, selectedIndex: 0 },
				{ questionId: ids[0] as string, selectedIndex: 1 },
			]),
		).rejects.toMatchObject({ status: 422 });
		await expect(
			learning.submitAssessment(created.id, [
				{ questionId: ids[0] as string, selectedIndex: 9 },
				{ questionId: ids[1] as string, selectedIndex: 0 },
			]),
		).rejects.toMatchObject({ status: 422 });

		// 三次失败都不应改变状态。
		expect((await learning.getAssessmentDetail(created.id))?.assessment.status).toBe('draft');

		await learning.submitAssessment(created.id, [
			{ questionId: ids[0] as string, selectedIndex: 0 },
			{ questionId: ids[1] as string, selectedIndex: 0 },
		]);
		await expect(
			learning.submitAssessment(created.id, [
				{ questionId: ids[0] as string, selectedIndex: 0 },
				{ questionId: ids[1] as string, selectedIndex: 0 },
			]),
		).rejects.toMatchObject({ status: 409, code: 'conflict' });
	});

	it('掌握度由已完成评估派生，没有证据时保持未评估', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		// n-apply 没有被演示评估覆盖：初始状态必须是「未评估」。
		const before = await learning.getKnowledgeNode('n-apply');
		expect(before?.mastery).toBeUndefined();

		const created = await learning.createAssessment({
			projectId: 'p-linear-algebra',
			title: '掌握度测试',
			knowledgeNodeIds: ['n-apply'],
			questions: [
				{
					kind: 'single-choice',
					prompt: 'q1',
					options: ['对', '错'],
					correctIndex: 0,
					points: 1,
				},
				{
					kind: 'single-choice',
					prompt: 'q2',
					options: ['对', '错'],
					correctIndex: 0,
					points: 1,
				},
			],
		});

		// 草稿不产生证据。
		expect((await learning.getKnowledgeNode('n-apply'))?.mastery).toBeUndefined();

		const detail = await learning.getAssessmentDetail(created.id);
		const ids = detail?.questions.map((question) => question.id) ?? [];
		await learning.submitAssessment(created.id, [
			{ questionId: ids[0] as string, selectedIndex: 0 },
			{ questionId: ids[1] as string, selectedIndex: 1 },
		]);

		const after = await learning.getKnowledgeNode('n-apply');
		expect(after?.mastery?.percent).toBe(50);
		expect(after?.mastery?.level).toBe('learning');
		expect(after?.mastery?.basis).toBe('mock');
		expect(after?.mastery?.evidence[0]?.assessmentId).toBe(created.id);
	});

	it('掌握度百分比四舍五入：169 / 200 = 84.5 必须进位到 85（与后端一致）', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });
		const created = await learning.createAssessment({
			projectId: 'p-linear-algebra',
			title: '四舍五入',
			knowledgeNodeIds: ['n-apply'],
			questions: [
				{
					kind: 'single-choice',
					prompt: 'q1',
					options: ['对', '错'],
					correctIndex: 0,
					points: 100,
				},
				{
					kind: 'single-choice',
					prompt: 'q2',
					options: ['对', '错'],
					correctIndex: 0,
					points: 69,
				},
				{
					kind: 'single-choice',
					prompt: 'q3',
					options: ['对', '错'],
					correctIndex: 0,
					points: 31,
				},
			],
		});
		const detail = await learning.getAssessmentDetail(created.id);
		const ids = detail?.questions.map((question) => question.id) ?? [];
		await learning.submitAssessment(created.id, [
			{ questionId: ids[0] as string, selectedIndex: 0 },
			{ questionId: ids[1] as string, selectedIndex: 0 },
			{ questionId: ids[2] as string, selectedIndex: 1 },
		]);

		const mastery = (await learning.getKnowledgeNode('n-apply'))?.mastery;
		expect(mastery?.percent).toBe(85);
		expect(mastery?.level).toBe('mastered');
	});

	it('删除评估后掌握度回到未评估', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });
		const created = await learning.createAssessment({
			projectId: 'p-linear-algebra',
			title: '待删除评估',
			knowledgeNodeIds: ['n-apply'],
			questions: [
				{
					kind: 'single-choice',
					prompt: 'q',
					options: ['对', '错'],
					correctIndex: 0,
					points: 1,
				},
			],
		});
		const detail = await learning.getAssessmentDetail(created.id);
		const ids = detail?.questions.map((question) => question.id) ?? [];
		await learning.submitAssessment(created.id, [
			{ questionId: ids[0] as string, selectedIndex: 0 },
		]);
		expect((await learning.getKnowledgeNode('n-apply'))?.mastery).toBeDefined();

		await learning.deleteAssessment(created.id);

		expect((await learning.getKnowledgeNode('n-apply'))?.mastery).toBeUndefined();
	});

	it('删除知识点保留评估但不再覆盖它', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });
		const created = await learning.createAssessment({
			projectId: 'p-linear-algebra',
			title: '断开关联',
			knowledgeNodeIds: ['n-vector'],
			questions: [
				{
					kind: 'single-choice',
					prompt: 'q',
					options: ['对', '错'],
					correctIndex: 0,
					points: 1,
				},
			],
		});

		await learning.deleteKnowledgeNode('n-vector');

		const detail = await learning.getAssessmentDetail(created.id);
		expect(detail?.assessment.knowledgeNodeIds).toEqual([]);
	});
});

/* ------------------------- 两种实现必须同形 ------------------------- */

describe('Mock 与 API 的语义一致', () => {
	it('取不到的项目：Mock 返回 null，API 也返回 null', async () => {
		installFetch(() => jsonResponse({ code: 'not_found', message: '项目不存在' }, 404));
		const learning = await loadLearning<LearningModule>({ mode: 'api' });

		await expect(learning.getProject('p-not-exist')).resolves.toBeNull();
	});

	it('更新不存在的项目：Mock 返回 undefined，API 也返回 undefined', async () => {
		installFetch(() => jsonResponse({ code: 'not_found', message: '项目不存在' }, 404));
		const learning = await loadLearning<LearningModule>({ mode: 'api' });

		await expect(learning.updateProject('p-not-exist', patchPayload())).resolves.toBeUndefined();
	});

	it('两种实现返回的项目字段集合一致（含嵌套结构）', async () => {
		installFetch(() => jsonResponse([projectPayload()]));
		const apiLearning = await loadLearning<LearningModule>({ mode: 'api' });
		const apiProjects = await apiLearning.listProjects();

		const fetchStub = installFetch();
		const mockLearning = await loadLearning<LearningModule>({ mode: 'mock' });
		const mockProjects = await mockLearning.listProjects();
		expect(fetchStub.calls).toHaveLength(0);

		const apiProject = apiProjects[0];
		const mockProject = mockProjects[0];

		// 顶层字段集合。
		expect(Object.keys(mockProject).sort()).toEqual(Object.keys(apiProject).sort());
		expect(Object.keys(apiProject)).toContain('relationsAvailability');

		// 嵌套的 progress：字段集合与类型都一致。
		expect(Object.keys(mockProject.progress).sort()).toEqual(
			Object.keys(apiProject.progress).sort(),
		);
		expect(typeof mockProject.progress.percent).toBe(typeof apiProject.progress.percent);
		// basis 的**取值**允许不同（演示数据标 'mock'，后端标 'estimated'），
		// 但都必须落在合法的取值域里。
		for (const basis of [mockProject.progress.basis, apiProject.progress.basis]) {
			expect(['recorded', 'estimated', 'mock']).toContain(basis);
		}

		// 嵌套的 relationsAvailability：五类关系一个不少，取值域也一致。
		expect(Object.keys(mockProject.relationsAvailability).sort()).toEqual(
			Object.keys(apiProject.relationsAvailability).sort(),
		);
		for (const kind of Object.keys(apiProject.relationsAvailability)) {
			expect(['available', 'unavailable']).toContain(
				mockProject.relationsAvailability[kind as keyof typeof mockProject.relationsAvailability],
			);
		}

		// 关系 id 列表同样是字符串数组。
		for (const field of ['resourceIds', 'knowledgeNodeIds', 'taskIds'] as const) {
			expect(Array.isArray(mockProject[field])).toBe(true);
			expect(Array.isArray(apiProject[field])).toBe(true);
		}
	});
});

/* --------------- 统一业务语义：校验 / 摘要 / 排序（缺陷 3 回归） --------------- */

describe('Mock 与 API 的业务语义统一', () => {
	it('Mock 拒绝空白项目名（与后端 422 invalid_input 同形）', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const error = await learning.createProject(draftPayload({ name: '   ' })).then(
			() => undefined,
			(reason: unknown) => reason,
		);

		expect(error).toBeInstanceOf(learning.ApiRequestError);
		const apiError = error as InstanceType<typeof learning.ApiRequestError>;
		expect(apiError.status).toBe(422);
		expect(apiError.code).toBe('invalid_input');
		expect(apiError.message).toBe('项目名称不能为空');
		expect(apiError.details).toEqual({
			errors: [{ field: 'name', message: '项目名称不能为空' }],
		});
	});

	it('Mock 拒绝超长项目名（超过 200 个字符）', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const error = await learning.createProject(draftPayload({ name: '项'.repeat(201) })).then(
			() => undefined,
			(reason: unknown) => reason,
		);

		expect(error).toBeInstanceOf(learning.ApiRequestError);
		const apiError = error as InstanceType<typeof learning.ApiRequestError>;
		expect(apiError.status).toBe(422);
		expect(apiError.code).toBe('invalid_input');
		expect(apiError.message).toBe('项目名称不能超过 200 个字符');
	});

	it('Mock 拒绝超长学科标签', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const error = await learning.createProject(draftPayload({ subject: '学'.repeat(201) })).then(
			() => undefined,
			(reason: unknown) => reason,
		);

		expect(error).toBeInstanceOf(learning.ApiRequestError);
		const apiError = error as InstanceType<typeof learning.ApiRequestError>;
		expect(apiError.status).toBe(422);
		expect(apiError.code).toBe('invalid_input');
		expect(apiError.message).toBe('学科标签不能超过 200 个字符');
	});

	it('Mock 更新项目时同样校验名称，且非法输入不改动原项目', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const before = await learning.getProject('p-linear-algebra');
		const error = await learning.updateProject('p-linear-algebra', { name: '  ' }).then(
			() => undefined,
			(reason: unknown) => reason,
		);

		expect(error).toBeInstanceOf(learning.ApiRequestError);
		expect((error as InstanceType<typeof learning.ApiRequestError>).status).toBe(422);
		expect((error as InstanceType<typeof learning.ApiRequestError>).code).toBe('invalid_input');
		const after = await learning.getProject('p-linear-algebra');
		expect(after?.name).toBe(before?.name);
		expect(after?.updatedAt).toBe(before?.updatedAt);
	});

	it('Mock 更新项目时同样拒绝超长名称，且非法输入不改动原项目', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const before = await learning.getProject('p-linear-algebra');
		const error = await learning.updateProject('p-linear-algebra', { name: '项'.repeat(201) }).then(
			() => undefined,
			(reason: unknown) => reason,
		);

		expect(error).toBeInstanceOf(learning.ApiRequestError);
		const apiError = error as InstanceType<typeof learning.ApiRequestError>;
		expect(apiError.status).toBe(422);
		expect(apiError.code).toBe('invalid_input');
		expect(apiError.message).toBe('项目名称不能超过 200 个字符');
		const after = await learning.getProject('p-linear-algebra');
		expect(after?.name).toBe(before?.name);
		expect(after?.updatedAt).toBe(before?.updatedAt);
	});

	it('Mock 更新项目时同样拒绝超长学科标签，且非法输入不改动原项目', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const before = await learning.getProject('p-linear-algebra');
		const error = await learning
			.updateProject('p-linear-algebra', { subject: '学'.repeat(201) })
			.then(
				() => undefined,
				(reason: unknown) => reason,
			);

		expect(error).toBeInstanceOf(learning.ApiRequestError);
		const apiError = error as InstanceType<typeof learning.ApiRequestError>;
		expect(apiError.status).toBe(422);
		expect(apiError.code).toBe('invalid_input');
		expect(apiError.message).toBe('学科标签不能超过 200 个字符');
		const after = await learning.getProject('p-linear-algebra');
		expect(after?.subject).toBe(before?.subject);
		expect(after?.updatedAt).toBe(before?.updatedAt);
	});

	it('Mock 更新时值为 undefined 的字段保留原值（与 API 实现一致）', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const before = await learning.getProject('p-linear-algebra');
		const updated = await learning.updateProject('p-linear-algebra', {
			name: '改名后的项目',
			status: undefined,
		});

		expect(updated?.name).toBe('改名后的项目');
		expect(updated?.status).toBe(before?.status);
	});

	it('Mock 与 API 对同一份非法输入给出同一个错误体', async () => {
		// 后端对超长名称的请求模型校验失败（pydantic 形状）。
		installFetch(() =>
			jsonResponse(
				{
					code: 'invalid_input',
					message: '请求参数不满足接口约束',
					details: {
						errors: [
							{
								type: 'string_too_long',
								loc: ['body', 'name'],
								msg: 'String should have at most 200 characters',
								input: '项'.repeat(201),
							},
						],
					},
				},
				422,
			),
		);
		const apiLearning = await loadLearning<LearningModule>({ mode: 'api' });
		const apiError = await apiLearning.createProject(draftPayload({ name: '项'.repeat(201) })).then(
			() => undefined,
			(reason: unknown) => reason as InstanceType<typeof apiLearning.ApiRequestError>,
		);

		installFetch();
		const mockLearning = await loadLearning<LearningModule>({ mode: 'mock' });
		const mockError = await mockLearning
			.createProject(draftPayload({ name: '项'.repeat(201) }))
			.then(
				() => undefined,
				(reason: unknown) => reason as InstanceType<typeof mockLearning.ApiRequestError>,
			);

		expect(apiError?.status).toBe(mockError?.status);
		expect(apiError?.code).toBe(mockError?.code);
		expect(apiError?.message).toBe(mockError?.message);
		expect(apiError?.details).toEqual(mockError?.details);
	});

	it('Mock 与 API 对超长的星平面字符名称给出同一个错误体', async () => {
		// 201 个 emoji：码点 201 > 200（后端 pydantic 按码点判超长）。
		// 按 UTF-16 码元算是 402，两种口径在这个输入上结论一致；
		// 真正会被口径分叉的是 150 个 emoji（150 码点 / 300 码元），
		// 那一条由「长度按码点计」的用例守住。
		const name = '😀'.repeat(201);
		installFetch(() =>
			jsonResponse(
				{
					code: 'invalid_input',
					message: '请求参数不满足接口约束',
					details: {
						errors: [
							{
								type: 'string_too_long',
								loc: ['body', 'name'],
								msg: 'String should have at most 200 characters',
								input: name,
							},
						],
					},
				},
				422,
			),
		);
		const apiLearning = await loadLearning<LearningModule>({ mode: 'api' });
		const apiError = await apiLearning.createProject(draftPayload({ name })).then(
			() => undefined,
			(reason: unknown) => reason as InstanceType<typeof apiLearning.ApiRequestError>,
		);

		installFetch();
		const mockLearning = await loadLearning<LearningModule>({ mode: 'mock' });
		const mockError = await mockLearning.createProject(draftPayload({ name })).then(
			() => undefined,
			(reason: unknown) => reason as InstanceType<typeof mockLearning.ApiRequestError>,
		);

		expect(mockError?.message).toBe('项目名称不能超过 200 个字符');
		expect(apiError?.status).toBe(mockError?.status);
		expect(apiError?.code).toBe(mockError?.code);
		expect(apiError?.message).toBe(mockError?.message);
		expect(apiError?.details).toEqual(mockError?.details);
	});

	it('Mock 接受后端也接受的星平面字符名称（150 个 emoji，两种数据源都放行）', async () => {
		const name = '😀'.repeat(150);
		installFetch(() => jsonResponse(projectPayload({ name }), 201));
		const apiLearning = await loadLearning<LearningModule>({ mode: 'api' });
		const apiProject = await apiLearning.createProject(draftPayload({ name }));

		installFetch();
		const mockLearning = await loadLearning<LearningModule>({ mode: 'mock' });
		const mockProject = await mockLearning.createProject(draftPayload({ name }));

		expect(apiProject.name).toBe(name);
		expect(mockProject.name).toBe(name);
	});

	it('Mock 新建项目的摘要与后端逐字一致，不再出现「项目刚创建」', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const project = await learning.createProject(draftPayload());

		expect(project.progress.summary).toBe(NO_EVIDENCE_SUMMARY);
		expect(project.progress.summary).toBe(
			'暂无学习证据：还没有评估记录或已完成任务，进度按 0 计入。',
		);
		expect(project.progress.summary).not.toContain('刚创建');
	});

	it('Mock 改名后摘要依然是同一句话（摘要不依赖创建时间）', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const project = await learning.createProject(draftPayload());
		const updated = await learning.updateProject(project.id, {
			name: '改个名字',
		});

		expect(updated?.progress.summary).toBe(NO_EVIDENCE_SUMMARY);
		expect(updated?.progress.summary).not.toContain('刚创建');
	});

	it('Mock 列表按创建时间倒序（新建的项目排在最前）', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const project = await learning.createProject(draftPayload());
		const projects = await learning.listProjects();

		expect(projects.map((item) => item.id)).toEqual([project.id, ...MOCK_PROJECT_IDS_SORTED]);
	});

	it('Mock 与 API 对同一份数据给出同一个顺序', async () => {
		const payload = projectPayload({
			id: 'p-1',
			createdAt: '2026-11-10T15:45:57.259Z',
		});
		installFetch(() => jsonResponse([payload]));
		const apiLearning = await loadLearning<LearningModule>({ mode: 'api' });
		const apiProjects = await apiLearning.listProjects();

		const mockLearning = await loadLearning<LearningModule>({ mode: 'mock' });
		const mockProjects = await mockLearning.listProjects();

		// 两边都按「创建时间倒序、同一时间按 id 升序」排，因此各自的顺序是确定的。
		expect(apiProjects.map((item) => item.id)).toEqual(['p-1']);
		expect(mockProjects.map((item) => item.id)).toEqual(MOCK_PROJECT_IDS_SORTED);

		// 演示数据集本身已按创建时间倒序排列（写入顺序与之不同）。
		const times = mockProjects.map((item) => Date.parse(item.createdAt));
		expect([...times].sort((a, b) => b - a)).toEqual(times);
	});
});

/* ------------------------------ Mock 写路径 ------------------------------ */

describe('Mock 模式的资源写操作', () => {
	it('创建的资源出现在列表里', async () => {
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const created = await learning.createResource({
			title: '新资料',
			type: 'note',
		});
		const resources = await learning.listResources();

		expect(resources.map((item) => item.id)).toContain(created.id);
		expect(created.summaryBasis).toBe('none');
		expect(created.sourceLocation).toBeUndefined();
	});

	it('更新会替换关联项目集合', async () => {
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });
		const created = await learning.createResource({
			title: '关联资料',
			projectIds: ['p-linear-algebra'],
		});

		const updated = await learning.updateResource(created.id, {
			projectIds: [],
		});

		expect(updated.projectIds).toEqual([]);
	});

	it('空标题被拒绝为 invalid_input', async () => {
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await expect(learning.createResource({ title: '   ' })).rejects.toMatchObject({
			status: 422,
			code: 'invalid_input',
		});
	});

	it('删除后不再出现在列表里', async () => {
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });
		const created = await learning.createResource({ title: '待删除' });

		await learning.deleteResource(created.id);
		const resources = await learning.listResources();

		expect(resources.map((item) => item.id)).not.toContain(created.id);
	});

	it('删除项目后资源仍在，只解除关联', async () => {
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });
		const before = await learning.listResources();
		const linked = before.filter((resource) => resource.projectIds.includes('p-linear-algebra'));
		expect(linked.length).toBeGreaterThan(0);

		await learning.deleteProject('p-linear-algebra');

		const after = await learning.listResources();
		expect(after).toHaveLength(before.length);
		expect(after.every((resource) => !resource.projectIds.includes('p-linear-algebra'))).toBe(true);
	});

	it('删除不存在的项目抛 404', async () => {
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await expect(learning.deleteProject('p-not-exist')).rejects.toMatchObject({
			status: 404,
			code: 'not_found',
		});
	});
});

/* ----------------------------- mock 模式的学习计划 ----------------------------- */

describe('mock 模式的学习计划', () => {
	/** 把已拒绝的 promise 归一成一个值，便于断言错误契约。 */
	async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
		return promise.then(
			() => undefined,
			(reason: unknown) => reason,
		);
	}

	const RANGE = { from: '2020-01-06', to: '2020-01-12' } as const;

	it('区间查询只返回区间内的安排，候选排除已完成与已安排的任务', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await learning.scheduleTask('t-04', '2020-01-06');
		await learning.scheduleTask('t-05', '2020-01-07');

		const plan = await learning.listPlan({ ...RANGE, today: '2020-01-07' });

		expect(plan.entries.map((entry) => entry.taskId)).toEqual(['t-04', 't-05']);
		expect(plan.entries.map((entry) => entry.plannedDate)).toEqual(['2020-01-06', '2020-01-07']);
		// 已安排的两个任务不再出现在候选里；已完成的任务永远不是候选。
		const candidateIds = plan.unscheduledTasks.map((candidate) => candidate.taskId);
		expect(candidateIds).not.toContain('t-04');
		expect(candidateIds).not.toContain('t-05');
		expect(candidateIds).not.toContain('t-01');
		// 计划条目带的是任务侧派生的展示字段，不是计划自己存的副本。
		expect(plan.entries[0]).toMatchObject({
			title: '把 SVD 推导整理成一页笔记',
			estimatedMinutes: 45,
		});
		expect(plan.entries[0]?.projectId).toBe('p-linear-algebra');
	});

	it('重复安排返回 409，已完成任务返回 422，不存在的任务返回 404', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await learning.scheduleTask('t-04', '2020-01-06');

		expect(await rejectionOf(learning.scheduleTask('t-04', '2020-01-07'))).toMatchObject({
			status: 409,
			code: 'conflict',
		});
		expect(await rejectionOf(learning.scheduleTask('t-01', '2020-01-07'))).toMatchObject({
			status: 422,
			code: 'invalid_input',
		});
		expect(await rejectionOf(learning.scheduleTask('t-none', '2020-01-07'))).toMatchObject({
			status: 404,
			code: 'not_found',
		});
	});

	it('移动只改安排日期，任务的截止日期与标题都不动', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const created = await learning.scheduleTask('t-04', '2020-01-06');
		const moved = await learning.movePlanEntry(created.id, '2020-01-08');

		expect(moved.plannedDate).toBe('2020-01-08');
		const task = await learning.getTask('t-04');
		expect(task?.dueDate).toBe('2026-11-12');
		expect(task?.title).toBe('把 SVD 推导整理成一页笔记');
	});

	it('取消安排后任务仍然保留，并重新出现在候选里', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const created = await learning.scheduleTask('t-04', '2020-01-06');
		await learning.unschedulePlanEntry(created.id);

		expect(await learning.getTask('t-04')).not.toBeNull();
		const plan = await learning.listPlan({ ...RANGE, today: '2020-01-06' });
		expect(plan.entries).toHaveLength(0);
		expect(plan.unscheduledTasks.map((candidate) => candidate.taskId)).toContain('t-04');
		// 再取消一次：条目已经不存在。
		expect(await rejectionOf(learning.unschedulePlanEntry(created.id))).toMatchObject({
			status: 404,
		});
	});

	it('任务完成后计划条目显示完成（状态与标题都由任务派生）', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		const created = await learning.scheduleTask('t-04', '2020-01-06');
		await learning.completeTask('t-04');

		const plan = await learning.listPlan({ ...RANGE, today: '2020-01-06' });
		const entry = plan.entries.find((item) => item.id === created.id);
		expect(entry?.status).toBe('done');
		expect(entry?.completedAt).toBeDefined();
		expect(plan.unscheduledTasks.map((candidate) => candidate.taskId)).not.toContain('t-04');
	});

	it('编辑任务后计划条目跟着变（计划不保存副本）', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await learning.scheduleTask('t-04', '2020-01-06');
		await learning.updateTask('t-04', {
			title: '改名后的任务',
			priority: 'high',
		});

		const [entry] = (await learning.listPlan({ ...RANGE, today: '2020-01-06' })).entries;
		expect(entry?.title).toBe('改名后的任务');
		expect(entry?.priority).toBe('high');
	});

	it('删除任务会连同它的安排一起清理', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await learning.scheduleTask('t-04', '2020-01-06');
		await learning.deleteTask('t-04');

		expect((await learning.listPlan({ ...RANGE, today: '2020-01-06' })).entries).toHaveLength(0);
	});

	it('删除项目会清理该项目任务的安排，不会留下指向已删任务的条目', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await learning.scheduleTask('t-04', '2020-01-06');
		await learning.deleteProject('p-linear-algebra');

		expect((await learning.listPlan({ ...RANGE, today: '2020-01-06' })).entries).toHaveLength(0);
	});

	it('摘要只统计已到日期：未来安排不计入分母，也不拉低完成率', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await learning.scheduleTask('t-04', '2020-01-06');
		await learning.scheduleTask('t-05', '2020-01-07');
		await learning.scheduleTask('t-09', '2020-01-10');

		const plan = await learning.listPlan({ ...RANGE, today: '2020-01-08' });

		expect(plan.summary).toMatchObject({
			asOf: '2020-01-08',
			duePlanned: 2,
			dueCompleted: 0,
			duePlannedMinutes: 120,
			dueCompletedMinutes: 0,
			overdue: 2,
			futurePlanned: 1,
			completionRate: 0,
		});

		await learning.completeTask('t-04');
		const after = await learning.listPlan({ ...RANGE, today: '2020-01-08' });
		expect(after.summary).toMatchObject({
			dueCompleted: 1,
			dueCompletedMinutes: 45,
			overdue: 1,
			completionRate: 50,
		});
	});

	it('没有到期安排时完成率是 null，不是 0', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await learning.scheduleTask('t-09', '2020-01-10');
		const plan = await learning.listPlan({ ...RANGE, today: '2020-01-08' });

		expect(plan.summary.duePlanned).toBe(0);
		expect(plan.summary.futurePlanned).toBe(1);
		expect(plan.summary.completionRate).toBeNull();
	});

	it('完成率按 half-up 取整：1/3 → 33，2/3 → 67', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await learning.scheduleTask('t-04', '2020-01-06');
		await learning.scheduleTask('t-05', '2020-01-07');
		await learning.scheduleTask('t-09', '2020-01-08');

		await learning.completeTask('t-04');
		expect(
			(await learning.listPlan({ ...RANGE, today: '2020-01-08' })).summary.completionRate,
		).toBe(33);

		await learning.completeTask('t-05');
		expect(
			(await learning.listPlan({ ...RANGE, today: '2020-01-08' })).summary.completionRate,
		).toBe(67);
	});

	it('非法区间与超长区间被拒绝（422），边界 62 天仍然可用', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		expect(
			await rejectionOf(learning.listPlan({ from: '2020-01-10', to: '2020-01-06' })),
		).toMatchObject({ status: 422, code: 'invalid_input' });
		expect(
			await rejectionOf(learning.listPlan({ from: '2020-01-01', to: '2020-03-10' })),
		).toMatchObject({ status: 422, code: 'invalid_input' });
		expect(
			await rejectionOf(learning.listPlan({ from: 'not-a-date', to: '2020-01-06' })),
		).toMatchObject({ status: 422, code: 'invalid_input' });

		// 2020-01-01 + 62 天 = 2020-03-03；再多一天就超限。
		await expect(
			learning.listPlan({ from: '2020-01-01', to: '2020-03-03' }),
		).resolves.toBeDefined();
		expect(
			await rejectionOf(learning.listPlan({ from: '2020-01-01', to: '2020-03-04' })),
		).toMatchObject({ status: 422 });
	});

	it('缺省 today 时以真实今天为 asOf，未来区间全部算未来（与后端一致）', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		await learning.scheduleTask('t-04', '2099-01-06');
		const plan = await learning.listPlan({
			from: '2099-01-06',
			to: '2099-01-07',
		});

		expect(plan.summary.duePlanned).toBe(0);
		expect(plan.summary.futurePlanned).toBe(1);
		expect(plan.summary.completionRate).toBeNull();
	});

	it('同一天、同截止日期的安排按创建顺序返回（与后端排序一致）', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });
		const first = await learning.createTask({
			projectId: 'p-linear-algebra',
			title: '先创建的',
			dueDate: '2026-12-01',
		});
		const second = await learning.createTask({
			projectId: 'p-linear-algebra',
			title: '后创建的',
			dueDate: '2026-12-01',
		});

		await learning.scheduleTask(first.id, '2020-01-06');
		await learning.scheduleTask(second.id, '2020-01-06');

		const plan = await learning.listPlan({
			from: '2020-01-06',
			to: '2020-01-06',
		});
		expect(plan.entries.map((entry) => entry.taskId)).toEqual([first.id, second.id]);
	});

	it('不存在的日期（例如 2 月 30 日）被拒绝，与后端 date 一致', async () => {
		installFetch();
		const learning = await loadLearning<LearningModule>({ mode: 'mock' });

		expect(await rejectionOf(learning.scheduleTask('t-04', '2026-02-30'))).toMatchObject({
			status: 422,
			code: 'invalid_input',
		});
		expect(
			await rejectionOf(learning.listPlan({ from: '2026-13-01', to: '2026-12-01' })),
		).toMatchObject({ status: 422, code: 'invalid_input' });
	});
});
