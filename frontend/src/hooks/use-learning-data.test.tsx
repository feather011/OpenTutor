// @vitest-environment jsdom
/**
 * 查询键的用户维度（BF 5.7.2）。
 *
 * 对应 openspec changes/authentication-foundation 的 tasks 5.1 / 5.2 / 5.3：
 *
 * - 同一资源在两个身份下产生两个不同的键；
 * - 列表键必须是详情键的**前缀**（多处 `invalidateQueries` 依赖它）；
 * - 切换身份后列表不是上一个身份的数据；
 * - 护栏：任何登记为后端支撑的领域，其键模板必须含用户维度。
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
	LEARNING_KEY_PREFIX,
	UNCONFIRMED_IDENTITY,
	learningKeys,
	useCompleteLearningTask,
	useCreateAssessment,
	useCreateKnowledgeNode,
	useCreateTask,
	useDeleteProject,
	useDeleteTask,
	useLearningProjects,
	useMovePlanEntry,
	useScheduleTask,
	useSubmitAssessment,
	useSetLearningTaskStatus,
	useUnschedulePlanEntry,
	useUpdateLearningProject,
	useUpdateTask,
} from './use-learning-data';
import {
	API_BACKED_DOMAINS,
	completeTask,
	createAssessment,
	createKnowledgeNode,
	createTask,
	deleteProject,
	deleteTask,
	listProjects,
	movePlanEntry,
	scheduleTask,
	setTaskStatus,
	submitAssessment,
	unschedulePlanEntry,
	updateProject,
	updateTask,
} from '@/api/domain/learning';
import { planEntryPayload, projectPayload, taskPayload } from '@/api/domain/test-support';
import { clearCurrentIdentity, setCurrentIdentity } from '@/auth/session';
import type { LearningProject, LearningTask, PlanEntry } from '@/domain/learning';

/**
 * 取数走替身：本文件验证的是**查询键**与身份维度，不是数据源分派。
 * `projects` 的可用性显式设为 `api`——本文件关注的正是"后端支撑的领域按身份隔离"，
 * 演示数据与身份无关的那条路径由 `use-learning-data.mock-mode.test.tsx` 覆盖。
 */
vi.mock('@/api/domain/learning', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@/api/domain/learning')>();
	return {
		...actual,
		listProjects: vi.fn(),
		createTask: vi.fn(),
		updateTask: vi.fn(),
		deleteTask: vi.fn(),
		createKnowledgeNode: vi.fn(),
		createAssessment: vi.fn(),
		submitAssessment: vi.fn(),
		deleteProject: vi.fn(),
		completeTask: vi.fn(),
		setTaskStatus: vi.fn(),
		updateProject: vi.fn(),
		scheduleTask: vi.fn(),
		movePlanEntry: vi.fn(),
		unschedulePlanEntry: vi.fn(),
		domainAvailability: {
			...actual.domainAvailability,
			projects: 'api' as const,
			resources: 'api' as const,
			tasks: 'api' as const,
			knowledge: 'api' as const,
			assessments: 'api' as const,
			activities: 'api' as const,
			studyPlan: 'api' as const,
		},
	};
});

afterEach(() => {
	cleanup();
});

/* ------------------------------ 键的形状 ------------------------------ */

