// @vitest-environment jsdom
/**
 * `ProjectsPage` 的**三态渲染**回归测试。
 *
 * 这一页同时读三个领域（项目 / 任务 / 活动），因此必须能区分：
 *
 * - **加载中**：还在取数，此刻既不能说「还没有学习项目」，也不能说「读不到」；
 * - **失败**：取数失败。此时必须给出错误提示，**绝不能**显示成
 *   「还没有学习项目」——那会把「没查到」说成「实测为 0」；
 * - **空**：真的一个项目都没有。
 *
 * 派生统计（筛选条上的计数）同样分三态：失败时显示「—」，不显示 0。
 *
 * 用例不碰真实后端：三个查询由 hooks 的替身接管，因此三态可以精确构造。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
	ApiNotImplementedError,
	ApiRequestError,
} from '@/api/domain/learning';
import type { DomainAvailability } from '@/api/domain/learning';
import type { LearningProject } from '@/domain/learning';
import { ProjectsPage } from '@/pages/projects/ProjectsPage';
/* ------------------------------ 测试替身 ------------------------------ */

/** 一个查询结果的最小形状。 */
type QueryState = {
	data: unknown[] | undefined;
	isLoading: boolean;
	isError: boolean;
	error: unknown;
	refetch: ReturnType<typeof vi.fn>;
};

function makeQuery(overrides: Partial<QueryState> = {}): QueryState {
	return {
		data: undefined,
		isLoading: false,
		isError: false,
		error: null,
		refetch: vi.fn(),
		...overrides,
	};
}

const mocks = vi.hoisted(() => ({
	projects: makeQuery(),
	tasks: makeQuery(),
	activities: makeQuery(),
	availability: 'mock' as DomainAvailability,
	deleteProject: vi.fn(),
}));

vi.mock('sonner', () => ({
	toast: { success: vi.fn(), error: vi.fn() },
}));

// 会话模块固定为"已登录"：本文件不测登录态，固定它可以让用例不依赖
// 真实 localStorage 与身份模式配置。
vi.mock('@/auth/session', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@/auth/session')>();
	return { ...actual, useSession: () => 'test-user' };
});

vi.mock('@/hooks/use-learning-data', () => ({
	useLearningProjects: () => mocks.projects,
	useLearningTasks: () => mocks.tasks,
	useLearningActivities: () => mocks.activities,
	useDomainAvailability: () => mocks.availability,
	useCreateLearningProject: () => ({ mutateAsync: vi.fn(), isPending: false }),
	useUpdateLearningProject: () => ({ mutateAsync: vi.fn(), isPending: false }),
	useDeleteProject: () => ({ mutateAsync: mocks.deleteProject, isPending: false }),
}));

/* ------------------------------ 测试夹具 ------------------------------ */

const PROJECT: LearningProject = {
	id: 'p-1',
	name: '线性代数',
	goal: '掌握特征值与特征向量',
	description: '',
	subject: '数学',
	status: 'active',
	createdAt: '2026-10-20T00:00:00.000Z',
	updatedAt: '2026-10-20T00:00:00.000Z',
	progress: {
		percent: 40,
		basis: 'mock',
		updatedAt: '2026-10-20T00:00:00.000Z',
		evidenceCount: 2,
		summary: '已有 2 条证据支撑当前进度。',
	},
	resourceIds: [],
	knowledgeNodeIds: [],
	taskIds: [],
	assessmentIds: [],
	mentorSessionIds: [],
	relationsAvailability: {
		resourceIds: 'unavailable',
		knowledgeNodeIds: 'unavailable',
		taskIds: 'unavailable',
		assessmentIds: 'unavailable',
		mentorSessionIds: 'unavailable',
	},
};

function renderPage() {
	return render(
		<MemoryRouter>
			<ProjectsPage />
		</MemoryRouter>,
	);
}

/** 当前渲染出的骨架屏数量。 */
function skeletonCount(container: HTMLElement): number {
	return container.querySelectorAll('[data-slot="skeleton"]').length;
}

beforeEach(() => {
	mocks.projects = makeQuery();
	mocks.tasks = makeQuery({ data: [] });
	mocks.activities = makeQuery({ data: [] });
	mocks.availability = 'mock';
});

afterEach(() => {
	cleanup();
});

/* ------------------------------ 加载中 ------------------------------ */

