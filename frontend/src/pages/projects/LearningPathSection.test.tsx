// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LearningPathDraft } from '@/domain/guided-learning-path';
import type { LearningProject, Resource } from '@/domain/learning';
import { LearningPathSection } from '@/pages/projects/LearningPathSection';

const mocks = vi.hoisted(() => ({
	drafts: {
		data: [] as LearningPathDraft[],
		isLoading: false,
		error: null as unknown,
		refetch: vi.fn(),
	},
	create: vi.fn(),
	update: vi.fn(),
	addLink: vi.fn(),
	importUrl: vi.fn(),
	upload: vi.fn(),
	remove: vi.fn(),
	setSources: vi.fn(),
	generate: vi.fn(),
	updateSteps: vi.fn(),
	apply: vi.fn(),
	applyPending: false,
	resources: { data: [] as unknown[], isLoading: false },
	execution: {
		data: null as unknown,
		isLoading: false,
		isError: false,
		error: null as unknown,
		refetch: vi.fn(),
	},
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/hooks/use-learning-data', () => ({
	useLearningResourcesByProject: () => mocks.resources,
}));
vi.mock('@/hooks/use-guided-learning-path', () => ({
	useLearningPathDrafts: () => mocks.drafts,
	useCreateLearningPathDraft: () => ({ mutateAsync: mocks.create, isPending: false }),
	useUpdateLearningPathDraft: () => ({ mutateAsync: mocks.update, isPending: false }),
	useSetLearningPathSources: () => ({ mutateAsync: mocks.setSources, isPending: false }),
	useGenerateLearningPathSteps: () => ({ mutateAsync: mocks.generate, isPending: false }),
	useUpdateLearningPathSteps: () => ({ mutateAsync: mocks.updateSteps, isPending: false }),
	useApplyLearningPath: () => ({ mutateAsync: mocks.apply, isPending: mocks.applyPending }),
	useAddLearningPathLink: () => ({ mutateAsync: mocks.addLink, isPending: false }),
	useImportLearningPathUrl: () => ({ mutateAsync: mocks.importUrl, isPending: false }),
	useUploadLearningPathFile: () => ({ mutateAsync: mocks.upload, isPending: false }),
	useRemoveLearningPathCandidate: () => ({ mutateAsync: mocks.remove, isPending: false }),
	useLearningPathExecution: () => mocks.execution,
}));

const PROJECT = { id: 'p-1', name: '线性代数' } as unknown as LearningProject;

const DRAFT: LearningPathDraft = {
	id: 'd-1',
	projectId: 'p-1',
	goal: '四周掌握特征值',
	timeframe: '4 周',
	studyEffort: '每周 5 小时',
	querySuggestions: ['四周掌握特征值 讲义 PDF', '四周掌握特征值 开放课程 教材'],
	selectedResourceIds: [],
	selectedCandidateIds: [],
	steps: [],
	stepsStale: false,
	candidates: [
		{
			id: 'c-1',
			kind: 'link',
			title: '公开讲义',
			sourceUrl: 'https://example.com/notes',
			resolvedUrl: null,
			filename: null,
			contentType: null,
			sizeBytes: 0,
			sha256: null,
			status: 'link_pending',
			createdAt: '2026-12-05T00:00:00.000Z',
		},
		{
			id: 'c-2',
			kind: 'upload',
			title: '可读取的笔记.md',
			sourceUrl: null,
			resolvedUrl: null,
			filename: '可读取的笔记.md',
			contentType: 'text/markdown',
			sizeBytes: 1024,
			sha256: 'abc',
			status: 'validated',
			createdAt: '2026-12-05T00:00:01.000Z',
		},
	],
	status: 'draft',
	version: 2,
	createdAt: '2026-12-05T00:00:00.000Z',
	updatedAt: '2026-12-05T00:00:01.000Z',
};

function renderSection() {
	return render(
		<MemoryRouter>
			<LearningPathSection project={PROJECT} />
		</MemoryRouter>,
	);
}