describe('查询键带用户维度', () => {
	it('同一资源在两个身份下产生两个不同的键', () => {
		expect(learningKeys.projects('user-a')).not.toEqual(learningKeys.projects('user-b'));
		expect(learningKeys.project('user-a', 'p-1')).not.toEqual(
			learningKeys.project('user-b', 'p-1'),
		);
	});

	it('列表键是详情键的前缀（invalidate 能同时刷新两者）', () => {
		const userId = 'user-a';
		const listKey = learningKeys.projects(userId);
		const detailKey = learningKeys.project(userId, 'p-1');

		expect(detailKey.slice(0, listKey.length)).toEqual([...listKey]);
	});

	it('用户维度段在公共前缀之后、项目 id 之前', () => {
		expect(learningKeys.projects('user-a')).toEqual(['learning', 'projects', 'user-a']);
		expect(learningKeys.project('user-a', 'p-1')).toEqual([
			'learning',
			'projects',
			'user-a',
			'p-1',
		]);
	});

	it('未确认身份时键仍然稳定（查询被 enabled 挡住）', () => {
		expect(learningKeys.projects(UNCONFIRMED_IDENTITY)).toEqual(['learning', 'projects', '']);
	});

	it('资源键同样带用户维度，且列表键是详情键的前缀', () => {
		expect(learningKeys.resources('user-a')).toEqual(['learning', 'resources', 'user-a']);
		expect(learningKeys.resource('user-a', 'r-1')).toEqual([
			'learning',
			'resources',
			'user-a',
			'r-1',
		]);
		expect(learningKeys.resources('user-a')).not.toEqual(learningKeys.resources('user-b'));
		expect(learningKeys.resource('user-a', 'r-1').slice(0, 3)).toEqual([
			...learningKeys.resources('user-a'),
		]);
	});

	it('任务键同样带用户维度，且列表键是项目键的前缀', () => {
		expect(learningKeys.tasks('user-a')).toEqual(['learning', 'tasks', 'user-a']);
		expect(learningKeys.tasks('user-a')).not.toEqual(learningKeys.tasks('user-b'));

		const listKey = learningKeys.tasks('user-a');
		const byProjectKey = learningKeys.tasksByProject('user-a', 'p-1');
		expect(byProjectKey.slice(0, listKey.length)).toEqual([...listKey]);
	});

	it('知识结构的键同样带用户维度，且列表键是详情与分组键的前缀', () => {
		expect(learningKeys.chapters('user-a')).toEqual(['learning', 'chapters', 'user-a']);
		expect(learningKeys.knowledgeNodes('user-a')).toEqual([
			'learning',
			'knowledge-nodes',
			'user-a',
		]);
		expect(learningKeys.chapters('user-a')).not.toEqual(learningKeys.chapters('user-b'));

		const chapterList = learningKeys.chapters('user-a');
		const chapterDetail = learningKeys.chapter('user-a', 'ch-1');
		expect(chapterDetail.slice(0, chapterList.length)).toEqual([...chapterList]);

		const nodeList = learningKeys.knowledgeNodes('user-a');
		expect(learningKeys.knowledgeNodesByProject('user-a', 'p-1').slice(0, nodeList.length))
			.toEqual([...nodeList]);
		expect(
			learningKeys.knowledgeNodesByResource('user-a', 'r-1').slice(0, nodeList.length),
		).toEqual([...nodeList]);
	});

	it('评估的键同样带用户维度，列表键是详情与结果键的前缀', () => {
		expect(learningKeys.assessments('user-a')).toEqual([
			'learning',
			'assessments',
			'user-a',
		]);
		expect(learningKeys.assessments('user-a')).not.toEqual(learningKeys.assessments('user-b'));

		const listKey = learningKeys.assessments('user-a');
		expect(learningKeys.assessment('user-a', 'a-1').slice(0, listKey.length)).toEqual([
			...listKey,
		]);
		expect(
			learningKeys.assessmentResult('user-a', 'a-1').slice(0, listKey.length),
		).toEqual([...listKey]);
		expect(
			learningKeys.assessmentsByProject('user-a', 'p-1').slice(0, listKey.length),
		).toEqual([...listKey]);
	});

	it('活动的键带用户维度，项目键是列表键的后代', () => {
		expect(learningKeys.activities('user-a')).toEqual(['learning', 'activities', 'user-a']);
		expect(learningKeys.activities('user-a')).not.toEqual(learningKeys.activities('user-b'));

		const prefix = learningKeys.activities('user-a');
		expect(learningKeys.activitiesFeed('user-a', 20).slice(0, prefix.length)).toEqual([
			...prefix,
		]);
		expect(
			learningKeys.activitiesByProject('user-a', 'p-1', 6).slice(0, prefix.length),
		).toEqual([...prefix]);
		// limit 进入键：工作台（20）与项目列表（100）不能共用同一份缓存。
		expect(learningKeys.activitiesFeed('user-a', 20)).not.toEqual(
			learningKeys.activitiesFeed('user-a', 100),
		);
	});

	it('按项目查资源的键与全量键不同，但仍是同一前缀的后代', () => {
		const full = learningKeys.resources('user-a');
		const byProject = learningKeys.resourcesByProject('user-a', 'p-1');

		expect(byProject).not.toEqual(full);
		expect(byProject.slice(0, full.length)).toEqual([...full]);
	});

	it('学习计划的区间键带用户与区间，"今天"也进入键', () => {
		expect(learningKeys.studyPlan('user-a')).toEqual(['learning', 'study-plan', 'user-a']);
		expect(learningKeys.studyPlan('user-a')).not.toEqual(learningKeys.studyPlan('user-b'));

		const prefix = learningKeys.studyPlan('user-a');
		const day = learningKeys.plan('user-a', '2026-11-20', '2026-11-20', '2026-11-20');
		expect(day.slice(0, prefix.length)).toEqual([...prefix]);
		// 区间不同、或"今天"不同，都不能共用缓存。
		expect(day).not.toEqual(learningKeys.plan('user-a', '2026-11-21', '2026-11-21', '2026-11-20'));
		expect(day).not.toEqual(learningKeys.plan('user-a', '2026-11-20', '2026-11-20', '2026-11-19'));
	});
});

