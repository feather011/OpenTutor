// @vitest-environment jsdom
/**
 * 学习任务页（`/tasks`）的行为回归。
 *
 * 这一页把任务从「占位模块」升级为真正可用的跨项目任务管理页面，因此用例
 * 覆盖三类事实：
 *
 * 1. **三态**：加载中不闪现空状态、失败走错误态而不是说「还没有任务」、
 *    真空状态才显示空文案；
 * 2. **筛选**：状态与项目筛选写进 URL，筛选没命中时说「没有符合条件」；
 * 3. **写操作**：新建 / 编辑 / 删除都真正调用数据层，删除必须先确认，
 *    失败时保留确认框而不是静默吞掉。
 *
 * 用例不碰真实后端：hooks 的替身接管全部取数。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiRequestError } from '@/api/domain/learning';
import type { DomainAvailability } from '@/api/domain/learning';
import type { LearningProject, LearningTask } from '@/domain/learning';
import { TasksPage } from '@/pages/tasks/TasksPage';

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
	tasks: makeQuery(),
	projects: makeQuery(),
	availability: 'mock' as DomainAvailability,
	createTask: vi.fn(),
	updateTask: vi.fn(),
	deleteTask: vi.fn(),
}));

vi.mock('sonner', () => ({
	toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/auth/session', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@/auth/session')>();
	return { ...actual, useSession: () => 'test-user' };
});

vi.mock('@/hooks/use-learning-data', () => ({
	useLearningTasks: () => mocks.tasks,
	useLearningProjects: () => mocks.projects,
	useDomainAvailability: () => mocks.availability,
	useCreateTask: () => ({ mutateAsync: mocks.createTask, isPending: false }),
	useUpdateTask: () => ({ mutateAsync: mocks.updateTask, isPending: false }),
	useDeleteTask: () => ({ mutateAsync: mocks.deleteTask, isPending: false }),
	useCompleteLearningTask: () => ({ mutate: vi.fn(), isPending: false, variables: undefined }),
	useSetLearningTaskStatus: () => ({ mutate: vi.fn(), isPending: false, variables: undefined }),
}));

/* ------------------------------ 测试夹具 ------------------------------ */