afterEach(cleanup);

beforeEach(() => {
	mocks.execution = {
		data: null,
		isLoading: false,
		isError: false,
		error: null,
		refetch: vi.fn(),
	};
	mocks.drafts = {
		data: [],
		isLoading: false,
		error: null,
		refetch: vi.fn(),
	};
	mocks.create.mockReset().mockResolvedValue(DRAFT);
	mocks.update.mockReset().mockResolvedValue(DRAFT);
	mocks.addLink.mockReset().mockResolvedValue(DRAFT);
	mocks.importUrl.mockReset().mockResolvedValue(DRAFT);
	mocks.upload.mockReset().mockResolvedValue(DRAFT);
	mocks.remove.mockReset().mockResolvedValue(DRAFT);
	mocks.setSources.mockReset().mockResolvedValue(DRAFT);
	mocks.generate.mockReset().mockResolvedValue(DRAFT);
	mocks.updateSteps.mockReset().mockResolvedValue(DRAFT);
	mocks.apply.mockReset();
	mocks.applyPending = false;
	mocks.resources = { data: [], isLoading: false };
});

describe('LearningPathSection', () => {
	it('saves a goal as a draft and shows external search links', async () => {
		renderSection();
		expect(screen.getByText(/当前只保存草稿/)).toBeTruthy();
		fireEvent.change(screen.getByLabelText('你想学会什么？'), {
			target: { value: '四周掌握特征值' },
		});
		fireEvent.click(screen.getByRole('button', { name: '保存并生成搜索建议' }));
		await waitFor(() =>
			expect(mocks.create).toHaveBeenCalledWith({
				projectId: 'p-1',
				goal: '四周掌握特征值',
				timeframe: '4 周',
				studyEffort: '每周 5 小时',
			}),
		);
	});

	it('shows external search links that open in a new tab', () => {
		mocks.drafts = { ...mocks.drafts, data: [DRAFT] };
		renderSection();
		const links = screen.getAllByRole('link', { name: /在 Bing 搜索/ });
		expect(links).toHaveLength(2);
		expect(links[0].getAttribute('target')).toBe('_blank');
		expect(links[0].getAttribute('rel')).toBe('noopener noreferrer');
		expect(links[0].getAttribute('href')).toContain('bing.com/search');
	});

	it('adds a returned link with the current draft version', async () => {
		mocks.drafts = { ...mocks.drafts, data: [DRAFT] };
		renderSection();
		fireEvent.change(screen.getByLabelText('公开链接'), {
			target: { value: 'https://example.com/new.pdf' },
		});
		fireEvent.change(screen.getByLabelText('标题（选填）'), {
			target: { value: '新讲义' },
		});
		fireEvent.click(screen.getByRole('button', { name: '保存为外链' }));
		await waitFor(() =>
			expect(mocks.addLink).toHaveBeenCalledWith({
				draft: DRAFT,
				url: 'https://example.com/new.pdf',
				title: '新讲义',
			}),
		);
	});

	it('uploads a supported file and removes a candidate', async () => {
		mocks.drafts = { ...mocks.drafts, data: [DRAFT] };
		renderSection();
		const file = new File(['# 笔记'], '笔记.md', { type: 'text/markdown' });
		fireEvent.change(screen.getByLabelText('上传学习资料候选'), {
			target: { files: [file] },
		});
		await waitFor(() => expect(mocks.upload).toHaveBeenCalledWith({ draft: DRAFT, file }));

		fireEvent.click(screen.getByLabelText('移除候选 公开讲义'));
		await waitFor(() =>
			expect(mocks.remove).toHaveBeenCalledWith({ draft: DRAFT, candidateId: 'c-1' }),
		);
	});
});


const RESOURCE = {
	id: 'r-1',
	title: '精读笔记',
	type: 'note',
	category: '',
	sourceName: '',
	updatedAt: '2026-12-05T00:00:00.000Z',
	projectIds: ['p-1'],
	modelSummary: '',
	summaryBasis: 'none',
	keywords: [],
	file: { name: '精读笔记.md', sizeBytes: 100 },
} as Resource;