/* ------------------------------ 护栏 ------------------------------ */

/**
 * 领域名与查询键工厂名并不总是一一对应（例如 `knowledge` 域用
 * `knowledgeNodes` 作为主键工厂），因此这里显式列出映射；缺一个用例就会报错。
 */
const KEY_FACTORY_BY_DOMAIN: Record<string, keyof typeof learningKeys> = {
	projects: 'projects',
	resources: 'resources',
	tasks: 'tasks',
	knowledge: 'knowledgeNodes',
	assessments: 'assessments',
	activities: 'activities',
	studyPlan: 'studyPlan',
};

describe('护栏：后端支撑的领域必须带用户维度', () => {
	for (const domain of API_BACKED_DOMAINS) {
		it(`${domain} 的键模板含用户维度段`, () => {
			const factoryName = KEY_FACTORY_BY_DOMAIN[domain] ?? domain;
			const factory = (learningKeys as unknown as Record<string, unknown>)[factoryName];
			expect(typeof factory).toBe('function');

			const userId = 'identity-under-test';
			const key = (factory as (value: string) => readonly unknown[])(userId);

			expect(key).toContain(userId);
		});
	}

	it('学习查询的公共前缀是 `learning`', () => {
		expect([...LEARNING_KEY_PREFIX]).toEqual(['learning']);
	});
});

/* --------------------------- 切换身份后的数据 --------------------------- */

function makeWrapper(client: QueryClient) {
	return function Wrapper({ children }: { children: ReactNode }) {
		return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
	};
}

describe('切换身份后重新取数', () => {
	beforeEach(() => {
		clearCurrentIdentity();
	});

	it('列表不是上一个身份的数据', async () => {
		setCurrentIdentity('user-a');
		const listProjectsMock = vi.mocked(listProjects);
		// 第一次返回 A 的数据，之后返回 B 的数据：如果缓存串号，
		// 第二次就会直接读到 A 的条目而不是发起新请求。
		listProjectsMock
			.mockResolvedValueOnce([
				projectPayload({ id: 'project-of-a' }) as unknown as LearningProject,
			])
			.mockResolvedValueOnce([
				projectPayload({ id: 'project-of-b' }) as unknown as LearningProject,
			]);

		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const { result } = renderHook(() => useLearningProjects(), {
			wrapper: makeWrapper(client),
		});

		await waitFor(() => expect(result.current.data?.[0]?.id).toBe('project-of-a'));

		act(() => {
			setCurrentIdentity('user-b');
		});

		await waitFor(() => expect(result.current.data?.[0]?.id).toBe('project-of-b'));
		// 两个身份的缓存条目同时存在，但键不同——不会互相覆盖。
		expect(client.getQueryData(learningKeys.projects('user-a'))).toBeDefined();
		expect(client.getQueryData(learningKeys.projects('user-b'))).toBeDefined();
	});
});

/* --------------------------- 任务写操作的失效范围 --------------------------- */

