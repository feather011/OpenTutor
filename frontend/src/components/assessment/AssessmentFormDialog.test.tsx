// @vitest-environment jsdom
/**
 * 评估表单：新建与编辑两条路径的关键差异。
 *
 * 最重要的一条：**编辑时只改标题，不能提交题目列表**。作答视图不下发正确答案，
 * 若把默认的 `correctIndex: 0` 一并提交，每道题的正确答案都会被静默改写。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AssessmentFormDialog } from '@/components/assessment/AssessmentFormDialog';
import type { Assessment, AssessmentDetail } from '@/domain/learning';

const mocks = vi.hoisted(() => ({
	nodes: { data: [], isLoading: false, isError: false, error: null, refetch: vi.fn() },
	detail: { data: null as unknown, isLoading: false, isError: false, error: null, refetch: vi.fn() },
	create: vi.fn(),
	update: vi.fn(),
}));

vi.mock('sonner', () => ({
	toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/hooks/use-learning-data', () => ({
	useLearningKnowledgeNodesByProject: () => mocks.nodes,
	useAssessmentDetail: () => mocks.detail,
	useCreateAssessment: () => ({ mutateAsync: mocks.create, isPending: false }),
	useUpdateAssessment: () => ({ mutateAsync: mocks.update, isPending: false }),
}));

class ResizeObserverStub {
	observe(): void {}
	unobserve(): void {}
	disconnect(): void {}
}

const DRAFT: Assessment = {
	id: 'a-1',
	projectId: 'p-1',
	title: '旧标题',
	description: '',
	kind: 'quiz',
	status: 'draft',
	knowledgeNodeIds: [],
	questionCount: 1,
	createdAt: '2026-11-22T00:00:00.000Z',
	updatedAt: '2026-11-22T00:00:00.000Z',
};

const DETAIL: AssessmentDetail = {
	assessment: DRAFT,
	questions: [
		{
			id: 'q-1',
			position: 1,
			kind: 'single-choice',
			prompt: '1+1=?',
			options: ['1', '2'],
			points: 2,
		},
	],
};

beforeEach(() => {
	vi.stubGlobal('ResizeObserver', ResizeObserverStub);
	mocks.create.mockReset();
	mocks.update.mockReset();
	mocks.detail = { ...mocks.detail, data: null, isLoading: false };
});

afterEach(() => {
	cleanup();
});

describe('新建评估', () => {
	it('提交题目结构与正确答案下标', async () => {
		mocks.create.mockResolvedValue(DRAFT);
		render(
			<AssessmentFormDialog open onOpenChange={() => {}} projectId="p-1" />,
		);

		fireEvent.change(screen.getByLabelText('评估标题'), {
			target: { value: '新评估' },
		});
		fireEvent.change(screen.getByLabelText('第 1 题题干'), {
			target: { value: '1+1=?' },
		});
		fireEvent.change(screen.getByLabelText('第 1 题选项 1'), { target: { value: '1' } });
		fireEvent.change(screen.getByLabelText('第 1 题选项 2'), { target: { value: '2' } });
		fireEvent.click(screen.getByLabelText('第 1 题第 2 项为正确答案'));
		fireEvent.click(screen.getByRole('button', { name: '创建评估' }));

		await waitFor(() =>
			expect(mocks.create).toHaveBeenCalledWith(
				expect.objectContaining({
					projectId: 'p-1',
					title: '新评估',
					questions: [
						{
							kind: 'single-choice',
							prompt: '1+1=?',
							options: ['1', '2'],
							correctIndex: 1,
							points: 1,
						},
					],
				}),
			),
		);
	});
});

describe('编辑评估', () => {
	it('只改标题时不提交题目，保留服务端的正确答案', async () => {
		mocks.detail = { ...mocks.detail, data: DETAIL };
		mocks.update.mockResolvedValue(DRAFT);
		render(
			<AssessmentFormDialog open onOpenChange={() => {}} projectId="p-1" assessment={DRAFT} />,
		);

		fireEvent.change(screen.getByLabelText('评估标题'), {
			target: { value: '新标题' },
		});
		fireEvent.click(screen.getByRole('button', { name: '保存修改' }));

		await waitFor(() => expect(mocks.update).toHaveBeenCalled());
		const call = mocks.update.mock.calls[0]?.[0] as {
			assessmentId: string;
			patch: Record<string, unknown>;
		};
		expect(call.assessmentId).toBe('a-1');
		expect(call.patch).toMatchObject({ title: '新标题' });
		expect(call.patch).not.toHaveProperty('questions');
	});

	it('改动题目后才提交题目列表', async () => {
		mocks.detail = { ...mocks.detail, data: DETAIL };
		mocks.update.mockResolvedValue(DRAFT);
		render(
			<AssessmentFormDialog open onOpenChange={() => {}} projectId="p-1" assessment={DRAFT} />,
		);

		fireEvent.change(screen.getByLabelText('第 1 题题干'), {
			target: { value: '2+2=?' },
		});
		fireEvent.click(screen.getByRole('button', { name: '保存修改' }));

		await waitFor(() => expect(mocks.update).toHaveBeenCalled());
		const call = mocks.update.mock.calls[0]?.[0] as { patch: Record<string, unknown> };
		expect(call.patch).toHaveProperty('questions');
	});
});