const STEP_ONE = {
	id: 'step-1',
	title: '第一步',
	objective: '理解特征值',
	estimatedMinutes: 30,
	plannedDate: null,
	prerequisiteIds: [],
	sources: [
		{
			kind: 'resource' as const,
			id: 'r-1',
			paragraphId: 'p0',
			sourceName: '精读笔记.md',
			page: null,
		},
	],
};

const STEP_TWO = {
	...STEP_ONE,
	id: 'step-2',
	title: '第二步',
	objective: '完成练习',
	estimatedMinutes: 45,
	prerequisiteIds: ['step-1'],
};

const DRAFT_WITH_STEPS: LearningPathDraft = {
	...DRAFT,
	selectedResourceIds: ['r-1'],
	steps: [STEP_ONE, STEP_TWO],
	stepsStale: false,
	version: 3,
};

describe('LearningPathSection 生成与步骤编辑', () => {
	it('selects readable resources and saves the evidence selection', async () => {
		mocks.drafts = { ...mocks.drafts, data: [{ ...DRAFT, selectedResourceIds: [] }] };
		mocks.resources = { data: [RESOURCE], isLoading: false };
		mocks.setSources.mockResolvedValue({ ...DRAFT, selectedResourceIds: ['r-1'] });
		renderSection();
		const checkbox = screen.getByRole('checkbox', { name: /精读笔记/ });
		fireEvent.click(checkbox);
		fireEvent.click(screen.getByRole('button', { name: '保存证据选择' }));
		await waitFor(() =>
			expect(mocks.setSources).toHaveBeenCalledWith({
				draft: expect.objectContaining({ id: 'd-1' }),
				resourceIds: ['r-1'],
				candidateIds: [],
			}),
		);
	});

	it('generates steps and shows them for review', async () => {
		mocks.drafts = { ...mocks.drafts, data: [DRAFT_WITH_STEPS] };
		mocks.generate.mockResolvedValue(DRAFT_WITH_STEPS);
		renderSection();
		fireEvent.click(screen.getByRole('button', { name: '重新生成' }));
		fireEvent.click(screen.getByRole('button', { name: '重新生成并替换' }));
		await waitFor(() => expect(mocks.generate).toHaveBeenCalled());
		const firstStep = await screen.findByTestId('learning-path-step-step-1');
		expect(within(firstStep).getByDisplayValue('第一步')).toBeTruthy();
		expect(within(firstStep).getByText(/来源：精读笔记.md · p0/)).toBeTruthy();
	});

	it('edits fields, reorders steps and saves only editable fields', async () => {
		mocks.drafts = { ...mocks.drafts, data: [DRAFT_WITH_STEPS] };
		mocks.updateSteps.mockResolvedValue(DRAFT_WITH_STEPS);
		renderSection();
		const stepOne = screen.getByTestId('learning-path-step-step-1');
		fireEvent.change(within(stepOne).getByLabelText('标题'), { target: { value: '新的第一步' } });
		fireEvent.change(within(stepOne).getByLabelText('学习目标'), { target: { value: '新的目标' } });
		fireEvent.change(within(stepOne).getByLabelText('预计分钟'), { target: { value: '60' } });
		fireEvent.click(screen.getByRole('button', { name: '下移步骤 1' }));
		fireEvent.click(screen.getByRole('button', { name: '保存步骤' }));
		await waitFor(() => expect(mocks.updateSteps).toHaveBeenCalled());
		const payload = mocks.updateSteps.mock.calls.at(-1)?.[0] as {
			steps: Array<Record<string, unknown>>;
		};
		expect(payload.steps[0]?.id).toBe('step-2');
		expect(payload.steps[1]).toMatchObject({
			id: 'step-1',
			title: '新的第一步',
			objective: '新的目标',
			estimatedMinutes: 60,
		});
		expect(payload.steps[1]).not.toHaveProperty('sources');
	});

	it('keeps steps when regenerating is cancelled and replaces them on confirm', async () => {
		mocks.drafts = { ...mocks.drafts, data: [DRAFT_WITH_STEPS] };
		mocks.generate.mockResolvedValue({ ...DRAFT_WITH_STEPS, steps: [STEP_ONE], version: 4 });
		renderSection();
		fireEvent.click(screen.getByRole('button', { name: '重新生成' }));
		expect(screen.getByText('重新生成会替换当前步骤')).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: '取消' }));
		expect(mocks.generate).not.toHaveBeenCalled();
		const secondStep = screen.getByTestId('learning-path-step-step-2');
		expect(within(secondStep).getByDisplayValue('第二步')).toBeTruthy();

		fireEvent.click(screen.getByRole('button', { name: '重新生成' }));
		fireEvent.click(screen.getByRole('button', { name: '重新生成并替换' }));
		await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(1));
	});

	it('shows a stale warning after inputs change while keeping the steps', () => {
		mocks.drafts = {
			...mocks.drafts,
			data: [{ ...DRAFT_WITH_STEPS, stepsStale: true }],
		};
		renderSection();
		expect(screen.getByText('步骤需要重新生成')).toBeTruthy();
		const keptStep = screen.getByTestId('learning-path-step-step-1');
		expect(within(keptStep).getByDisplayValue('第一步')).toBeTruthy();
	});

	it('shows generation and save errors without dropping the draft', async () => {
		mocks.drafts = { ...mocks.drafts, data: [DRAFT_WITH_STEPS] };
		mocks.generate.mockRejectedValue(new Error('资料不足'));
		mocks.updateSteps.mockRejectedValue(new Error('版本已变化'));
		renderSection();
		fireEvent.click(screen.getByRole('button', { name: '重新生成' }));
		fireEvent.click(screen.getByRole('button', { name: '重新生成并替换' }));
		expect(await screen.findByText('资料不足')).toBeTruthy();
		const keptStep = screen.getByTestId('learning-path-step-step-1');
		expect(within(keptStep).getByDisplayValue('第一步')).toBeTruthy();

		fireEvent.click(screen.getByRole('button', { name: '保存步骤' }));
		expect(await screen.findByText('版本已变化')).toBeTruthy();
	});
});