describe('任务写操作的失效范围', () => {
	beforeEach(() => {
		clearCurrentIdentity();
		setCurrentIdentity('user-a');
	});

	it('创建任务后同时失效任务键与项目键（工作台与项目详情的计数跟着刷新）', async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		client.setQueryData(learningKeys.tasks('user-a'), []);
		client.setQueryData(learningKeys.projects('user-a'), []);
		vi.mocked(createTask).mockResolvedValue(
			taskPayload() as unknown as LearningTask,
		);

		const { result } = renderHook(() => useCreateTask(), {
			wrapper: makeWrapper(client),
		});

		await act(async () => {
			await result.current.mutateAsync({ projectId: 'p-1', title: '写摘要' });
		});

		// 任务的读写都用同一个键：失效它就是任务页与项目任务页签同时刷新。
		expect(client.getQueryState(learningKeys.tasks('user-a'))?.isInvalidated).toBe(true);
		// 项目的完成计数由任务派生，同样要刷新。
		expect(client.getQueryState(learningKeys.projects('user-a'))?.isInvalidated).toBe(true);
	});
});

describe('删除项目的失效范围', () => {
	beforeEach(() => {
		clearCurrentIdentity();
		setCurrentIdentity('user-a');
	});

	it('删除项目后同时失效任务键（项目下的任务会随项目一起删除）', async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		client.setQueryData(learningKeys.tasks('user-a'), []);
		client.setQueryData(learningKeys.resources('user-a'), []);
		client.setQueryData(learningKeys.assessments('user-a'), []);
		vi.mocked(deleteProject).mockResolvedValue(undefined);

		const { result } = renderHook(() => useDeleteProject(), {
			wrapper: makeWrapper(client),
		});

		await act(async () => {
			await result.current.mutateAsync('p-1');
		});

		// 服务端会级联删除该项目的任务与评估；缓存不失效的话，工作台会继续显示它们。
		expect(client.getQueryState(learningKeys.tasks('user-a'))?.isInvalidated).toBe(true);
		expect(client.getQueryState(learningKeys.resources('user-a'))?.isInvalidated).toBe(true);
		expect(client.getQueryState(learningKeys.assessments('user-a'))?.isInvalidated).toBe(true);
	});
});

describe('任务更新 / 删除的失效范围', () => {
	beforeEach(() => {
		clearCurrentIdentity();
		setCurrentIdentity('user-a');
	});

	it('更新任务后失效任务键与项目键', async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		client.setQueryData(learningKeys.tasks('user-a'), []);
		client.setQueryData(learningKeys.projects('user-a'), []);
		client.setQueryData(learningKeys.activities('user-a'), []);
		vi.mocked(updateTask).mockResolvedValue(taskPayload() as unknown as LearningTask);

		const { result } = renderHook(() => useUpdateTask(), {
			wrapper: makeWrapper(client),
		});

		await act(async () => {
			await result.current.mutateAsync({ taskId: 't-1', patch: { status: 'done' } });
		});

		expect(client.getQueryState(learningKeys.tasks('user-a'))?.isInvalidated).toBe(true);
		expect(client.getQueryState(learningKeys.projects('user-a'))?.isInvalidated).toBe(true);
		// 更新会写一条活动，活动流必须刷新。
		expect(client.getQueryState(learningKeys.activities('user-a'))?.isInvalidated).toBe(true);
	});

	it('删除任务后失效任务键与项目键', async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		client.setQueryData(learningKeys.tasks('user-a'), []);
		client.setQueryData(learningKeys.projects('user-a'), []);
		client.setQueryData(learningKeys.activities('user-a'), []);
		vi.mocked(deleteTask).mockResolvedValue(undefined);

		const { result } = renderHook(() => useDeleteTask(), {
			wrapper: makeWrapper(client),
		});

		await act(async () => {
			await result.current.mutateAsync('t-1');
		});

		expect(client.getQueryState(learningKeys.tasks('user-a'))?.isInvalidated).toBe(true);
		expect(client.getQueryState(learningKeys.projects('user-a'))?.isInvalidated).toBe(true);
		expect(client.getQueryState(learningKeys.activities('user-a'))?.isInvalidated).toBe(true);
	});
});

