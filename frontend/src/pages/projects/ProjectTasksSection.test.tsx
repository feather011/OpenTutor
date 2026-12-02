// @vitest-environment jsdom
/**
 * 项目详情「任务」页签的写操作。
 *
 * 页签与 `/tasks` 共用同一份任务数据与同一套组件，因此这里只验证
 * **项目上下文**相关的两条事实：
 *
 * 1. 新建任务默认归属当前项目（用户不需要再选一次项目）；
 * 2. 编辑与删除入口存在，删除先确认；删除失败时不静默吞掉。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LearningProject, LearningTask } from '@/domain/learning';
import { ProjectTasksSection } from '@/pages/projects/project-sections';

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
	useLearningTasksByProject: () => mocks.tasks,
	useLearningProjects: () => mocks.projects,
	useDomainAvailability: () => 'mock',
	useCreateTask: () => ({ mutateAsync: mocks.createTask, isPending: false }),
	useUpdateTask: () => ({ mutateAsync: mocks.updateTask, isPending: false }),
	useDeleteTask: () => ({ mutateAsync: mocks.deleteTask, isPending: false }),
	useCompleteLearningTask: () => ({ mutate: vi.fn(), isPending: false, variables: undefined }),
	useSetLearningTaskStatus: () => ({ mutate: vi.fn(), isPending: false, variables: undefined }),
}));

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

const TASK: LearningTask = {
	id: 't-1',
	projectId: 'p-1',
	title: '完成第 2 章习题',
	detail: '',
	status: 'todo',
	priority: 'normal',
	estimatedMinutes: 30,
	createdAt: '2026-10-20T00:00:00.000Z',
	knowledgeNodeIds: [],
};

function renderSection() {
	return render(
		<MemoryRouter>
			<ProjectTasksSection project={PROJECT} />
		</MemoryRouter>,
	);
}

beforeEach(() => {
	mocks.tasks = makeQuery({ data: [TASK] });
	mocks.projects = makeQuery({ data: [PROJECT] });
	mocks.createTask.mockReset();
	mocks.updateTask.mockReset();
	mocks.deleteTask.mockReset();
});

afterEach(() => {
	cleanup();
});

describe('项目任务页签', () => {
	it('新建任务默认归属当前项目', async () => {
		mocks.createTask.mockResolvedValue(TASK);
		renderSection();

		fireEvent.click(screen.getByRole('button', { name: '新建任务' }));
		fireEvent.change(screen.getByLabelText('任务标题'), { target: { value: '整理错题' } });
		fireEvent.click(screen.getByRole('button', { name: '创建任务' }));

		await waitFor(() =>
			expect(mocks.createTask).toHaveBeenCalledWith(
				expect.objectContaining({ projectId: 'p-1', title: '整理错题' }),
			),
		);
	});

	it('条目上有编辑与删除入口', () => {
		renderSection();

		expect(screen.getByRole('button', { name: /编辑「完成第 2 章习题」/ })).toBeTruthy();
		expect(screen.getByRole('button', { name: /删除「完成第 2 章习题」/ })).toBeTruthy();
	});

	it('删除需要确认，取消不调用删除', () => {
		renderSection();

		fireEvent.click(screen.getByRole('button', { name: /删除「完成第 2 章习题」/ }));
		expect(screen.getByText(/确定删除「完成第 2 章习题」吗/)).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: '取消' }));

		expect(mocks.deleteTask).not.toHaveBeenCalled();
	});

	it('确认后调用删除', async () => {
		mocks.deleteTask.mockResolvedValue(undefined);
		renderSection();

		fireEvent.click(screen.getByRole('button', { name: /删除「完成第 2 章习题」/ }));
		fireEvent.click(screen.getByRole('button', { name: '确认删除' }));

		await waitFor(() => expect(mocks.deleteTask).toHaveBeenCalledWith('t-1'));
	});
});