const APPLIED_RESULT = {
	draftId: 'd-1',
	version: 3,
	chapterId: 'chapter-1',
	resourceIds: ['r-1'],
	nodeIds: { 'step-1': 'node-1', 'step-2': 'node-2' },
	taskIds: { 'step-1': 'task-1', 'step-2': 'task-2' },
	planEntryIds: { 'step-1': 'plan-1' },
	artifactIds: ['a-1', 'a-2', 'a-3'],
};

const APPLIED_DRAFT: LearningPathDraft = {
	...DRAFT_WITH_STEPS,
	status: 'applied',
	appliedVersion: 3,
	appliedAt: '2026-12-06T00:00:00.000Z',
	appliedResult: APPLIED_RESULT,
};

describe('LearningPathSection 应用确认', () => {
	it('shows the confirmation dialog only after an explicit click and sends the reviewed version', async () => {
		mocks.drafts = { ...mocks.drafts, data: [DRAFT_WITH_STEPS] };
		mocks.apply.mockResolvedValue(APPLIED_RESULT);
		renderSection();
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(mocks.apply).not.toHaveBeenCalled();
		fireEvent.click(screen.getByTestId('learning-path-apply'));
		expect(screen.getByRole('dialog')).toBeTruthy();
		expect(within(screen.getByRole('dialog')).getByText(/版本 3/)).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: '取消' }));
		expect(mocks.apply).not.toHaveBeenCalled();
		expect(screen.queryByTestId('learning-path-applied')).toBeNull();

		fireEvent.click(screen.getByTestId('learning-path-apply'));
		fireEvent.click(screen.getByRole('button', { name: '确认应用' }));
		await waitFor(() => expect(mocks.apply).toHaveBeenCalledTimes(1));
		expect(mocks.apply.mock.calls[0]?.[0]).toMatchObject({
			draft: expect.objectContaining({ id: 'd-1', version: 3 }),
		});
		expect(await screen.findByTestId('learning-path-applied')).toBeTruthy();
		expect(
			screen.getByRole('link', { name: /查看项目资料/ }).getAttribute('href'),
		).toBe('/projects/p-1/resources');
	});

	it('keeps the draft and retries the same version after a 503', async () => {
		mocks.drafts = { ...mocks.drafts, data: [DRAFT_WITH_STEPS] };
		mocks.apply.mockRejectedValueOnce(new Error('服务暂时不可用'));
		renderSection();
		fireEvent.click(screen.getByTestId('learning-path-apply'));
		fireEvent.click(screen.getByRole('button', { name: '确认应用' }));
		expect(await screen.findByTestId('learning-path-apply-error')).toBeTruthy();
		expect(screen.getByText('服务暂时不可用')).toBeTruthy();
		const keptStep = screen.getByTestId('learning-path-step-step-1');
		expect(within(keptStep).getByDisplayValue('第一步')).toBeTruthy();
		mocks.apply.mockResolvedValueOnce(APPLIED_RESULT);
		fireEvent.click(screen.getByRole('button', { name: '重试应用' }));
		await waitFor(() => expect(mocks.apply).toHaveBeenCalledTimes(2));
		expect(mocks.apply.mock.calls[1]?.[0]).toMatchObject({
			draft: expect.objectContaining({ version: 3 }),
		});
		expect(await screen.findByTestId('learning-path-applied')).toBeTruthy();
	});

	it('renders applied state read-only from a refreshed draft response', () => {
		mocks.drafts = { ...mocks.drafts, data: [APPLIED_DRAFT] };
		renderSection();
		expect(screen.getByTestId('learning-path-applied')).toBeTruthy();
		expect(screen.getByText(/应用版本：3/)).toBeTruthy();
		expect((screen.getByLabelText('你想学会什么？') as HTMLTextAreaElement).disabled).toBe(true);
		expect(screen.queryByTestId('learning-path-apply')).toBeNull();
		expect((screen.getByRole('button', { name: '保存步骤' }) as HTMLButtonElement).disabled).toBe(true);
	});

	it('shows stale and version conflicts without applying a newer version', async () => {
		mocks.drafts = { ...mocks.drafts, data: [{ ...DRAFT_WITH_STEPS, stepsStale: true }] };
		renderSection();
		expect((screen.getByTestId('learning-path-apply') as HTMLButtonElement).disabled).toBe(true);
		expect(screen.getByText(/步骤已过期/)).toBeTruthy();

		mocks.drafts = { ...mocks.drafts, data: [DRAFT_WITH_STEPS] };
		mocks.apply.mockRejectedValue(
			Object.assign(new Error('草稿已变化'), { code: 'learning_path_draft_conflict' }),
		);
		cleanup();
		renderSection();
		fireEvent.click(screen.getByTestId('learning-path-apply'));
		fireEvent.click(screen.getByRole('button', { name: '确认应用' }));
		expect(await screen.findByText(/草稿已变化/)).toBeTruthy();
		expect(mocks.apply).toHaveBeenCalledTimes(1);
	});
});


	it('prevents duplicate apply while a request is in flight', () => {
		mocks.drafts = { ...mocks.drafts, data: [DRAFT_WITH_STEPS] };
		mocks.applyPending = true;
		renderSection();
		const button = screen.getByTestId('learning-path-apply') as HTMLButtonElement;
		expect(button.disabled).toBe(true);
		expect(button.textContent).toContain('正在应用');
		expect(mocks.apply).not.toHaveBeenCalled();
	});