describe('知识结构写操作的失效范围', () => {
	beforeEach(() => {
		clearCurrentIdentity();
		setCurrentIdentity('user-a');
	});

	it('创建知识点后同时失效章节、节点、项目与资源四类键', async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		client.setQueryData(learningKeys.chapters('user-a'), []);
		client.setQueryData(learningKeys.knowledgeNodes('user-a'), []);
		client.setQueryData(learningKeys.projects('user-a'), []);
		client.setQueryData(learningKeys.resources('user-a'), []);
		client.setQueryData(learningKeys.assessments('user-a'), []);
		vi.mocked(createKnowledgeNode).mockResolvedValue({
			id: 'n-1',
			chapterId: 'ch-1',
			projectId: 'p-1',
			title: '向量',
			objective: '',
			position: 0,
			prerequisiteIds: [],
			resourceIds: [],
		});

		const { result } = renderHook(() => useCreateKnowledgeNode(), {
			wrapper: makeWrapper(client),
		});

		await act(async () => {
			await result.current.mutateAsync({ chapterId: 'ch-1', title: '向量' });
		});

		expect(client.getQueryState(learningKeys.chapters('user-a'))?.isInvalidated).toBe(true);
		expect(client.getQueryState(learningKeys.knowledgeNodes('user-a'))?.isInvalidated).toBe(
			true,
		);
		// 项目的 knowledgeNodeIds 由节点派生。
		expect(client.getQueryState(learningKeys.projects('user-a'))?.isInvalidated).toBe(true);
		// 资源详情的「关联知识点」读的是节点侧关系。
		expect(client.getQueryState(learningKeys.resources('user-a'))?.isInvalidated).toBe(true);
		// 删除 / 新增节点会改变评估覆盖的知识点。
		expect(client.getQueryState(learningKeys.assessments('user-a'))?.isInvalidated).toBe(true);
	});

	it('删除项目后同时失效章节与节点键（知识结构随项目一起删除）', async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		client.setQueryData(learningKeys.chapters('user-a'), []);
		client.setQueryData(learningKeys.knowledgeNodes('user-a'), []);
		vi.mocked(deleteProject).mockResolvedValue(undefined);

		const { result } = renderHook(() => useDeleteProject(), {
			wrapper: makeWrapper(client),
		});

		await act(async () => {
			await result.current.mutateAsync('p-1');
		});

		expect(client.getQueryState(learningKeys.chapters('user-a'))?.isInvalidated).toBe(true);
		expect(client.getQueryState(learningKeys.knowledgeNodes('user-a'))?.isInvalidated).toBe(
			true,
		);
	});
});

describe('评估写操作的失效范围', () => {
	beforeEach(() => {
		clearCurrentIdentity();
		setCurrentIdentity('user-a');
	});

	it('提交评估后失效评估、知识点与项目三类键', async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		client.setQueryData(learningKeys.assessments('user-a'), []);
		client.setQueryData(learningKeys.knowledgeNodes('user-a'), []);
		client.setQueryData(learningKeys.projects('user-a'), []);
		vi.mocked(submitAssessment).mockResolvedValue({
			assessment: {
				id: 'a-1',
				projectId: 'p-1',
				title: '自测',
				description: '',
				kind: 'quiz',
				status: 'completed',
				knowledgeNodeIds: ['n-1'],
				questionCount: 1,
				score: 1,
				maxScore: 1,
				createdAt: '2026-11-22T00:00:00.000Z',
				updatedAt: '2026-11-22T00:00:00.000Z',
			},
			questions: [],
		});

		const { result } = renderHook(() => useSubmitAssessment(), {
			wrapper: makeWrapper(client),
		});

		await act(async () => {
			await result.current.mutateAsync({
				assessmentId: 'a-1',
				answers: [{ questionId: 'q-1', selectedIndex: 0 }],
			});
		});

		expect(client.getQueryState(learningKeys.assessments('user-a'))?.isInvalidated).toBe(true);
		expect(client.getQueryState(learningKeys.knowledgeNodes('user-a'))?.isInvalidated).toBe(
			true,
		);
		expect(client.getQueryState(learningKeys.projects('user-a'))?.isInvalidated).toBe(true);
	});

	it('创建评估同样失效知识点与项目（覆盖关系会变）', async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		client.setQueryData(learningKeys.knowledgeNodes('user-a'), []);
		client.setQueryData(learningKeys.projects('user-a'), []);
		vi.mocked(createAssessment).mockResolvedValue({
			id: 'a-2',
			projectId: 'p-1',
			title: '新评估',
			description: '',
			kind: 'quiz',
			status: 'draft',
			knowledgeNodeIds: [],
			questionCount: 1,
			createdAt: '2026-11-22T00:00:00.000Z',
			updatedAt: '2026-11-22T00:00:00.000Z',
		});

		const { result } = renderHook(() => useCreateAssessment(), {
			wrapper: makeWrapper(client),
		});

		await act(async () => {
			await result.current.mutateAsync({
				projectId: 'p-1',
				title: '新评估',
				questions: [],
			});
		});

		expect(client.getQueryState(learningKeys.knowledgeNodes('user-a'))?.isInvalidated).toBe(
			true,
		);
		expect(client.getQueryState(learningKeys.projects('user-a'))?.isInvalidated).toBe(true);
	});
});

