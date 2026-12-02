// @vitest-environment jsdom
/**
 * 单题复练页：首次提交前隐藏答案；提交后展示原始错答、尝试、解析和原文。
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { QuestionBankItem } from '@/domain/learning';
import { QuestionBankItemPage } from '@/pages/question-bank/QuestionBankItemPage';

const mocks = vi.hoisted(() => ({
	item: { data: undefined as unknown, isLoading: false, isError: false, error: null },
	practice: { mutateAsync: vi.fn(), isPending: false },
}));

vi.mock('@/hooks/use-learning-data', () => ({
	useQuestionBankItem: () => mocks.item,
	usePracticeAttempt: () => mocks.practice,
}));

const BASE: QuestionBankItem = {
	id: 'qb-1',
	projectId: 'p-1',
	prompt: '哪一句是原文？',
	options: ['缩放倍数就是特征值。', '没有出现。'],
	kind: 'single-choice',
	origin: 'assessment',
	originalSelectedIndex: 1,
	originalAnsweredAt: '2026-11-20T00:00:00.000Z',
	knowledgeNodeIds: [],
	revealed: false,
	attempts: [],
	review: null,
	createdAt: '2026-11-20T00:00:00.000Z',
	updatedAt: '2026-11-20T00:00:00.000Z',
};

function renderPage() {
	return render(
		<MemoryRouter initialEntries={['/question-bank/qb-1']}>
			<Routes>
				<Route path="/question-bank/:itemId" element={<QuestionBankItemPage />} />
			</Routes>
		</MemoryRouter>,
	);
}

afterEach(cleanup);

beforeEach(() => {
	mocks.item = { data: BASE, isLoading: false, isError: false, error: null };
	mocks.practice = { mutateAsync: vi.fn().mockResolvedValue({}), isPending: false };
});

describe('QuestionBankItemPage', () => {
	it('首次提交前只有题干与选项', () => {
		renderPage();
		expect(screen.getByText('哪一句是原文？')).toBeTruthy();
		expect(screen.getAllByRole('radio')).toHaveLength(2);
		expect(screen.queryByTestId('practice-explanation')).toBeNull();
		expect(screen.queryByTestId('practice-source')).toBeNull();
		expect(screen.queryByTestId('practice-original')).toBeNull();
	});

	it('提交复练会带上所选选项', async () => {
		renderPage();
		fireEvent.click(screen.getAllByRole('radio')[1]);
		fireEvent.click(screen.getByTestId('practice-submit'));

		expect(mocks.practice.mutateAsync).toHaveBeenCalledWith(1);
	});

	it('提交后展示原始错答、各次复练、解析与原文', () => {
		mocks.item = {
			...mocks.item,
			data: {
				...BASE,
				revealed: true,
				correctIndex: 0,
				explanation: '来自资料第一段。',
				attempts: [
					{
						id: 'a-1',
						selectedIndex: 1,
						isCorrect: false,
						answeredAt: '2026-11-21T00:00:00.000Z',
					},
					{
						id: 'a-2',
						selectedIndex: 0,
						isCorrect: true,
						answeredAt: '2026-11-22T00:00:00.000Z',
					},
				],
				source: {
					citations: [
						{
							resourceId: 'r-1',
							paragraphId: 'p0',
							quote: '缩放倍数就是特征值。',
							sourceName: 'eigen.md',
							available: true,
						},
					],
				},
			},
		};
		renderPage();

		expect(screen.getByTestId('practice-original')).toBeTruthy();
		expect(screen.getAllByTestId('practice-attempt')).toHaveLength(2);
		expect(screen.getByText('解析：来自资料第一段。')).toBeTruthy();
		expect(screen.getAllByText('缩放倍数就是特征值。').length).toBeGreaterThanOrEqual(2);
	});

	it('导入题复练后显示无原始错答，不显示原始错答区块', () => {
		mocks.item = {
			...mocks.item,
			data: {
				...BASE,
				origin: 'import',
				originalSelectedIndex: undefined,
				originalAnsweredAt: undefined,
				revealed: true,
				correctIndex: 0,
				attempts: [
					{
						id: 'a-1',
						selectedIndex: 1,
						isCorrect: false,
						answeredAt: '2026-11-21T00:00:00.000Z',
					},
				],
			},
		};
		renderPage();

		expect(screen.getByTestId('imported-origin').textContent).toContain('无原始错答');
		expect(screen.queryByTestId('practice-original')).toBeNull();
		expect(screen.getAllByTestId('practice-attempt')).toHaveLength(1);
	});

	it('失效来源只显示标记，不显示原文', () => {
		mocks.item = {
			...mocks.item,
			data: {
				...BASE,
				revealed: true,
				correctIndex: 0,
				attempts: [
					{
						id: 'a-1',
						selectedIndex: 1,
						isCorrect: false,
						answeredAt: '2026-11-21T00:00:00.000Z',
					},
				],
				source: {
					citations: [
						{
							resourceId: 'r-1',
							paragraphId: 'p0',
							quote: '',
							sourceName: '',
							available: false,
						},
					],
				},
			},
		};
		renderPage();
		expect(screen.getByText(/来源已失效/)).toBeTruthy();
		expect(screen.getByText(/失效来源/)).toBeTruthy();
	});
});