const EXECUTION_STEP = {
	stepId: 'step-1',
	position: 0,
	title: '阅读第一段',
	objective: '理解特征向量。',
	estimatedMinutes: 30,
	originalPlannedDate: '2026-12-06',
	currentPlannedDate: '2026-12-13',
	node: {
		id: 'node-1',
		state: 'available' as const,
		title: '阅读第一段',
		objective: '理解特征向量。',
		chapterId: 'chapter-1',
		chapterTitle: '学习路径',
	},
	task: {
		id: 'task-1',
		state: 'available' as const,
		title: '阅读第一段',
		status: 'done' as const,
		completedAt: '2026-12-06T10:00:00.000Z',
	},
	planEntry: { id: 'plan-1', state: 'available' as const, plannedDate: '2026-12-13' },
	resources: [{ id: 'r-1', state: 'available' as const, title: '笔记' }],
	evidence: {
		state: 'not-assessed' as const,
		mastery: null,
		assessments: [],
		practice: {
			itemCount: 0,
			attemptCount: 0,
			correctAttemptCount: 0,
			lastAnsweredAt: null,
			lastCorrect: null,
			items: [],
		},
	},
};

function executionView(overrides: Record<string, unknown> = {}) {
	return {
		draftId: 'd-1',
		projectId: 'p-1',
		goal: '四周掌握特征值',
		appliedVersion: 3,
		appliedAt: '2026-12-06T00:00:00.000Z',
		steps: [EXECUTION_STEP],
		suggestions: [
			{
				code: 'completed-without-evidence',
				stepId: 'step-1',
				reason: '任务已于 2026-12-06 完成，但关联知识点尚未评估。',
			},
		],
		...overrides,
	};
}