/* --------------------------- 学习计划写操作的失效范围 --------------------------- */

describe('学习计划写操作的失效范围', () => {
	beforeEach(() => {
		clearCurrentIdentity();
		setCurrentIdentity('user-a');
	});

	/** 当前视图的区间键；失效按公共前缀进行，区间键随之失效。 */
	const planKey = learningKeys.plan('user-a', '2026-11-20', '2026-11-20', '2026-11-20');

	it('安排任务后失效计划键，但不动任务键（任务本身没有变化）', async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		client.setQueryData(learningKeys.plan('user-a', '2026-11-20', '2026-11-20', '2026-11-20'), {
			entries: [],
			summary: null,
			unscheduledTasks: [],
		});
		client.setQueryData(learningKeys.tasks('user-a'), []);
		vi.mocked(scheduleTask).mockResolvedValue(
			planEntryPayload() as unknown as PlanEntry,
		);

		const { result } = renderHook(() => useScheduleTask(), {
			wrapper: makeWrapper(client),
		});

		await act(async () => {
			await result.current.mutateAsync({ taskId: 't-1', plannedDate: '2026-11-20' });
		});

		expect(client.getQueryState(planKey)?.isInvalidated).toBe(true);
		expect(client.getQueryState(learningKeys.tasks('user-a'))?.isInvalidated).toBe(false);
	});

	it('移动安排后失效计划键', async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		client.setQueryData(learningKeys.plan('user-a', '2026-11-20', '2026-11-20', '2026-11-20'), {
			entries: [],
			summary: null,
			unscheduledTasks: [],
		});
		vi.mocked(movePlanEntry).mockResolvedValue(
			planEntryPayload({ plannedDate: '2026-11-21' }) as unknown as PlanEntry,
		);

		const { result } = renderHook(() => useMovePlanEntry(), {
			wrapper: makeWrapper(client),
		});

		await act(async () => {
			await result.current.mutateAsync({ entryId: 'pe-1', plannedDate: '2026-11-21' });
		});

		expect(client.getQueryState(planKey)?.isInvalidated).toBe(true);
	});

	it('取消安排后失效计划键；任务保留且任务缓存不被无谓失效', async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		client.setQueryData(learningKeys.plan('user-a', '2026-11-20', '2026-11-20', '2026-11-20'), {
			entries: [],
			summary: null,
			unscheduledTasks: [],
		});
		client.setQueryData(learningKeys.tasks('user-a'), []);
		vi.mocked(unschedulePlanEntry).mockResolvedValue(undefined);

		const { result } = renderHook(() => useUnschedulePlanEntry(), {
			wrapper: makeWrapper(client),
		});

		await act(async () => {
			await result.current.mutateAsync('pe-1');
		});

		// 候选列表在计划响应里，因此只要计划键失效；任务本身不变。
		expect(client.getQueryState(planKey)?.isInvalidated).toBe(true);
		expect(client.getQueryState(learningKeys.tasks('user-a'))?.isInvalidated).toBe(false);
	});

	it('完成任务后失效计划键（计划条目的完成状态由任务派生）', async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		client.setQueryData(learningKeys.plan('user-a', '2026-11-20', '2026-11-20', '2026-11-20'), {
			entries: [],
			summary: null,
			unscheduledTasks: [],
		});
		client.setQueryData(learningKeys.tasks('user-a'), []);
		vi.mocked(completeTask).mockResolvedValue(taskPayload() as unknown as LearningTask);

		const { result } = renderHook(() => useCompleteLearningTask(), {
			wrapper: makeWrapper(client),
		});

		await act(async () => {
			await result.current.mutateAsync('t-1');
		});

		expect(client.getQueryState(planKey)?.isInvalidated).toBe(true);
		expect(client.getQueryState(learningKeys.tasks('user-a'))?.isInvalidated).toBe(true);
	});

	it('修改项目名后失效计划键（条目上的项目名会变）', async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		client.setQueryData(learningKeys.plan('user-a', '2026-11-20', '2026-11-20', '2026-11-20'), {
			entries: [],
			summary: null,
			unscheduledTasks: [],
		});
		vi.mocked(updateProject).mockResolvedValue(
			projectPayload({ name: '改名后的项目' }) as unknown as LearningProject,
		);

		const { result } = renderHook(() => useUpdateLearningProject(), {
			wrapper: makeWrapper(client),
		});

		await act(async () => {
			await result.current.mutateAsync({ projectId: 'p-1', patch: { name: '改名后的项目' } });
		});

		expect(client.getQueryState(planKey)?.isInvalidated).toBe(true);
	});

	it('重新打开任务后失效计划键（条目回到未完成）', async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		client.setQueryData(learningKeys.plan('user-a', '2026-11-20', '2026-11-20', '2026-11-20'), {
			entries: [],
			summary: null,
			unscheduledTasks: [],
		});
		vi.mocked(setTaskStatus).mockResolvedValue(taskPayload() as unknown as LearningTask);

		const { result } = renderHook(() => useSetLearningTaskStatus(), {
			wrapper: makeWrapper(client),
		});

		await act(async () => {
			await result.current.mutateAsync({ taskId: 't-1', status: 'todo' });
		});

		expect(client.getQueryState(planKey)?.isInvalidated).toBe(true);
	});

	it('创建 / 更新 / 删除任务都会失效计划键（候选与条目字段跟着变）', async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		client.setQueryData(planKey, { entries: [], summary: null, unscheduledTasks: [] });
		vi.mocked(createTask).mockResolvedValue(taskPayload() as unknown as LearningTask);
		vi.mocked(updateTask).mockResolvedValue(taskPayload() as unknown as LearningTask);
		vi.mocked(deleteTask).mockResolvedValue(undefined);

		const createHook = renderHook(() => useCreateTask(), { wrapper: makeWrapper(client) });
		await act(async () => {
			await createHook.result.current.mutateAsync({ projectId: 'p-1', title: '新任务' });
		});
		const updateHook = renderHook(() => useUpdateTask(), { wrapper: makeWrapper(client) });
		await act(async () => {
			await updateHook.result.current.mutateAsync({ taskId: 't-1', patch: { title: '改名' } });
		});
		const deleteHook = renderHook(() => useDeleteTask(), { wrapper: makeWrapper(client) });
		await act(async () => {
			await deleteHook.result.current.mutateAsync('t-1');
		});

		expect(client.getQueryState(planKey)?.isInvalidated).toBe(true);
	});

	it('删除项目会失效计划键（项目下任务的安排一并消失）', async () => {
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		client.setQueryData(learningKeys.plan('user-a', '2026-11-20', '2026-11-20', '2026-11-20'), {
			entries: [],
			summary: null,
			unscheduledTasks: [],
		});
		vi.mocked(deleteProject).mockResolvedValue(undefined);

		const { result } = renderHook(() => useDeleteProject(), {
			wrapper: makeWrapper(client),
		});

		await act(async () => {
			await result.current.mutateAsync('p-1');
		});

		expect(client.getQueryState(planKey)?.isInvalidated).toBe(true);
	});
});