describe('加载中', () => {
	it('显示骨架屏，不闪现空状态文案', () => {
		mocks.projects = makeQuery({ isLoading: true });
		const { container } = renderPage();

		expect(skeletonCount(container)).toBeGreaterThan(0);
		expect(screen.queryByText('还没有学习项目')).toBeNull();
		expect(screen.queryByTestId('query-error-state')).toBeNull();
	});

	it('筛选条上的计数显示「—」，不显示 0', () => {
		mocks.projects = makeQuery({ isLoading: true });
		renderPage();

		const allFilter = screen.getByTestId('status-filter-all');
		expect(allFilter.textContent).toContain('—');
		expect(allFilter.textContent).not.toContain('0');
		expect(screen.getByTestId('project-list-count').textContent).toContain('正在加载');
	});
});

/* ------------------------------ 错误态 ------------------------------ */

describe('错误态', () => {
	it('给出错误提示，而不是「还没有学习项目」', () => {
		mocks.projects = makeQuery({
			isError: true,
			error: new ApiRequestError('项目列表读取失败', {
				status: 500,
				code: 'internal_error',
			}),
		});
		renderPage();

		expect(screen.getByTestId('query-error-state')).toBeTruthy();
		expect(screen.getByText('项目列表读取失败')).toBeTruthy();
		expect(screen.queryByText('还没有学习项目')).toBeNull();
	});

	it('失败时计数显示「—」，不谎报 0', () => {
		mocks.projects = makeQuery({
			isError: true,
			error: new ApiRequestError('项目列表读取失败', {
				status: 500,
				code: 'internal_error',
			}),
		});
		renderPage();

		expect(screen.getByTestId('status-filter-all').textContent).toContain('—');
		expect(screen.getByTestId('project-list-count').textContent).toContain('项目列表未能载入');
	});

	it('普通失败可以重试', () => {
		mocks.projects = makeQuery({
			isError: true,
			error: new ApiRequestError('项目列表读取失败', {
				status: 500,
				code: 'internal_error',
			}),
		});
		renderPage();

		fireEvent.click(screen.getByText('重试'));
		expect(mocks.projects.refetch).toHaveBeenCalledTimes(1);
	});

	it('该领域尚未接入后端时给出专门提示，且不提供重试', () => {
		mocks.projects = makeQuery({
			isError: true,
			error: new ApiNotImplementedError('projects'),
		});
		renderPage();

		expect(
			screen.getByText('该领域尚未接入真实后端，当前无法提供数据。'),
		).toBeTruthy();
		expect(screen.queryByText('重试')).toBeNull();
		expect(screen.queryByText('还没有学习项目')).toBeNull();
	});
});

/* ------------------------------ api 模式下未接入后端的领域 ------------------------------ */

describe('api 模式下尚未接入后端的领域', () => {
	it('任务 / 活动取数失败时，页面明说「尚未接入真实后端」，而不是只把统计降级成「—」', () => {
		mocks.availability = 'api';
		mocks.projects = makeQuery({ data: [PROJECT] });
		mocks.tasks = makeQuery({
			isError: true,
			error: new ApiNotImplementedError('tasks'),
		});
		mocks.activities = makeQuery({
			isError: true,
			error: new ApiNotImplementedError('activities'),
		});
		renderPage();

		// 关键：用户必须看到「这个领域没有后端接口」这句话。
		// 只把卡片统计换成「—」会让用户误以为「这个项目就是没有任务」。
		expect(
			screen.getByText('该领域尚未接入真实后端，当前无法提供数据。'),
		).toBeTruthy();
		expect(screen.getByTestId('query-error-state')).toBeTruthy();

		// 同时确认统计确实降级成了「—」（两个口径要一起成立）。
		expect(screen.getByTestId('project-card').textContent).toContain('—');

		// 尚未接入后端的领域重试也没有意义，不给重试入口。
		expect(screen.queryByText('重试')).toBeNull();

		// 项目列表本身是取到了的，不能被侧栏失败拖成错误态。
		expect(screen.queryByText('项目列表未能载入')).toBeNull();
	});
});

/* ------------------------------ 空状态 ------------------------------ */