describe('LearningPathSection 执行视图', () => {
	it('separates task completion from evidence and shows the rescheduled date', () => {
		mocks.drafts = { ...mocks.drafts, data: [APPLIED_DRAFT] };
		mocks.execution = { ...mocks.execution, data: executionView() };
		renderSection();

		const panel = screen.getByTestId('learning-path-execution-step-1');
		expect(within(panel).getByText('任务已完成')).toBeTruthy();
		expect(within(panel).getByText('未评估')).toBeTruthy();
		expect(
			within(panel).getByText('只有关联本知识点的评估和练习会显示在这里。'),
		).toBeTruthy();
		expect(within(panel).getByText(/当前计划 2026-12-13/)).toBeTruthy();
		expect(within(panel).getByText(/原计划 2026-12-06/)).toBeTruthy();
		expect(screen.getByTestId('learning-path-suggestions').textContent).toContain(
			'尚未评估',
		);
		const assessmentLink = within(panel).getByRole('link', { name: '针对本步骤做评估' });
		expect(assessmentLink.getAttribute('href')).toBe(
			'/projects/p-1/assessments?nodeId=node-1&create=1',
		);
	});

	it('labels a shared aggregate instead of claiming node mastery', () => {
		mocks.drafts = { ...mocks.drafts, data: [APPLIED_DRAFT] };
		mocks.execution = {
			...mocks.execution,
			data: executionView({
				steps: [
					{
						...EXECUTION_STEP,
						evidence: {
							state: 'recorded',
							mastery: {
								level: 'familiar',
								percent: 80,
								basis: 'recorded',
								display: 'aggregate-with-shared',
							},
							assessments: [
								{
									id: 'a-1',
									title: '阶段自测',
									score: 8,
									maxScore: 10,
									percent: 80,
									completedAt: '2026-12-06T10:00:00.000Z',
									coveredNodeCount: 2,
									shared: true,
								},
							],
							practice: {
								itemCount: 0,
								attemptCount: 0,
								correctAttemptCount: 0,
								lastAnsweredAt: null,
								lastCorrect: null,
								items: [],
							},
						},
					},
				],
				suggestions: [],
			}),
		};
		renderSection();

		const panel = screen.getByTestId('learning-path-execution-step-1');
		expect(within(panel).getByText(/关联评估汇总 80%/)).toBeTruthy();
		expect(within(panel).queryByText(/本知识点掌握/)).toBeNull();
		expect(
			within(panel).getByText(/包含覆盖多个知识点的整份评估成绩/),
		).toBeTruthy();
		expect(within(panel).getByText('共同覆盖 2 个知识点')).toBeTruthy();
		expect(within(panel).getByText(/完成于 2026-12-06 10:00/)).toBeTruthy();
	});

	it('shows deleted nodes and unlinked resources without a reading link', () => {
		mocks.drafts = { ...mocks.drafts, data: [APPLIED_DRAFT] };
		mocks.execution = {
			...mocks.execution,
			data: executionView({
				steps: [
					{
						...EXECUTION_STEP,
						node: {
							id: 'node-1',
							state: 'deleted',
							title: '',
							objective: '',
							chapterId: null,
							chapterTitle: null,
						},
						task: {
							id: 'task-1',
							state: 'deleted',
							title: '',
							status: null,
							completedAt: null,
						},
						resources: [
							{ id: 'r-1', state: 'out-of-project', title: '已移出资料' },
						],
						evidence: {
							state: 'node-missing',
							mastery: null,
							assessments: [],
							practice: {
								itemCount: 0,
								attemptCount: 0,
								correctAttemptCount: 0,
								lastAnsweredAt: null,
								lastCorrect: null,
								items: [],
							},
						},
					},
				],
				suggestions: [],
			}),
		};
		renderSection();

		const panel = screen.getByTestId('learning-path-execution-step-1');
		expect(within(panel).getByText('任务已删除')).toBeTruthy();
		expect(within(panel).getByText('知识点已删除，证据不可用。')).toBeTruthy();
		expect(within(panel).getByText('已移出资料（已移出项目）')).toBeTruthy();
		expect(within(panel).queryByRole('link', { name: /阅读：/ })).toBeNull();
		expect(within(panel).queryByText(/未评估/)).toBeNull();
	});

	it('shows a retry entry when execution loading fails', () => {
		mocks.drafts = { ...mocks.drafts, data: [APPLIED_DRAFT] };
		mocks.execution = {
			...mocks.execution,
			data: null,
			isError: true,
			error: new Error('读取失败'),
		};
		renderSection();

		expect(screen.getByTestId('learning-path-execution-error').textContent).toContain(
			'读取失败',
		);
		expect(screen.getByRole('button', { name: '重试' })).toBeTruthy();
	});
});

