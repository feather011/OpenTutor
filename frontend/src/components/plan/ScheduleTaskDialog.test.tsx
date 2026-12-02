// @vitest-environment jsdom
/**
 * 「安排任务」对话框。
 *
 * 候选由服务端给出（未完成且未安排），对话框自己**不推断**谁还没被安排；
 * 因此这里验证的是：空候选时不能提交、按项目分组展示、提交带上任务与日期、
 * 失败时把原因说出来并保留对话框。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiRequestError } from '@/api/domain/learning';
import { ScheduleTaskDialog } from '@/components/plan/ScheduleTaskDialog';
import type { PlanTaskCandidate } from '@/domain/learning';

const mocks = vi.hoisted(() => ({
	schedule: vi.fn(),
}));

vi.mock('sonner', () => ({
	toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/hooks/use-learning-data', () => ({
	useScheduleTask: () => ({ mutateAsync: mocks.schedule, isPending: false }),
}));

function candidate(overrides: Partial<PlanTaskCandidate> = {}): PlanTaskCandidate {
	return {
		taskId: 't-1',
		projectId: 'p-1',
		projectName: '线性代数',
		title: '完成第 2 章习题',
		status: 'todo',
		priority: 'normal',
		estimatedMinutes: 45,
		...overrides,
	};
}

function renderDialog(candidates: PlanTaskCandidate[], defaultDate = '2026-11-20') {
	const onOpenChange = vi.fn();
	render(
		<ScheduleTaskDialog
			open
			onOpenChange={onOpenChange}
			candidates={candidates}
			defaultDate={defaultDate}
		/>,
	);
	return { onOpenChange };
}

beforeEach(() => {
	mocks.schedule.mockReset();
});

afterEach(() => {
	cleanup();
});

describe('候选为空', () => {
	it('说明为什么没有可安排的任务，并禁用提交', () => {
		renderDialog([]);

		expect(screen.getByTestId('plan-candidates-empty')).toBeTruthy();
		expect(screen.getByText('没有可安排的任务')).toBeTruthy();
		expect((screen.getByRole('button', { name: '安排' }) as HTMLButtonElement).disabled).toBe(
			true,
		);
	});
});

describe('安排', () => {
	it('候选按项目分组展示，并带上预计时长', () => {
		renderDialog([
			candidate(),
			candidate({ taskId: 't-2', title: '推导特征值', estimatedMinutes: 60 }),
			candidate({
				taskId: 't-3',
				projectId: 'p-2',
				projectName: '历史',
				title: '整理时间线',
				estimatedMinutes: 20,
			}),
		]);

		expect(screen.getByText('线性代数')).toBeTruthy();
		expect(screen.getByText('历史')).toBeTruthy();
		expect(screen.getByText('45 分钟')).toBeTruthy();
		expect(screen.getByText('60 分钟')).toBeTruthy();
	});

	it('日期默认取当前视图的日期', () => {
		renderDialog([candidate()], '2026-11-25');

		expect((screen.getByLabelText('安排日期') as HTMLInputElement).value).toBe('2026-11-25');
	});

	it('选任务 + 改日期后提交，调用真正的安排接口并关闭对话框', async () => {
		mocks.schedule.mockResolvedValue({ id: 'pe-1' });
		const { onOpenChange } = renderDialog([candidate()]);

		fireEvent.click(screen.getByLabelText('安排任务「完成第 2 章习题」'));
		fireEvent.change(screen.getByLabelText('安排日期'), {
			target: { value: '2026-11-21' },
		});
		fireEvent.click(screen.getByRole('button', { name: '安排' }));

		await waitFor(() =>
			expect(mocks.schedule).toHaveBeenCalledWith({
				taskId: 't-1',
				plannedDate: '2026-11-21',
			}),
		);
		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
	});

	it('没选任务就提交：给出提示且不发请求', async () => {
		renderDialog([candidate()]);

		fireEvent.click(screen.getByRole('button', { name: '安排' }));

		await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('请选择一个任务'));
		expect(mocks.schedule).not.toHaveBeenCalled();
	});

	it('重复安排（409）时显示后端给的原因，对话框保留', async () => {
		mocks.schedule.mockRejectedValue(
			new ApiRequestError('任务已经安排过了', { status: 409, code: 'conflict' }),
		);
		const { onOpenChange } = renderDialog([candidate()]);

		fireEvent.click(screen.getByLabelText('安排任务「完成第 2 章习题」'));
		fireEvent.click(screen.getByRole('button', { name: '安排' }));

		await waitFor(() =>
			expect(screen.getByRole('alert').textContent).toContain('任务已经安排过了'),
		);
		expect(onOpenChange).not.toHaveBeenCalledWith(false);
		expect((screen.getByRole('button', { name: '安排' }) as HTMLButtonElement).disabled).toBe(
			false,
		);
	});
});
