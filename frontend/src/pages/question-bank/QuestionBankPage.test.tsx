// @vitest-environment jsdom
/** 题库页：列表、空态、加入待复习与改期。 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { QuestionBankItem } from '@/domain/learning';
import { localDateKey, todayKey } from '@/lib/calendar-date';
import { QuestionBankPage } from '@/pages/question-bank/QuestionBankPage';

const mocks = vi.hoisted(() => ({
	items: {
		data: [] as unknown[],
		isLoading: false,
		isError: false,
		error: null,
		refetch: vi.fn(),
	},
	projects: {
		data: [{ id: 'p-1', name: '线性代数' }],
		isLoading: false,
		isError: false,
		error: null,
		refetch: vi.fn(),
	},
	nodes: {
		data: [] as Array<{ id: string; projectId: string; title: string }> | undefined,
		isLoading: false,
		isError: false,
		error: null as unknown,
		refetch: vi.fn(),
	},
	nodesProject: undefined as string | undefined,
	addReview: { mutateAsync: vi.fn(), isPending: false },
	reschedule: { mutateAsync: vi.fn(), isPending: false },
	preview: { mutateAsync: vi.fn(), isPending: false },
	confirm: { mutateAsync: vi.fn(), isPending: false },
	setNodes: { mutateAsync: vi.fn(), isPending: false },
}));

vi.mock('@/hooks/use-learning-data', () => ({
	useQuestionBankItems: () => mocks.items,
	useLearningProjects: () => mocks.projects,
	useLearningKnowledgeNodes: (options: { projectId?: string } = {}) => {
		mocks.nodesProject = options.projectId;
		return mocks.nodes;
	},
	useAddReviewItem: () => mocks.addReview,
	useRescheduleReviewItem: () => mocks.reschedule,
	usePreviewQuestionBankImport: () => mocks.preview,
	useConfirmQuestionBankImport: () => mocks.confirm,
	useSetQuestionBankItemNodes: () => mocks.setNodes,
}));

const ITEM: QuestionBankItem = {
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
		<MemoryRouter initialEntries={['/question-bank?projectId=p-1&view=manage']}>
			<QuestionBankPage />
		</MemoryRouter>,
	);
}

function renderReviewPage() {
	return render(
		<MemoryRouter initialEntries={['/question-bank']}>
			<QuestionBankPage />
		</MemoryRouter>,
	);
}

afterEach(cleanup);

beforeEach(() => {
	mocks.items = { ...mocks.items, data: [ITEM] };
	mocks.addReview = {
		mutateAsync: vi.fn().mockResolvedValue({ plannedDate: '2026-11-25' }),
		isPending: false,
	};
	mocks.reschedule = {
		mutateAsync: vi.fn().mockResolvedValue({ plannedDate: '2026-11-28' }),
		isPending: false,
	};
	mocks.preview = { mutateAsync: vi.fn(), isPending: false };
	mocks.confirm = { mutateAsync: vi.fn(), isPending: false };
	mocks.setNodes = {
		mutateAsync: vi.fn().mockResolvedValue({}),
		isPending: false,
	};
	mocks.nodes = {
		data: [],
		isLoading: false,
		isError: false,
		error: null,
		refetch: vi.fn(),
	};
	mocks.nodesProject = undefined;
});

describe('QuestionBankPage', () => {
	it('默认进入复习，按周期分成现在可做与之后安排', () => {
		const today = todayKey();
		const tomorrow = new Date();
		tomorrow.setDate(tomorrow.getDate() + 1);
		const tomorrowKey = localDateKey(tomorrow);
		const review = (id: string, plannedDate: string) => ({
			id: `r-${id}`,
			bankItemId: id,
			projectId: 'p-1',
			title: id,
			plannedDate,
			attemptCount: 0,
		});
		mocks.items = {
			...mocks.items,
			data: [
				{ ...ITEM, id: 'due', prompt: '今天到期', review: review('due', today) },
				{ ...ITEM, id: 'later', prompt: '以后再做', review: review('later', tomorrowKey) },
				{
					...ITEM,
					id: 'done',
					prompt: '今天已完成',
					review: review('done', today),
					attempts: [
						{
							id: 'a-1',
							selectedIndex: 0,
							isCorrect: true,
							answeredAt: new Date().toISOString(),
						},
					],
				},
			],
		};
		renderReviewPage();

		expect(screen.getByTestId('review-due').textContent).toContain('今天到期');
		expect(screen.getByTestId('review-due').textContent).not.toContain('以后再做');
		expect(screen.getByTestId('review-later').textContent).toContain('以后再做');
		expect(screen.queryByText('今天已完成')).toBeNull();
		expect(screen.getAllByRole('link', { name: '查看资料' })[0]?.getAttribute('href')).toBe(
			'/projects/p-1/resources',
		);
	});

	it('展示条目与原始错答；空题库有说明', () => {
		renderPage();
		expect(screen.getByTestId('question-bank-item')).toBeTruthy();
		expect(screen.getByText(/原始错答：没有出现。/)).toBeTruthy();

		cleanup();
		mocks.items = { ...mocks.items, data: [] };
		renderPage();
		expect(screen.getByText('题库还是空的')).toBeTruthy();
	});

	it('加入待复习带上题库条目与所选日期', async () => {
		renderPage();
		fireEvent.change(screen.getByLabelText('复习日期'), {
			target: { value: '2026-11-25' },
		});
		fireEvent.click(screen.getByTestId('review-add'));

		await waitFor(() =>
			expect(mocks.addReview.mutateAsync).toHaveBeenCalledWith({
				bankItemId: 'qb-1',
				plannedDate: '2026-11-25',
			}),
		);
	});

	it('未选日期时默认本地今天，并用服务端返回日期回显', async () => {
		const expected = todayKey();
		mocks.addReview.mutateAsync = vi.fn().mockResolvedValue({ plannedDate: '2026-12-05' });
		renderPage();

		const input = screen.getByLabelText('复习日期') as HTMLInputElement;
		expect(input.value).toBe(expected);

		fireEvent.click(screen.getByTestId('review-add'));
		await waitFor(() =>
			expect(mocks.addReview.mutateAsync).toHaveBeenCalledWith({
				bankItemId: 'qb-1',
				plannedDate: expected,
			}),
		);
		await waitFor(() => expect(input.value).toBe('2026-12-05'));
	});

	it('已有复习安排时可以改期', async () => {
		mocks.items = {
			...mocks.items,
			data: [
				{
					...ITEM,
					review: {
						id: 'ri-1',
						bankItemId: 'qb-1',
						projectId: 'p-1',
						title: ITEM.prompt,
						plannedDate: '2026-11-25',
						attemptCount: 0,
					},
				},
			],
		};
		renderPage();
		expect((screen.getByTestId('review-add') as HTMLButtonElement).disabled).toBe(true);
		fireEvent.change(screen.getByLabelText('复习日期'), {
			target: { value: '2026-11-28' },
		});
		fireEvent.click(screen.getByTestId('review-date-save'));

		await waitFor(() =>
			expect(mocks.reschedule.mutateAsync).toHaveBeenCalledWith({
				reviewId: 'ri-1',
				plannedDate: '2026-11-28',
			}),
		);
	});

	it('导入题显示徽标、没有原始错答，并可关联本项目知识点', async () => {
		mocks.nodes = {
			...mocks.nodes,
			data: [
				{ id: 'n-1', projectId: 'p-1', title: '特征值' },
				{ id: 'n-2', projectId: 'p-1', title: '对称矩阵' },
			],
		};
		mocks.items = {
			...mocks.items,
			data: [
				{
					...ITEM,
					id: 'qb-import',
					origin: 'import',
					originalSelectedIndex: undefined,
					originalAnsweredAt: undefined,
				},
			],
		};
		renderPage();
		expect(screen.getByTestId('imported-badge')).toBeTruthy();
		expect(screen.queryByText(/原始错答：/)).toBeNull();

		const picker = screen.getByTestId('node-picker') as HTMLSelectElement;
		for (const option of Array.from(picker.options)) {
			option.selected = option.value === 'n-1' || option.value === 'n-2';
		}
		fireEvent.change(picker);
		fireEvent.click(screen.getByTestId('node-save'));

		await waitFor(() => expect(mocks.setNodes.mutateAsync).toHaveBeenCalledWith(['n-1', 'n-2']));
	});

	it('切换项目会丢弃旧预览，不能提交到新项目', async () => {
		mocks.projects = {
			...mocks.projects,
			data: [
				{ id: 'p-1', name: '线性代数' },
				{ id: 'p-2', name: '概率论' },
			],
		};
		mocks.preview = {
			mutateAsync: vi.fn().mockResolvedValue({
				total: 1,
				importable: 1,
				duplicate: 0,
				invalid: 0,
				rows: [
					{
						line: 2,
						status: 'importable',
						prompt: '导入题',
						options: ['甲', '乙'],
						correctIndex: 0,
					},
				],
			}),
			isPending: false,
		};
		renderPage();

		fireEvent.change(screen.getByTestId('import-file'), {
			target: { files: [{ name: 'questions.csv' } as unknown as File] },
		});
		await waitFor(() => expect(screen.getByTestId('import-preview-summary')).toBeTruthy());

		fireEvent.change(screen.getByLabelText('按项目筛选'), {
			target: { value: 'p-2' },
		});

		await waitFor(() => expect(screen.queryByTestId('import-preview-summary')).toBeNull());
		expect(screen.queryByTestId('import-confirm')).toBeNull();
		expect(mocks.confirm.mutateAsync).not.toHaveBeenCalled();
	});

	it('切换项目后迟到的旧预览不会出现在新项目', async () => {
		mocks.projects = {
			...mocks.projects,
			data: [
				{ id: 'p-1', name: '线性代数' },
				{ id: 'p-2', name: '概率论' },
			],
		};
		let resolvePreview: ((value: unknown) => void) | undefined;
		mocks.preview = {
			mutateAsync: vi.fn(
				() =>
					new Promise((resolve) => {
						resolvePreview = resolve;
					}),
			),
			isPending: true,
		};
		renderPage();

		fireEvent.change(screen.getByTestId('import-file'), {
			target: { files: [{ name: 'questions.csv' } as unknown as File] },
		});
		fireEvent.change(screen.getByLabelText('按项目筛选'), {
			target: { value: 'p-2' },
		});
		await waitFor(() => expect(screen.queryByTestId('import-file')).toBeTruthy());

		resolvePreview?.({
			total: 1,
			importable: 1,
			duplicate: 0,
			invalid: 0,
			rows: [],
		});

		await waitFor(() => expect(screen.queryByTestId('import-preview-summary')).toBeNull());
	});

	it('CSV 预览显示分类结果，确认后展示服务端导入结果', async () => {
		const file = { name: 'questions.csv' } as unknown as File;
		mocks.preview = {
			mutateAsync: vi.fn().mockResolvedValue({
				total: 1,
				importable: 1,
				duplicate: 0,
				invalid: 0,
				rows: [
					{
						line: 2,
						status: 'importable',
						prompt: '导入题',
						options: ['甲', '乙'],
						correctIndex: 0,
					},
				],
			}),
			isPending: false,
		};
		mocks.confirm = {
			mutateAsync: vi.fn().mockResolvedValue({
				total: 1,
				imported: 1,
				duplicate: 0,
				invalid: 0,
				rows: [
					{
						line: 2,
						status: 'imported',
						prompt: '导入题',
						options: ['甲', '乙'],
						correctIndex: 0,
					},
				],
			}),
			isPending: false,
		};
		renderPage();

		fireEvent.change(screen.getByTestId('import-file'), {
			target: { files: [file] },
		});

		await waitFor(() =>
			expect(screen.getByTestId('import-preview-summary').textContent).toContain('可导入 1 行'),
		);
		expect(mocks.preview.mutateAsync).toHaveBeenCalledWith({
			projectId: 'p-1',
			file,
		});
		fireEvent.click(screen.getByTestId('import-confirm'));

		await waitFor(() =>
			expect(screen.getByTestId('import-result').textContent).toContain('已导入 1 题'),
		);
		expect(mocks.confirm.mutateAsync).toHaveBeenCalledWith({
			projectId: 'p-1',
			file,
		});
	});

	it('知识点展示区分未关联、已关联、节点不可用和读取失败', () => {
		renderPage();
		expect(screen.getByTestId('node-chips-qb-1').dataset.state).toBe('unlinked');
		cleanup();

		mocks.items = {
			...mocks.items,
			data: [{ ...ITEM, knowledgeNodeIds: ['n-1'] }],
		};
		mocks.nodes = {
			...mocks.nodes,
			data: [{ id: 'n-1', projectId: 'p-1', title: '特征值' }],
		};
		renderPage();
		expect(screen.getByTestId('node-chips-qb-1').textContent).toContain('知识点：特征值');
		cleanup();

		mocks.nodes = {
		data: [],
		isLoading: false,
		isError: false,
		error: null,
		refetch: vi.fn(),
	};
	mocks.nodesProject = undefined;
		renderPage();
		expect(screen.getByTestId('node-chips-qb-1').textContent).toContain('知识点不可用');
		cleanup();

		mocks.nodes = {
			...mocks.nodes,
			isError: true,
			error: new Error('nodes failed'),
		};
		renderPage();
		expect(screen.getByTestId('node-chips-qb-1').textContent).toContain(
			'知识点状态暂不可用',
		);
		expect(screen.getByTestId('node-chips-qb-1').textContent).not.toContain('未关联');
	});

	it('全部项目下每条题目用自己项目的有效节点解析', () => {
		mocks.items = {
			...mocks.items,
			data: [
				{ ...ITEM, id: 'qb-1', projectId: 'p-1', knowledgeNodeIds: ['n-1'] },
				{ ...ITEM, id: 'qb-2', projectId: 'p-2', knowledgeNodeIds: ['n-2'] },
			],
		};
		mocks.nodes = {
			...mocks.nodes,
			data: [
				{ id: 'n-1', projectId: 'p-1', title: '项目一节点' },
				{ id: 'n-2', projectId: 'p-2', title: '项目二节点' },
			],
		};
		render(
			<MemoryRouter initialEntries={['/question-bank?view=manage']}>
				<QuestionBankPage />
			</MemoryRouter>,
		);
		expect(mocks.nodesProject).toBeUndefined();
		expect(screen.getByTestId('node-chips-qb-1').textContent).toContain('项目一节点');
		expect(screen.getByTestId('node-chips-qb-2').textContent).toContain('项目二节点');
	});

	it('项目未选择且节点尚未查询时显示尚未查询，不显示不可用', () => {
		mocks.items = {
			...mocks.items,
			data: [{ ...ITEM, knowledgeNodeIds: ['n-1'] }],
		};
		mocks.nodes = {
			...mocks.nodes,
			data: undefined,
			isLoading: false,
			isError: false,
		};
		render(
			<MemoryRouter initialEntries={['/question-bank?view=manage']}>
				<QuestionBankPage />
			</MemoryRouter>,
		);
		expect(screen.getByTestId('node-chips-qb-1').dataset.state).toBe('not-queried');
		expect(screen.getByTestId('node-chips-qb-1').textContent).toContain('尚未查询知识点');
		expect(screen.getByTestId('node-chips-qb-1').textContent).not.toContain('知识点不可用');
	});

	it('切换项目时按项目重新查询节点；查询失败显示失败而非未关联', () => {
		mocks.items = {
			...mocks.items,
			data: [{ ...ITEM, knowledgeNodeIds: ['n-1'] }],
		};
		mocks.nodes = {
			...mocks.nodes,
			data: undefined,
			isError: true,
			error: new Error('nodes failed'),
		};
		renderPage();
		expect(mocks.nodesProject).toBe('p-1');
		expect(screen.getByTestId('node-chips-qb-1').textContent).toContain(
			'知识点状态暂不可用',
		);
		expect(screen.getByTestId('node-chips-qb-1').textContent).not.toContain('未关联');
	});
});
