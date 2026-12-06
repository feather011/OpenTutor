// @vitest-environment jsdom
/**
 * 项目评估页签：列表、空状态、新建入口与删除确认。
 *
 * 作答与结果在 `/assessments/:id`（另有 `AssessmentPage.test.tsx` 覆盖），
 * 这里只验证页签本身的入口与数据状态是否如实。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiRequestError } from '@/api/domain/learning';
import type { Assessment, KnowledgeNode, LearningProject } from '@/domain/learning';
import { ProjectAssessmentsSection } from '@/pages/projects/project-sections';

type QueryState = {
	data: unknown;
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
	assessments: makeQuery(),
	nodes: makeQuery(),
	deleteAssessment: vi.fn(),
	createAssessment: vi.fn(),
	updateAssessment: vi.fn(),
}));

vi.mock('sonner', () => ({
	toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/auth/session', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@/auth/session')>();
	return { ...actual, useSession: () => 'test-user' };
});

vi.mock('@/hooks/use-learning-data', () => ({
	useLearningAssessmentsByProject: () => mocks.assessments,
	useLearningKnowledgeNodesByProject: () => mocks.nodes,
	useLearningKnowledgeNodes: () => makeQuery({ data: [] }),
	useAssessmentDetail: () => makeQuery({ data: null }),
	useDomainAvailability: () => 'mock',
	useDeleteAssessment: () => ({ mutateAsync: mocks.deleteAssessment, isPending: false }),
	useCreateAssessment: () => ({ mutateAsync: mocks.createAssessment, isPending: false }),
	useUpdateAssessment: () => ({ mutateAsync: mocks.updateAssessment, isPending: false }),
}));

const PROJECT: LearningProject = {
	id: 'p-1',
	name: '线性代数',
	goal: '',
	description: '',
	subject: '数学',
	status: 'active',
	createdAt: '2026-10-20T00:00:00.000Z',
	updatedAt: '2026-10-20T00:00:00.000Z',
	progress: {
		percent: 0,
		basis: 'mock',
		updatedAt: '2026-10-20T00:00:00.000Z',
		evidenceCount: 0,
		summary: '暂无学习证据。',
	},
	resourceIds: [],
	knowledgeNodeIds: [],
	taskIds: [],
	assessmentIds: [],
	mentorSessionIds: [],
	relationsAvailability: {
		resourceIds: 'available',
		knowledgeNodeIds: 'available',
		taskIds: 'unavailable',
		assessmentIds: 'available',
		mentorSessionIds: 'unavailable',
	},
};

function assessment(overrides: Partial<Assessment> = {}): Assessment {
	return {
		id: 'a-1',
		projectId: 'p-1',
		title: '第 2 章自测',
		description: '',
		kind: 'quiz',
		status: 'draft',
		knowledgeNodeIds: ['n-1'],
		questionCount: 2,
		createdAt: '2026-10-20T00:00:00.000Z',
		updatedAt: '2026-10-20T00:00:00.000Z',
		...overrides,
	};
}

class ResizeObserverStub {
	observe(): void {}
	unobserve(): void {}
	disconnect(): void {}
}

function renderSection(initialPath = '/projects/p-1/assessments') {
	return render(
		<MemoryRouter initialEntries={[initialPath]}>
			<ProjectAssessmentsSection project={PROJECT} />
		</MemoryRouter>,
	);
}

beforeEach(() => {
	vi.stubGlobal('ResizeObserver', ResizeObserverStub);
	mocks.assessments = makeQuery({ data: [] });
	mocks.nodes = makeQuery({ data: [] });
	mocks.deleteAssessment.mockReset();
	mocks.createAssessment.mockReset();
	mocks.updateAssessment.mockReset();
});

afterEach(() => {
	cleanup();
});

describe('项目评估页签', () => {
	it('没有评估时给出空状态与创建入口', () => {
		renderSection();

		expect(screen.getByTestId('assessment-list-empty')).toBeTruthy();
		expect(screen.getByText('还没有评估记录')).toBeTruthy();
		expect(screen.getByTestId('assessment-create')).toBeTruthy();
	});

	it('取数失败时走错误态，而不是说「还没有评估记录」', () => {
		mocks.assessments = makeQuery({
			isError: true,
			error: new ApiRequestError('评估列表读取失败', {
				status: 500,
				code: 'internal_error',
			}),
		});
		renderSection();

		expect(screen.getByTestId('query-error-state')).toBeTruthy();
		expect(screen.queryByText('还没有评估记录')).toBeNull();
	});

	it('草稿显示「开始作答」，已完成显示得分与「查看结果」', () => {
		mocks.assessments = makeQuery({
			data: [
				assessment(),
				assessment({
					id: 'a-2',
					title: '已完成评估',
					status: 'completed',
					score: 4,
					maxScore: 5,
					completedAt: '2026-10-21T00:00:00.000Z',
				}),
			],
		});
		renderSection();

		expect(screen.getByText('开始作答')).toBeTruthy();
		expect(screen.getByText('查看结果')).toBeTruthy();
		expect(screen.getByText('4 / 5')).toBeTruthy();
		expect(screen.getByText('待作答')).toBeTruthy();
		expect(screen.getByText('已完成')).toBeTruthy();
	});

	it('删除评估需要确认，并说明连带影响', async () => {
		mocks.assessments = makeQuery({ data: [assessment()] });
		mocks.deleteAssessment.mockResolvedValue(undefined);
		renderSection();

		fireEvent.click(screen.getByRole('button', { name: /删除「第 2 章自测」/ }));
		expect(screen.getByText(/题目与作答记录会一并删除/)).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: '确认删除' }));

		await waitFor(() => expect(mocks.deleteAssessment).toHaveBeenCalledWith('a-1'));
	});

	it('新建评估打开表单', () => {
		renderSection();

		fireEvent.click(screen.getByTestId('assessment-create'));

		expect(screen.getByRole('dialog')).toBeTruthy();
		expect(screen.getByLabelText('评估标题')).toBeTruthy();
	});

	it('从路径步骤进入时预选知识点', () => {
		mocks.nodes = makeQuery({
			data: [
				{
					id: 'n-1',
					chapterId: 'c-1',
					projectId: 'p-1',
					title: '阅读第一段',
					objective: '',
					position: 0,
					prerequisiteIds: [],
					resourceIds: [],
				} satisfies KnowledgeNode,
			],
		});
		renderSection('/projects/p-1/assessments?nodeId=n-1&create=1');

		expect(screen.getByRole('dialog')).toBeTruthy();
		const checkbox = screen.getByRole('checkbox', {
			name: '覆盖知识点「阅读第一段」',
		});
		expect(checkbox.getAttribute('aria-checked')).toBe('true');
	});
});
