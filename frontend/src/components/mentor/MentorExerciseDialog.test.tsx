// @vitest-environment jsdom
/**
 * 「生成练习」对话框：生成、校验失败、确认与已确认状态。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiRequestError } from '@/api/domain/errors';
import { MentorExerciseDialog } from '@/components/mentor/MentorExerciseDialog';
import type { MentorExerciseDraft } from '@/domain/learning';

const mocks = vi.hoisted(() => ({
	generate: { mutateAsync: vi.fn(), isPending: false },
	confirm: { mutateAsync: vi.fn(), isPending: false },
	segment: { data: undefined as unknown, isLoading: false, isError: false, error: null as unknown },
}));

vi.mock('@/hooks/use-learning-data', () => ({
	useGenerateMentorExerciseDraft: () => mocks.generate,
	useConfirmMentorExerciseDraft: () => mocks.confirm,
	useResourceSegment: () => mocks.segment,
}));

const DRAFT: MentorExerciseDraft = {
	id: 'd-1',
	sessionId: 's-1',
	projectId: 'p-1',
	status: 'pending',
	title: '特征值笔记 · 练习',
	resourceIds: ['r-1'],
	questions: [
		{
			prompt: '哪一句是原文？',
			options: ['缩放倍数就是特征值。', '这一句没有出现。'],
			correctIndex: 0,
			explanation: '来自资料第一段。',
			citations: [
				{
					resourceId: 'r-1',
					paragraphId: 'p1',
					quote: '缩放倍数就是特征值。',
					sourceName: 'eigen.md',
				},
			],
		},
		{
			prompt: '哪一句来自另一段？',
			options: ['没有出现。', '对称矩阵的特征值都是实数。'],
			correctIndex: 1,
			explanation: '来自资料另一段。',
			citations: [
				{
					resourceId: 'r-1',
					paragraphId: 'p2',
					quote: '对称矩阵的特征值都是实数。',
					sourceName: 'eigen.md',
				},
			],
		},
	],
	unreadable: [],
	unavailableResourceIds: [],
	createdAt: '2026-11-28T00:00:00.000Z',
	updatedAt: '2026-11-28T00:00:00.000Z',
};

function renderDialog() {
	return render(
		<MemoryRouter>
			<MentorExerciseDialog
				open
				onOpenChange={() => undefined}
				sessionId="s-1"
				projectId="p-1"
			/>
		</MemoryRouter>,
	);
}

afterEach(cleanup);

beforeEach(() => {
	mocks.generate = { mutateAsync: vi.fn().mockResolvedValue(DRAFT), isPending: false };
	mocks.confirm = {
		mutateAsync: vi
			.fn()
			.mockResolvedValue({ ...DRAFT, status: 'confirmed', assessmentId: 'a-1' }),
		isPending: false,
	};
});

describe('MentorExerciseDialog', () => {
	it('生成后展示两道题、正确答案与原文依据', async () => {
		renderDialog();
		fireEvent.click(screen.getByRole('button', { name: /开始生成/ }));

		expect(await screen.findByText(/第 1 题/)).toBeTruthy();
		expect(screen.getByText(/第 2 题/)).toBeTruthy();
		expect(screen.getByText(/✓ 缩放倍数就是特征值/)).toBeTruthy();
		expect(screen.getByText(/确认前只是草稿/)).toBeTruthy();
	});

	it('确认后链接到已有评估页面', async () => {
		renderDialog();
		fireEvent.click(screen.getByRole('button', { name: /开始生成/ }));
		fireEvent.click(await screen.findByRole('button', { name: '确认并创建评估' }));

		const link = await screen.findByRole('link', { name: '去作答' });
		expect(link.getAttribute('href')).toBe('/assessments/a-1');
		expect(mocks.confirm.mutateAsync).toHaveBeenCalledWith('d-1');
	});

	it('校验失败时列出问题且不显示草稿', async () => {
		mocks.generate = {
			mutateAsync: vi.fn().mockRejectedValue(
				new ApiRequestError('生成的内容未通过校验', {
					status: 422,
					code: 'exercise_draft_invalid',
					details: { issues: [{ code: 'question_count', message: '必须恰好 2 道题' }] },
				}),
			),
			isPending: false,
		};
		renderDialog();
		fireEvent.click(screen.getByRole('button', { name: /开始生成/ }));

		expect(await screen.findByText('必须恰好 2 道题')).toBeTruthy();
		expect(screen.queryByText(/第 1 题/)).toBeNull();
		expect(screen.getByRole('button', { name: /开始生成/ })).toBeTruthy();
	});

	it('生成失败后可以再次尝试', async () => {
		const generate = vi
			.fn()
			.mockRejectedValueOnce(new Error('生成练习失败，请稍后重试。'))
			.mockResolvedValueOnce(DRAFT);
		mocks.generate = { mutateAsync: generate, isPending: false };
		renderDialog();

		fireEvent.click(screen.getByRole('button', { name: /开始生成/ }));
		expect(await screen.findByText(/生成练习失败/)).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: /开始生成/ }));
		expect(await screen.findByText(/第 1 题/)).toBeTruthy();
		expect(generate).toHaveBeenCalledTimes(2);
	});

	it('展示不可读资料的数量', async () => {
		mocks.generate = {
			mutateAsync: vi.fn().mockResolvedValue({
				...DRAFT,
				unreadable: [{ resourceId: 'r-9', reason: 'unsupported_format' }],
			}),
			isPending: false,
		};
		renderDialog();
		fireEvent.click(screen.getByRole('button', { name: /开始生成/ }));
		expect(await screen.findByText(/1 份资料无法阅读/)).toBeTruthy();
	});

	it('确认失败时保留草稿并提示', async () => {
		mocks.confirm = {
			mutateAsync: vi
				.fn()
				.mockRejectedValue(
					new ApiRequestError('有资料已删除或移出项目', {
						status: 409,
						code: 'exercise_sources_unavailable',
					}),
				),
			isPending: false,
		};
		renderDialog();
		fireEvent.click(screen.getByRole('button', { name: /开始生成/ }));
		fireEvent.click(await screen.findByRole('button', { name: '确认并创建评估' }));

		expect(await screen.findByText(/操作没有完成/)).toBeTruthy();
		await waitFor(() => expect(screen.getByText(/第 1 题/)).toBeTruthy());
	});
});