describe('LearningPathSection 练习记录', () => {
	it('lists practice items with a link and latest result without claiming mastery', () => {
		mocks.drafts = { ...mocks.drafts, data: [APPLIED_DRAFT] };
		mocks.execution = {
			...mocks.execution,
			data: executionView({
				steps: [
					{
						...EXECUTION_STEP,
						evidence: {
							state: 'not-assessed',
							mastery: null,
							assessments: [],
							practice: {
								itemCount: 1,
								attemptCount: 2,
								correctAttemptCount: 1,
								lastAnsweredAt: '2026-12-06T11:00:00.000Z',
								lastCorrect: true,
								items: [
									{
										id: 'qb-1',
										prompt: '特征向量方向会怎样？',
										attemptCount: 2,
										correctAttemptCount: 1,
										lastAnsweredAt: '2026-12-06T11:00:00.000Z',
										lastCorrect: true,
									},
								],
							},
						},
					},
				],
				suggestions: [],
			}),
		};
		renderSection();

		const panel = screen.getByTestId('learning-path-execution-step-1');
		expect(within(panel).getByText('未评估')).toBeTruthy();
		const itemLink = within(panel).getByRole('link', {
			name: '特征向量方向会怎样？',
		});
		expect(itemLink.getAttribute('href')).toBe('/question-bank/qb-1');
		expect(within(panel).getByText(/最近答对于 2026-12-06 11:00/)).toBeTruthy();
		expect(within(panel).getByText(/练习记录不计入掌握度/)).toBeTruthy();
	});
});