const PROJECT: LearningProject = {
	id: 'p-1',
	name: '线性代数',
	goal: '掌握特征值',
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

const SECOND_PROJECT: LearningProject = {
	...PROJECT,
	id: 'p-2',
	name: '中国近代史',
	subject: '历史',
};

function task(overrides: Partial<LearningTask> = {}): LearningTask {
	return {
		id: 't-1',
		projectId: 'p-1',
		title: '完成第 2 章习题',
		detail: '',
		status: 'todo',
		priority: 'normal',
		estimatedMinutes: 30,
		createdAt: '2026-10-20T00:00:00.000Z',
		knowledgeNodeIds: [],
		...overrides,
	};
}

function renderPage(initialPath = '/tasks') {
	return render(
		<MemoryRouter initialEntries={[initialPath]}>
			<TasksPage />
		</MemoryRouter>,
	);
}

beforeEach(() => {
	mocks.tasks = makeQuery({ data: [] });
	mocks.projects = makeQuery({ data: [PROJECT, SECOND_PROJECT] });
	mocks.availability = 'mock';
	mocks.createTask.mockReset();
	mocks.updateTask.mockReset();
	mocks.deleteTask.mockReset();
});

afterEach(() => {
	cleanup();
});

/* ------------------------------ 三态 ------------------------------ */

describe('三态', () => {
	it('加载中显示加载文案，不闪现空状态', () => {
		mocks.tasks = makeQuery({ isLoading: true });
		renderPage();

		expect(screen.getByTestId('task-list-loading')).toBeTruthy();
		expect(screen.queryByText('还没有学习任务')).toBeNull();
		expect(screen.queryByTestId('query-error-state')).toBeNull();
	});

	it('加载中计数显示「—」，不谎报 0', () => {
		mocks.tasks = makeQuery({ isLoading: true });
		renderPage();

		expect(screen.getByTestId('task-status-filter-all').textContent).toContain('—');
		expect(screen.getByTestId('task-list-count').textContent).toContain('正在加载');
	});

	it('失败时走错误态，而不是说「还没有任务」', () => {
		mocks.tasks = makeQuery({
			isError: true,
			error: new ApiRequestError('任务列表读取失败', {
				status: 500,
				code: 'internal_error',
			}),
		});
		renderPage();

		expect(screen.getByTestId('query-error-state')).toBeTruthy();
		expect(screen.getByText('任务列表读取失败')).toBeTruthy();
		expect(screen.queryByText('还没有学习任务')).toBeNull();
		expect(screen.getByTestId('task-list-count').textContent).toContain('任务数量暂不可用');
	});

	it('失败时可重试', () => {
		mocks.tasks = makeQuery({
			isError: true,
			error: new ApiRequestError('任务列表读取失败', {
				status: 500,
				code: 'internal_error',
			}),
		});
		renderPage();

		fireEvent.click(screen.getByText('重试'));

		expect(mocks.tasks.refetch).toHaveBeenCalledTimes(1);
	});

	it('真的没有任务时给出空状态', () => {
		renderPage();

		expect(screen.getByTestId('task-list-empty')).toBeTruthy();
		expect(screen.getByText('还没有学习任务')).toBeTruthy();
	});
});

/* ------------------------------ 列表与筛选 ------------------------------ */

describe('列表与筛选', () => {
	const TASKS = [
		task({ id: 't-todo', title: '写摘要', status: 'todo' }),
		task({ id: 't-doing', title: '推导特征值', status: 'in-progress' }),
		task({ id: 't-done', title: '读第 1 章', status: 'done', projectId: 'p-2' }),
	];

	beforeEach(() => {
		mocks.tasks = makeQuery({ data: TASKS });
	});

	it('渲染全部任务与计数', () => {
		renderPage();

		expect(screen.getByText('写摘要')).toBeTruthy();
		expect(screen.getByText('推导特征值')).toBeTruthy();
		expect(screen.getByText('读第 1 章')).toBeTruthy();
		expect(screen.getByTestId('task-list-count').textContent).toContain('共 3 项任务');
		expect(screen.getByTestId('task-status-filter-all').textContent).toContain('3');
	});

	it('按状态筛选：只看已完成', () => {
		renderPage();

		fireEvent.click(screen.getByTestId('task-status-filter-done'));

		expect(screen.getByText('读第 1 章')).toBeTruthy();
		expect(screen.queryByText('写摘要')).toBeNull();
		expect(screen.getByTestId('task-list-count').textContent).toContain('当前显示 1 项');
	});

	it('按状态筛选没命中时说「没有符合条件」，不是「还没有任务」', () => {
		mocks.tasks = makeQuery({ data: [task({ status: 'todo' })] });
		renderPage();

		fireEvent.click(screen.getByTestId('task-status-filter-done'));

		expect(screen.getByText('没有符合条件的任务')).toBeTruthy();
		expect(screen.queryByText('还没有学习任务')).toBeNull();
	});

	it('项目筛选来自 URL，并且只显示该项目的任务', () => {
		renderPage('/tasks?project=p-2');

		expect(screen.getByText('读第 1 章')).toBeTruthy();
		expect(screen.queryByText('写摘要')).toBeNull();
	});

	it('筛选条件全部无效时提供清除入口', () => {
		renderPage('/tasks?status=done&project=p-1');

		expect(screen.getByText('没有符合条件的任务')).toBeTruthy();

		fireEvent.click(screen.getByText('清除筛选'));

		expect(screen.getByText('写摘要')).toBeTruthy();
	});
});

/* ------------------------------ 新建 / 编辑 ------------------------------ */

describe('新建与编辑', () => {
	beforeEach(() => {
		mocks.tasks = makeQuery({ data: [task()] });
	});

	it('新建任务：默认带上当前项目筛选，提交调用创建', async () => {
		mocks.createTask.mockResolvedValue(task({ id: 't-new' }));
		renderPage('/tasks?project=p-2');

		fireEvent.click(screen.getByTestId('task-create-button'));
		fireEvent.change(screen.getByLabelText('任务标题'), {
			target: { value: '整理笔记' },
		});
		fireEvent.click(screen.getByRole('button', { name: '创建任务' }));

		await waitFor(() =>
			expect(mocks.createTask).toHaveBeenCalledWith(
				expect.objectContaining({ projectId: 'p-2', title: '整理笔记' }),
			),
		);
	});

	it('新建设有项目时给出错误提示，不提交', async () => {
		mocks.projects = makeQuery({ data: [] });
		renderPage();

		fireEvent.click(screen.getByTestId('task-create-button'));
		fireEvent.change(screen.getByLabelText('任务标题'), {
			target: { value: '整理笔记' },
		});
		fireEvent.click(screen.getByRole('button', { name: '创建任务' }));

		await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('所属学习项目'));
		expect(mocks.createTask).not.toHaveBeenCalled();
	});

	it('编辑任务：表单预填，提交调用更新', async () => {
		mocks.updateTask.mockResolvedValue(task({ title: '完成第 2 章习题（修订）' }));
		renderPage();

		fireEvent.click(screen.getByRole('button', { name: /编辑「完成第 2 章习题」/ }));
		expect((screen.getByLabelText('任务标题') as HTMLInputElement).value).toBe(
			'完成第 2 章习题',
		);

		fireEvent.change(screen.getByLabelText('任务标题'), {
			target: { value: '完成第 2 章习题（修订）' },
		});
		fireEvent.click(screen.getByRole('button', { name: '保存修改' }));

		await waitFor(() =>
			expect(mocks.updateTask).toHaveBeenCalledWith(
				expect.objectContaining({
					taskId: 't-1',
					patch: expect.objectContaining({ title: '完成第 2 章习题（修订）' }),
				}),
			),
		);
	});

	it('编辑时清空截止日期发送 null（与「不修改」区分）', async () => {
		mocks.tasks = makeQuery({ data: [task({ dueDate: '2026-12-01' })] });
		mocks.updateTask.mockResolvedValue(task());
		renderPage();

		fireEvent.click(screen.getByRole('button', { name: /编辑「完成第 2 章习题」/ }));
		fireEvent.change(screen.getByLabelText('截止日期'), { target: { value: '' } });
		fireEvent.click(screen.getByRole('button', { name: '保存修改' }));

		await waitFor(() =>
			expect(mocks.updateTask).toHaveBeenCalledWith(
				expect.objectContaining({
					patch: expect.objectContaining({ dueDate: null }),
				}),
			),
		);
	});

	it('保存失败时提示原因，对话框保留', async () => {
		mocks.updateTask.mockRejectedValue(
			new ApiRequestError('任务标题不能为空', { status: 422, code: 'invalid_input' }),
		);
		renderPage();

		fireEvent.click(screen.getByRole('button', { name: /编辑「完成第 2 章习题」/ }));
		fireEvent.click(screen.getByRole('button', { name: '保存修改' }));

		await waitFor(() =>
			expect(screen.getByRole('alert').textContent).toContain('任务标题不能为空'),
		);
		expect(screen.getByRole('button', { name: '保存修改' })).toBeTruthy();
	});
});

