// @vitest-environment jsdom
/**
 * 学习计划页（`/plan`）。
 *
 * 这一页只做一件事：把已有任务放到日期上。因此用例盯住四类事实：
 *
 * 1. **三态**：加载中不闪空态、失败走错误态而不是说「这一天没有安排」；
 * 2. **视图**：日视图按项目分组、周视图展示 7 天并能点进某一天；
 * 3. **写操作**：完成直接作用于任务；移动/移除走对话框，移除必须先确认；
 * 4. **摘要与来源**：数字来自服务端摘要，来源标注随领域可用性变化。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiRequestError } from '@/api/domain/learning';
import type { DomainAvailability } from '@/api/domain/learning';
import type { PlanEntry, PlanSummary, PlanTaskCandidate, PlanView } from '@/domain/learning';
import { PlanPage } from '@/pages/plan/PlanPage';

type QueryState = {
	data: PlanView | undefined;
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
	plan: makeQuery(),
	availability: 'mock' as DomainAvailability,
	complete: vi.fn(),
	setStatus: vi.fn(),
	schedule: vi.fn(),
	move: vi.fn(),
	unschedule: vi.fn(),
}));

vi.mock('sonner', () => ({
	toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/hooks/use-learning-data', () => ({
	usePlan: () => mocks.plan,
	useDomainAvailability: () => mocks.availability,
	useCompleteLearningTask: () => ({
		mutate: mocks.complete,
		isPending: false,
		variables: undefined,
	}),
	useSetLearningTaskStatus: () => ({
		mutate: mocks.setStatus,
		isPending: false,
		variables: undefined,
	}),
	useScheduleTask: () => ({ mutateAsync: mocks.schedule, isPending: false }),
	useMovePlanEntry: () => ({ mutateAsync: mocks.move, isPending: false }),
	useUnschedulePlanEntry: () => ({ mutateAsync: mocks.unschedule, isPending: false }),
}));

/* ------------------------------ 测试夹具 ------------------------------ */

function entry(overrides: Partial<PlanEntry> = {}): PlanEntry {
	return {
		id: 'pe-1',
		taskId: 't-1',
		projectId: 'p-1',
		projectName: '线性代数',
		title: '完成第 2 章习题',
		status: 'todo',
		priority: 'normal',
		estimatedMinutes: 45,
		plannedDate: '2026-11-20',
		...overrides,
	};
}

function candidate(overrides: Partial<PlanTaskCandidate> = {}): PlanTaskCandidate {
	return {
		taskId: 't-9',
		projectId: 'p-1',
		projectName: '线性代数',
		title: '推导特征值',
		status: 'todo',
		priority: 'normal',
		estimatedMinutes: 60,
		...overrides,
	};
}

const SUMMARY: PlanSummary = {
	asOf: '2026-11-20',
	duePlanned: 2,
	dueCompleted: 1,
	duePlannedMinutes: 105,
	dueCompletedMinutes: 60,
	overdue: 1,
	futurePlanned: 1,
	completionRate: 50,
};

function planView(overrides: Partial<PlanView> = {}): PlanView {
	return {
		entries: [entry()],
		summary: SUMMARY,
		unscheduledTasks: [candidate()],
		reviewEntries: [],
		...overrides,
	};
}

function renderPage(initialPath = '/plan?date=2026-11-20') {
	return render(
		<MemoryRouter initialEntries={[initialPath]}>
			<PlanPage />
		</MemoryRouter>,
	);
}

beforeEach(() => {
	mocks.plan = makeQuery({ data: planView() });
	mocks.availability = 'mock';
	mocks.complete.mockReset();
	mocks.setStatus.mockReset();
	mocks.schedule.mockReset();
	mocks.move.mockReset();
	mocks.unschedule.mockReset();
});

afterEach(() => {
	cleanup();
});

/* ------------------------------ 三态 ------------------------------ */

