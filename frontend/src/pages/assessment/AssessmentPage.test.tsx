// @vitest-environment jsdom
/**
 * 评估作答与结果页。
 *
 * 覆盖两条主路径：
 *
 * 1. **草稿**：逐题作答，全部答完才能提交；提交载荷是题目 id + 选项下标。
 * 2. **已完成**：结果视图标出正确答案与本人选择，并显示每题得分。
 *
 * 也验证「未找到」与取数失败的区分——把失败说成不存在会让用户以为链接坏了。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiRequestError } from '@/api/domain/learning';
import type { Assessment, AssessmentDetail, AssessmentResult } from '@/domain/learning';
import { todayKey } from '@/lib/calendar-date';
import { AssessmentPage } from '@/pages/assessment/AssessmentPage';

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
	detail: makeQuery(),
	result: makeQuery(),
	nodes: makeQuery(),
	projects: makeQuery(),
	submit: vi.fn(),
	collect: vi.fn(),
	review: vi.fn(),
	bankItems: makeQuery({ data: [] }),
	resultEnabled: false,
}));

vi.mock('sonner', () => ({
	toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/auth/session', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@/auth/session')>();
	return { ...actual, useSession: () => 'test-user' };
});

vi.mock('@/hooks/use-learning-data', () => ({
	useAssessmentDetail: () => mocks.detail,
	useAssessmentResult: (_id: string, enabled: boolean) => {
		mocks.resultEnabled = enabled;
		return mocks.result;
	},
	useLearningKnowledgeNodes: () => mocks.nodes,
	useLearningProjects: () => mocks.projects,
	useDomainAvailability: () => 'mock',
	useSubmitAssessment: () => ({ mutateAsync: mocks.submit, isPending: false }),
	useCollectQuestion: () => ({ mutateAsync: mocks.collect, isPending: false }),
	useAddReviewItem: () => ({ mutateAsync: mocks.review, isPending: false }),
	useQuestionBankItems: () => mocks.bankItems,
}));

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

const DRAFT: AssessmentDetail = {
	assessment: assessment(),
	questions: [
		{
			id: 'q-1',
			position: 1,
			kind: 'single-choice',
			prompt: '1+1=?',
			options: ['1', '2'],
			points: 2,
		},
		{
			id: 'q-2',
			position: 2,
			kind: 'true-false',
			prompt: '矩阵乘法可交换。',
			options: ['正确', '错误'],
			points: 1,
		},
	],
};

const COMPLETED: AssessmentDetail = {
	assessment: assessment({ status: 'completed', score: 2, maxScore: 3, completedAt: '2026-10-21T00:00:00.000Z' }),
	questions: DRAFT.questions,
};

const RESULT: AssessmentResult = {
	assessment: COMPLETED.assessment,
	questions: [
		{
			questionId: 'q-1',
			position: 1,
			kind: 'single-choice',
			prompt: '1+1=?',
			options: ['1', '2'],
			correctIndex: 1,
			selectedIndex: 1,
			isCorrect: true,
			points: 2,
			pointsAwarded: 2,
		},
		{
			questionId: 'q-2',
			position: 2,
			kind: 'true-false',
			prompt: '矩阵乘法可交换。',
			options: ['正确', '错误'],
			correctIndex: 1,
			selectedIndex: 0,
			isCorrect: false,
			points: 1,
			pointsAwarded: 0,
		},
	],
};

function LocationStub() {
	const location = useLocation();
	return <p data-testid="location">{location.pathname}</p>;
}

function renderPage() {
	return render(
		<MemoryRouter initialEntries={['/assessments/a-1']}>
			<AssessmentPage />
			<LocationStub />
		</MemoryRouter>,
	);
}

beforeEach(() => {
	mocks.detail = makeQuery({ data: DRAFT });
	mocks.result = makeQuery({ data: RESULT });
	mocks.nodes = makeQuery({ data: [] });
	mocks.projects = makeQuery({ data: [] });
	mocks.bankItems = makeQuery({ data: [] });
	mocks.submit.mockReset();
	mocks.collect.mockReset();
	mocks.review.mockReset();
	mocks.resultEnabled = false;
});

afterEach(() => {
	cleanup();
});

describe('作答', () => {
	it('全部答完才能提交，提交载荷是题目 id 与选项下标', async () => {
		mocks.submit.mockResolvedValue(RESULT);
		renderPage();

		const submit = screen.getByTestId('assessment-submit') as HTMLButtonElement;
		expect(submit.disabled).toBe(true);

		fireEvent.click(screen.getByLabelText('第 1 题选项 2：2'));
		fireEvent.click(screen.getByLabelText('第 2 题选项 1：正确'));

		await waitFor(() => expect(submit.disabled).toBe(false));
		fireEvent.click(submit);

		await waitFor(() =>
			expect(mocks.submit).toHaveBeenCalledWith({
				assessmentId: 'a-1',
				answers: [
					{ questionId: 'q-1', selectedIndex: 1 },
					{ questionId: 'q-2', selectedIndex: 0 },
				],
			}),
		);
	});

	it('提交失败时显示原因，不假装成功', async () => {
		mocks.submit.mockRejectedValue(
			new ApiRequestError('需要回答全部题目后才能提交', {
				status: 422,
				code: 'invalid_input',
			}),
		);
		renderPage();

		fireEvent.click(screen.getByLabelText('第 1 题选项 2：2'));
		fireEvent.click(screen.getByLabelText('第 2 题选项 1：正确'));
		fireEvent.click(screen.getByTestId('assessment-submit'));

		await waitFor(() =>
			expect(screen.getByRole('alert').textContent).toContain('需要回答全部题目后才能提交'),
		);
	});

	it('草稿不请求结果', () => {
		renderPage();

		expect(mocks.resultEnabled).toBe(false);
	});
});

describe('结果', () => {
	beforeEach(() => {
		mocks.detail = makeQuery({ data: COMPLETED });
	});

	it('显示得分、正确答案与本人选择', () => {
		renderPage();

		expect(screen.getByTestId('assessment-result')).toBeTruthy();
		expect(screen.getByText('2 / 3 分')).toBeTruthy();
		expect(screen.getByText('回答正确。')).toBeTruthy();
		expect(screen.getByText('回答错误。')).toBeTruthy();
		expect(screen.getAllByText(/正确答案/).length).toBe(2);
		expect(screen.getAllByText(/你的选择/).length).toBe(2);
	});

	it('失效来源只显示失效标记，不显示原文', () => {
		mocks.result = makeQuery({
			data: {
				...RESULT,
				questions: [
					{
						...RESULT.questions[0],
						source: {
							citations: [
								{
									resourceId: 'r-1',
									paragraphId: 'p1',
									quote: '',
									sourceName: '',
									available: false,
								},
							],
						},
					},
					RESULT.questions[1],
				],
			},
		});
		renderPage();

		expect(screen.getByText(/来源已失效/)).toBeTruthy();
		expect(screen.getByText(/失效来源/)).toBeTruthy();
	});

	it('错题可以再练一次，正确题没有入口', async () => {
		mocks.collect.mockResolvedValue({ id: 'qb-1' });
		renderPage();

		expect(screen.queryByTestId('repractice-question-1')).toBeNull();
		fireEvent.click(screen.getByTestId('repractice-question-2'));

		await waitFor(() =>
			expect(mocks.collect).toHaveBeenCalledWith({
				assessmentId: 'a-1',
				questionId: 'q-2',
			}),
		);
		await waitFor(() =>
			expect(screen.getByTestId('location').textContent).toBe('/question-bank/qb-1'),
		);
	});

	it('刷新后已收藏的错题仍可再练，不重复收藏', async () => {
		mocks.bankItems = makeQuery({
			data: [
				{
					id: 'qb-1',
					projectId: 'p-1',
					assessmentId: 'a-1',
					assessmentQuestionId: 'q-2',
					prompt: '矩阵乘法可交换。',
					options: ['正确', '错误'],
					kind: 'true-false',
					originalSelectedIndex: 0,
					originalAnsweredAt: '2026-11-20T00:00:00.000Z',
					revealed: false,
					attempts: [],
					review: null,
					createdAt: '2026-11-20T00:00:00.000Z',
					updatedAt: '2026-11-20T00:00:00.000Z',
				},
			],
		});
		renderPage();
		expect(screen.getByText(/已进入错题记录/)).toBeTruthy();

		fireEvent.click(screen.getByTestId('repractice-question-2'));
		await waitFor(() =>
			expect(screen.getByTestId('location').textContent).toBe('/question-bank/qb-1'),
		);
		expect(mocks.collect).not.toHaveBeenCalled();
	});

	it('加入复习使用本地今天，并在成功后显示日期', async () => {
		mocks.collect.mockResolvedValue({ id: 'qb-1' });
		mocks.review.mockResolvedValue({ plannedDate: '2026-12-02' });
		renderPage();

		fireEvent.click(screen.getByTestId('add-review-question-2'));
		await waitFor(() =>
			expect(mocks.review).toHaveBeenCalledWith({
				bankItemId: 'qb-1',
				plannedDate: todayKey(),
			}),
		);
		const link = await screen.findByRole('link', { name: /已加入复习/ });
		expect(link.getAttribute('href')).toBe('/question-bank');
	});

	it('收藏成功但加入复习失败时保留收藏并允许重试安排', async () => {
		mocks.collect.mockResolvedValue({ id: 'qb-1' });
		mocks.review
			.mockRejectedValueOnce(
				new ApiRequestError('schedule failed', { status: 500, code: 'schedule_failed' }),
			)
			.mockResolvedValueOnce({ plannedDate: '2026-12-02' });
		renderPage();

		fireEvent.click(screen.getByTestId('add-review-question-2'));
		await waitFor(() => expect(screen.getByText('schedule failed')).toBeTruthy());

		fireEvent.click(screen.getByTestId('add-review-question-2'));
		await waitFor(() =>
			expect(screen.getByRole('link', { name: /已加入复习/ })).toBeTruthy(),
		);
		expect(mocks.collect).toHaveBeenCalledTimes(1);
		expect(mocks.review).toHaveBeenCalledTimes(2);
	});

	it('结果展示题目的解析（刷新后仍在）', () => {
		mocks.result = makeQuery({
			data: {
				...RESULT,
				questions: [
					{ ...RESULT.questions[0], explanation: '来自资料第一段。' },
					RESULT.questions[1],
				],
			},
		});
		renderPage();

		expect(screen.getByTestId('assessment-result-explanation')).toBeTruthy();
		expect(screen.getByText(/解析：来自资料第一段。/)).toBeTruthy();
	});

	it('结果展示题目的原文依据（来自导师出题）', () => {
		mocks.result = makeQuery({
			data: {
				...RESULT,
				questions: [
					{
						...RESULT.questions[0],
						source: {
							citations: [
								{
									resourceId: 'r-1',
									paragraphId: 'p1',
									quote: '缩放倍数就是特征值。',
									sourceName: 'eigen.md',
								},
							],
						},
					},
					RESULT.questions[1],
				],
			},
		});
		renderPage();

		expect(screen.getAllByTestId('assessment-result-source')).toHaveLength(1);
		expect(screen.getByText('缩放倍数就是特征值。')).toBeTruthy();
		expect(screen.getByText(/eigen\.md · p1/)).toBeTruthy();
	});

	it('完成的评估会请求结果', () => {
		renderPage();

		expect(mocks.resultEnabled).toBe(true);
	});

	it('演示数据没有逐题记录时如实说明', () => {
		mocks.result = makeQuery({
			data: { assessment: COMPLETED.assessment, questions: [] },
		});
		renderPage();

		expect(screen.getByTestId('assessment-result-empty')).toBeTruthy();
	});
});

describe('异常', () => {
	it('取数失败走错误态，而不是「未找到」', () => {
		mocks.detail = makeQuery({
			isError: true,
			error: new ApiRequestError('评估读取失败', { status: 500, code: 'internal_error' }),
		});
		renderPage();

		expect(screen.getByTestId('query-error-state')).toBeTruthy();
		expect(screen.queryByText('未找到该评估')).toBeNull();
	});

	it('评估不存在时给出空状态', () => {
		mocks.detail = makeQuery({ data: null });
		renderPage();

		expect(screen.getByText('未找到该评估')).toBeTruthy();
	});
});