describe('空状态', () => {
	it('一个项目都没有时给出空状态文案', () => {
		mocks.projects = makeQuery({ data: [] });
		renderPage();

		expect(screen.getByTestId('project-list-empty')).toBeTruthy();
		expect(screen.getByText('还没有学习项目')).toBeTruthy();
		expect(screen.queryByTestId('query-error-state')).toBeNull();
	});

	it('筛选没命中时说的是「没有符合条件的项目」，不是「还没有学习项目」', () => {
		mocks.projects = makeQuery({ data: [PROJECT] });
		renderPage();

		fireEvent.click(screen.getByTestId('status-filter-completed'));

		expect(screen.getByText('没有符合条件的项目')).toBeTruthy();
		expect(screen.queryByText('还没有学习项目')).toBeNull();
	});
});

/* ------------------------------ 正常态 ------------------------------ */

describe('正常态', () => {
	it('渲染项目列表与计数', () => {
		mocks.projects = makeQuery({ data: [PROJECT] });
		renderPage();

		expect(screen.getByText('线性代数')).toBeTruthy();
		expect(screen.getByTestId('project-list-count').textContent).toContain('共 1 个项目');
		expect(screen.getByTestId('status-filter-all').textContent).toContain('1');
	});

	it('来源标注在页面底部', () => {
		mocks.projects = makeQuery({ data: [PROJECT] });
		renderPage();

		const notice = screen.getByTestId('source-notice');
		expect(notice.textContent).toContain('演示数据');
		expect(notice.textContent).toContain(
			'项目进度与证据条数来自演示数据集，不是真实测量结果。',
		);
	});
});

/* ------------------------------ 最近活动 ------------------------------ */

describe('项目卡片的最近活动', () => {
	it('展示该项目最近一条活动', () => {
		mocks.projects = makeQuery({ data: [PROJECT] });
		mocks.activities = makeQuery({
			data: [
				{
					id: 'act-1',
					projectId: 'p-1',
					projectName: '线性代数',
					kind: 'task',
					title: '完成了任务「读第 2 章」',
					detail: '任务已标记为完成',
					occurredAt: '2026-11-22T00:00:00.000Z',
				},
			],
		});
		renderPage();

		expect(screen.getByTestId('project-card').textContent).toContain(
			'完成了任务「读第 2 章」',
		);
	});

	it('活动取数失败时不显示成「没有活动」', () => {
		mocks.projects = makeQuery({ data: [PROJECT] });
		mocks.activities = makeQuery({
			isError: true,
			error: new ApiNotImplementedError('activities'),
		});
		renderPage();

		expect(screen.getByTestId('project-card').textContent).not.toContain('暂无活动');
	});
});

/* ------------------------------ 删除项目 ------------------------------ */

describe('删除项目', () => {
	beforeEach(() => {
		mocks.projects = makeQuery({ data: [PROJECT] });
		mocks.deleteProject.mockReset();
	});

	it('卡片上有低干扰的删除入口', () => {
		renderPage();

		expect(screen.getByRole('button', { name: /删除项目 线性代数/ })).toBeTruthy();
	});

	it('点击删除先弹确认框，取消不会调用删除', () => {
		renderPage();

		fireEvent.click(screen.getByRole('button', { name: /删除项目 线性代数/ }));
		expect(screen.getByText(/确定删除「线性代数」吗/)).toBeTruthy();

		fireEvent.click(screen.getByRole('button', { name: '取消' }));

		expect(mocks.deleteProject).not.toHaveBeenCalled();
		expect(screen.queryByText(/确定删除「线性代数」吗/)).toBeNull();
	});

	it('确认后调用删除接口，并关闭确认框', async () => {
		mocks.deleteProject.mockResolvedValue(undefined);
		renderPage();

		fireEvent.click(screen.getByRole('button', { name: /删除项目 线性代数/ }));
		fireEvent.click(screen.getByRole('button', { name: '确认删除' }));

		await waitFor(() => expect(mocks.deleteProject).toHaveBeenCalledWith(PROJECT.id));
		await waitFor(() => expect(screen.queryByText(/确定删除「线性代数」吗/)).toBeNull());
	});

	it('删除失败时保留确认框并提示，不静默失败', async () => {
		mocks.deleteProject.mockRejectedValue(new Error('network down'));
		renderPage();

		fireEvent.click(screen.getByRole('button', { name: /删除项目 线性代数/ }));
		fireEvent.click(screen.getByRole('button', { name: '确认删除' }));

		await waitFor(() => expect(mocks.deleteProject).toHaveBeenCalled());
		// 失败后对话框仍在：用户可以重试或取消。
		expect(screen.getByText(/确定删除「线性代数」吗/)).toBeTruthy();
	});
});