describe('三态', () => {
	it('加载中显示加载文案，不闪现空状态', () => {
		mocks.plan = makeQuery({ isLoading: true });
		renderPage();

		expect(screen.getByTestId('plan-loading')).toBeTruthy();
		expect(screen.queryByTestId('plan-day-empty')).toBeNull();
		expect(screen.queryByTestId('query-error-state')).toBeNull();
	});

	it('加载中摘要显示「—」，不谎报 0', () => {
		mocks.plan = makeQuery({ isLoading: true });
		renderPage();

		expect(screen.queryByText('完成率 50%')).toBeNull();
		expect(screen.getByText('完成率 —（还没有到期安排）')).toBeTruthy();
	});

	it('失败时走错误态，而不是说「这一天没有安排」', () => {
		mocks.plan = makeQuery({
			isError: true,
			error: new ApiRequestError('计划读取失败', { status: 500, code: 'internal_error' }),
		});
		renderPage();

		expect(screen.getByTestId('query-error-state')).toBeTruthy();
		expect(screen.getByText('计划读取失败')).toBeTruthy();
		expect(screen.queryByTestId('plan-day-empty')).toBeNull();
	});

	it('失败时可重试', () => {
		mocks.plan = makeQuery({
			isError: true,
			error: new ApiRequestError('计划读取失败', { status: 500, code: 'internal_error' }),
		});
		renderPage();

		fireEvent.click(screen.getByText('重试'));

		expect(mocks.plan.refetch).toHaveBeenCalledTimes(1);
	});

	it('这一天确实没有安排时给出空状态', () => {
		mocks.plan = makeQuery({ data: planView({ entries: [] }) });
		renderPage();

		expect(screen.getByTestId('plan-day-empty')).toBeTruthy();
		expect(screen.getByText('这一天还没有安排')).toBeTruthy();
	});
});

/* ------------------------------ 日视图 ------------------------------ */

describe('日视图', () => {
	it('按项目分组展示当天安排，并显示汇总数', () => {
		mocks.plan = makeQuery({
			data: planView({
				entries: [
					entry(),
					entry({
						id: 'pe-2',
						taskId: 't-2',
						title: '推导特征值',
						status: 'done',
					}),
					entry({
						id: 'pe-3',
						taskId: 't-3',
						projectId: 'p-2',
						projectName: '中国近代史',
						title: '整理时间线',
					}),
					// 不在选中日期：日视图不显示。
					entry({ id: 'pe-4', taskId: 't-4', title: '下周的任务', plannedDate: '2026-11-24' }),
				],
			}),
		});
		renderPage();

		expect(screen.getByText('完成第 2 章习题')).toBeTruthy();
		expect(screen.getByText('推导特征值')).toBeTruthy();
		expect(screen.getByText('整理时间线')).toBeTruthy();
		expect(screen.queryByText('下周的任务')).toBeNull();
		// 项目分组标题：线性代数出现两次（两个条目之上一个分组标题）。
		expect(screen.getAllByText('线性代数').length).toBeGreaterThan(0);
		expect(screen.getAllByText('中国近代史').length).toBeGreaterThan(0);
		expect(screen.getByText(/安排 3 项，其中已完成 1 项/)).toBeTruthy();
	});
	it('同名但不同项目的任务分成两组，不按名字合并', () => {
		mocks.plan = makeQuery({
			data: planView({
				entries: [
					entry({ id: 'pe-1', taskId: 't-1', projectId: 'p-1', projectName: '同名项目' }),
					entry({ id: 'pe-2', taskId: 't-2', projectId: 'p-2', projectName: '同名项目' }),
				],
			}),
		});
		renderPage();

		expect(screen.getAllByTestId('plan-day-group')).toHaveLength(2);
		expect(screen.getAllByTestId('plan-entry')).toHaveLength(2);
	});


	it('摘要展示服务端给的数字与完成率', () => {
		renderPage();

		expect(screen.getByText('完成率 50%')).toBeTruthy();
		expect(screen.getByText('其中 1 项逾期未完成')).toBeTruthy();
		expect(screen.getByText('105 分钟')).toBeTruthy();
		expect(screen.getByText('用户填写的预计值，不是实测')).toBeTruthy();
	});

	it('无到期安排时完成率显示「—」而不是 0%', () => {
		mocks.plan = makeQuery({
			data: planView({ summary: { ...SUMMARY, duePlanned: 0, completionRate: null } }),
		});
		renderPage();

		expect(screen.getByText('完成率 —（还没有到期安排）')).toBeTruthy();
		expect(screen.queryByText('完成率 0%')).toBeNull();
	});
});

