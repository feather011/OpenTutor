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
	item: {
		data: undefined as unknown,
		isLoading: false,
		isError: false,
		error: null as unknown,
	},
	practice: { mutateAsync: vi.fn(), isPending: false },
	nodes: {
		data: [] as Array<{ id: string; projectId: string; title: string }>,
		isLoading: false,
		isError: false,
		error: null as unknown,
		refetch: vi.fn(),
	},
}));

vi.mock('@/hooks/use-learning-data', () => ({
	useQuestionBankItem: () => mocks.item,
	usePracticeAttempt: () => mocks.practice,
	useLearningKnowledgeNodesByProject: () => mocks.nodes,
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
	mocks.nodes = {
		data: [],
		isLoading: false,
		isError: false,
		error: null,
		refetch: vi.fn(),
	};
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

	it('评估来源首次复练前不提供绕过答案链接', () => {
		mocks.item = {
			...mocks.item,
			data: { ...BASE, assessmentId: 'assessment-1', revealed: false },
		};
		renderPage();
		expect(screen.getByTestId('item-source-assessment').textContent).toContain(
			'首次复练提交后可查看评估结果',
		);
		expect(screen.queryByRole('link', { name: '查看来源评估结果' })).toBeNull();
	});

	it('首次复练后提供来源评估链接；导入题不显示来源评估', () => {
		mocks.item = {
			...mocks.item,
			data: { ...BASE, assessmentId: 'assessment-1', revealed: true },
		};
		const view = renderPage();
		expect(screen.getByRole('link', { name: '查看来源评估结果' }).getAttribute('href')).toBe(
			'/assessments/assessment-1',
		);
		view.unmount();
		mocks.item = {
			...mocks.item,
			data: { ...BASE, origin: 'import', assessmentId: undefined, revealed: false },
		};
		renderPage();
		expect(screen.getByTestId('item-source-assessment').textContent).toContain(
			'CSV 导入题 · 无来源评估',
		);
	});

	it('评估来源已删除时明确说明快照仍保留', () => {
		mocks.item = { ...mocks.item, data: { ...BASE, assessmentId: undefined } };
		renderPage();
		expect(screen.getByTestId('item-source-assessment').textContent).toContain(
			'来源评估已删除，题目快照仍保留',
		);
	});

	it('知识点区分未关联、已关联、节点不可用和读取失败', () => {
		mocks.item = { ...mocks.item, data: { ...BASE, knowledgeNodeIds: [] } };
		const view = renderPage();
		expect(screen.getByTestId('item-knowledge-status').dataset.state).toBe('unlinked');

		view.unmount();
		mocks.item = {
			...mocks.item,
			data: { ...BASE, knowledgeNodeIds: ['node-1'] },
		};
		mocks.nodes = {
			...mocks.nodes,
			data: [{ id: 'node-1', projectId: 'p-1', title: '特征值' }],
		};
		view.unmount();
		renderPage();
		expect(screen.getByTestId('item-knowledge-status').textContent).toContain('知识点：特征值');

		cleanup();
		mocks.nodes = { ...mocks.nodes, data: [] };
		renderPage();
		expect(screen.getByTestId('item-knowledge-status').textContent).toContain('知识点不可用');

		cleanup();
		mocks.nodes = { ...mocks.nodes, isError: true, error: new Error('nodes failed') };
		renderPage();
		expect(screen.getByTestId('item-knowledge-status').textContent).toContain(
			'知识点状态暂不可用',
		);
		expect(screen.getByTestId('item-knowledge-status').textContent).not.toContain('未关联');
	});

	it('直接访问不存在或已失去权限的题目时不泄露内容', () => {
		mocks.item = {
			data: undefined,
			isLoading: false,
			isError: false,
			error: null,
		};
		renderPage();
		expect(screen.getByText('未找到题目')).toBeTruthy();
		expect(screen.queryByText('哪一句是原文？')).toBeNull();
		cleanup();

		mocks.item = {
			data: undefined,
			isLoading: false,
			isError: true,
			error: new Error('404'),
		};
		renderPage();
		expect(screen.getByText('题目读取失败。')).toBeTruthy();
		expect(screen.queryByText('哪一句是原文？')).toBeNull();
	});
});