/* ------------------------------ 项目筛选不可用 ------------------------------ */

describe('项目领域取数失败', () => {
	it('说明项目筛选为何不可用，而不是静默隐藏筛选', () => {
		mocks.tasks = makeQuery({ data: [task()] });
		mocks.projects = makeQuery({
			isError: true,
			error: new ApiRequestError('项目列表读取失败', {
				status: 500,
				code: 'internal_error',
			}),
		});
		renderPage();

		expect(screen.getByText('项目列表未能载入，按项目筛选暂不可用。')).toBeTruthy();
		// 任务本身仍然展示：项目取不到不该把任务页拖成错误态。
		expect(screen.getByText('完成第 2 章习题')).toBeTruthy();
	});
});

/* ------------------------------ 删除 ------------------------------ */

describe('删除', () => {
	beforeEach(() => {
		mocks.tasks = makeQuery({ data: [task()] });
	});

	it('删除前必须确认，取消不调用删除', () => {
		renderPage();

		fireEvent.click(screen.getByRole('button', { name: /删除「完成第 2 章习题」/ }));
		expect(screen.getByText(/确定删除「完成第 2 章习题」吗/)).toBeTruthy();

		fireEvent.click(screen.getByRole('button', { name: '取消' }));

		expect(mocks.deleteTask).not.toHaveBeenCalled();
		expect(screen.queryByText(/确定删除「完成第 2 章习题」吗/)).toBeNull();
	});

	it('确认后调用删除并关闭确认框', async () => {
		mocks.deleteTask.mockResolvedValue(undefined);
		renderPage();

		fireEvent.click(screen.getByRole('button', { name: /删除「完成第 2 章习题」/ }));
		fireEvent.click(screen.getByRole('button', { name: '确认删除' }));

		await waitFor(() => expect(mocks.deleteTask).toHaveBeenCalledWith('t-1'));
		await waitFor(() =>
			expect(screen.queryByText(/确定删除「完成第 2 章习题」吗/)).toBeNull(),
		);
	});

	it('删除失败时保留确认框并提示，不静默失败', async () => {
		mocks.deleteTask.mockRejectedValue(new Error('network down'));
		renderPage();

		fireEvent.click(screen.getByRole('button', { name: /删除「完成第 2 章习题」/ }));
		fireEvent.click(screen.getByRole('button', { name: '确认删除' }));

		await waitFor(() => expect(mocks.deleteTask).toHaveBeenCalled());
		expect(screen.getByText(/确定删除「完成第 2 章习题」吗/)).toBeTruthy();
	});
});

/* ------------------------------ 来源标注 ------------------------------ */

describe('来源标注', () => {
	it('页面底部标注任务领域的来源', () => {
		mocks.tasks = makeQuery({ data: [task()] });
		renderPage();

		const notice = screen.getByTestId('source-notice');
		expect(notice.textContent).toContain('演示数据');
	});
});