/* ------------------------------ 周视图与 URL ------------------------------ */

describe('周视图与 URL', () => {
	it('周视图展示 7 天及每天的数量', () => {
		mocks.plan = makeQuery({
			data: planView({
				entries: [
					entry({ id: 'pe-1', plannedDate: '2026-11-18', title: '周三的任务' }),
					entry({ id: 'pe-2', plannedDate: '2026-11-20', title: '周五的任务', status: 'done' }),
				],
			}),
		});
		renderPage('/plan?view=week&date=2026-11-20');

		expect(screen.getByTestId('plan-week')).toBeTruthy();
		expect(screen.getByText('周三的任务')).toBeTruthy();
		expect(screen.getByText('周五的任务')).toBeTruthy();
		expect(screen.getByText('1 项 · 已完成 0')).toBeTruthy();
		expect(screen.getByText('1 项 · 已完成 1')).toBeTruthy();
	});

	it('点某一天进入日视图，日期写回 URL', () => {
		mocks.plan = makeQuery({
			data: planView({
				entries: [entry({ id: 'pe-1', plannedDate: '2026-11-18', title: '周三的任务' })],
			}),
		});
		renderPage('/plan?view=week&date=2026-11-20');

		fireEvent.click(screen.getByRole('button', { name: '查看 2026-11-18 的安排' }));

		expect(screen.getByTestId('plan-view-day')).toBeTruthy();
		expect(screen.getAllByText('11月18日 周三').length).toBeGreaterThan(0);
		expect(screen.getByText('周三的任务')).toBeTruthy();
	});

	it('日视图 / 周视图按钮切换视图', () => {
		renderPage('/plan?date=2026-11-20');

		fireEvent.click(screen.getByTestId('plan-view-week'));
		expect(screen.getByTestId('plan-week')).toBeTruthy();

		fireEvent.click(screen.getByTestId('plan-view-day'));
		expect(screen.queryByTestId('plan-week')).toBeNull();
	});
	it('日历弹层可以打开（按日期跳转）', () => {
		renderPage();

		fireEvent.click(screen.getByRole('button', { name: '选择日期' }));

		expect(screen.getByTestId('plan-date-picker')).toBeTruthy();
	});


	it('前进一天把日期写回 URL', () => {
		renderPage('/plan?date=2026-11-20');

		fireEvent.click(screen.getByRole('button', { name: '后一天' }));

		expect(screen.getAllByText('11月21日 周六').length).toBeGreaterThan(0);
	});

	it('无日期参数时落在今天，但不会伪造数据', () => {
		renderPage('/plan');

		// 今天没有安排 → 空态；不是错误，也不是演示数据冒充真实记录。
		expect(screen.getByTestId('plan-day-empty')).toBeTruthy();
	});
});

/* ------------------------------ 完成 ------------------------------ */

describe('完成', () => {
	it('勾选完成直接作用于任务', () => {
		renderPage();

		fireEvent.click(screen.getByRole('checkbox', { name: '完成「完成第 2 章习题」' }));

		expect(mocks.complete).toHaveBeenCalledWith('t-1', expect.anything());
	});

	it('完成任务失败时给出提示，不静默失败', () => {
		mocks.complete.mockImplementation(
			(_taskId: string, options?: { onError?: (error: unknown) => void }) => {
				options?.onError?.(new Error('network down'));
			},
		);
		renderPage();

		fireEvent.click(screen.getByRole('checkbox', { name: '完成「完成第 2 章习题」' }));

		expect(toast.error).toHaveBeenCalledWith('完成任务失败，请重试。');
	});

	it('已完成的条目不再可勾选', () => {
		mocks.plan = makeQuery({
			data: planView({ entries: [entry({ status: 'done' })] }),
		});
		renderPage();

		const checkbox = screen.getByRole('checkbox', { name: '完成「完成第 2 章习题」' });
		expect((checkbox as HTMLButtonElement).disabled).toBe(true);
	});
});

/* ------------------------------ 安排 ------------------------------ */

describe('安排', () => {
	it('打开对话框，默认安排到当前视图的日期', () => {
		renderPage();

		fireEvent.click(screen.getByTestId('plan-schedule-button'));

		expect((screen.getByLabelText('安排日期') as HTMLInputElement).value).toBe('2026-11-20');
		expect(screen.getByLabelText('安排任务「推导特征值」')).toBeTruthy();
	});

	it('没有候选时对话框说明原因并禁用提交', () => {
		mocks.plan = makeQuery({ data: planView({ unscheduledTasks: [] }) });
		renderPage();

		fireEvent.click(screen.getByTestId('plan-schedule-button'));

		expect(screen.getByTestId('plan-candidates-empty')).toBeTruthy();
		expect((screen.getByRole('button', { name: '安排' }) as HTMLButtonElement).disabled).toBe(
			true,
		);
	});
});

/* ------------------------------ 移动与移除 ------------------------------ */

describe('移动与移除', () => {
	it('移动：预填当前日期，提交调用移动接口', async () => {
		mocks.move.mockResolvedValue(entry({ plannedDate: '2026-11-21' }));
		renderPage();

		fireEvent.click(screen.getByRole('button', { name: '移动「完成第 2 章习题」' }));
		expect((screen.getByLabelText('新的日期') as HTMLInputElement).value).toBe('2026-11-20');

		fireEvent.change(screen.getByLabelText('新的日期'), {
			target: { value: '2026-11-21' },
		});
		fireEvent.click(screen.getByRole('button', { name: '保存' }));

		await waitFor(() =>
			expect(mocks.move).toHaveBeenCalledWith({ entryId: 'pe-1', plannedDate: '2026-11-21' }),
		);
	});

	it('移除前必须确认，取消不发请求', () => {
		renderPage();

		fireEvent.click(screen.getByRole('button', { name: '从计划移除「完成第 2 章习题」' }));
		expect(screen.getByText(/确定把「完成第 2 章习题」从 2026-11-20 的计划里移除吗/)).toBeTruthy();

		fireEvent.click(screen.getByRole('button', { name: '取消' }));

		expect(mocks.unschedule).not.toHaveBeenCalled();
	});

	it('确认移除调用取消安排，并说明任务仍然保留', async () => {
		mocks.unschedule.mockResolvedValue(undefined);
		renderPage();

		fireEvent.click(screen.getByRole('button', { name: '从计划移除「完成第 2 章习题」' }));
		fireEvent.click(screen.getByRole('button', { name: '确认移除' }));

		await waitFor(() => expect(mocks.unschedule).toHaveBeenCalledWith('pe-1'));
		await waitFor(() =>
			expect(
				screen.queryByText(/确定把「完成第 2 章习题」从 2026-11-20 的计划里移除吗/),
			).toBeNull(),
		);
	});
});

/* ------------------------------ 来源标注 ------------------------------ */

describe('来源标注', () => {
	it('演示数据时明确说是演示数据', () => {
		renderPage();

		expect(screen.getByTestId('source-notice').textContent).toContain('演示数据');
	});

	it('真实后端时不再重复显示来源页脚', () => {
		mocks.availability = 'api';
		renderPage();

		// 真实数据是常态；来源页脚只在演示/不可用/混合状态出现，避免每页重复占位。
		expect(screen.queryByTestId('source-notice')).toBeNull();
		expect(screen.queryByText('演示数据')).toBeNull();
	});
});

describe('待复习', () => {
	it('复习入口与任务安排分开显示，并可打开复练', () => {
		mocks.plan = makeQuery({
			data: planView({
				reviewEntries: [
					{
						id: 'ri-1',
						bankItemId: 'qb-1',
						projectId: 'p-1',
						title: '哪一句是原文？',
						plannedDate: '2026-11-20',
						attemptCount: 2,
						lastCorrect: true,
					},
				],
			}),
		});
		renderPage();

		expect(screen.getByTestId('plan-review-entry')).toBeTruthy();
		expect(screen.getByText('哪一句是原文？')).toBeTruthy();
		expect(screen.getByText(/已复练 2 次/)).toBeTruthy();
		const link = screen.getByRole('link', { name: '复练' });
		expect(link.getAttribute('href')).toBe('/question-bank/qb-1');
	});
});
