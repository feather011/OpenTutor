// @vitest-environment jsdom
/**
 * 计划里的一行安排。
 *
 * 关键语义：勾选就是**完成任务**（计划没有自己的完成状态）；截止日期只做展示，
 * 安排晚于截止时给出提示但不自动修改任何一边。
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PlanEntry } from '@/domain/learning';
import { PlanEntryRow } from '@/pages/plan/PlanEntryRow';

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

function renderRow(overrides: Partial<PlanEntry> = {}, props: Record<string, unknown> = {}) {
	const handlers = {
		onComplete: vi.fn(),
		onStatusChange: vi.fn(),
		onMove: vi.fn(),
		onRemove: vi.fn(),
	};
	render(<PlanEntryRow entry={entry(overrides)} {...handlers} {...props} />);
	return handlers;
}

afterEach(() => {
	cleanup();
});

describe('展示', () => {
	it('展示标题、项目、时长与状态', () => {
		renderRow();

		expect(screen.getByText('完成第 2 章习题')).toBeTruthy();
		expect(screen.getByText('线性代数')).toBeTruthy();
		expect(screen.getByText('45 分钟')).toBeTruthy();
		expect(screen.getByText('待开始')).toBeTruthy();
	});

	it('没有截止日期时不显示截止徽标', () => {
		renderRow();

		expect(screen.queryByText(/截止/)).toBeNull();
	});

	it('安排晚于截止日期时提示「安排在截止之后」，但不改任何一边', () => {
		renderRow({ plannedDate: '2026-11-25', dueDate: '2026-11-20' });

		expect(screen.getByText(/安排在截止之后/)).toBeTruthy();
	});

	it('安排在截止日期当天或之前不提示', () => {
		renderRow({ plannedDate: '2026-11-20', dueDate: '2026-11-20' });

		expect(screen.queryByText(/安排在截止之后/)).toBeNull();
	});

	it('高优先级显示优先级徽标', () => {
		renderRow({ priority: 'high' });

		expect(screen.getByText('高')).toBeTruthy();
	});

	it('已完成：勾选框选中且禁用，标题划线，不能再点', () => {
		const handlers = renderRow({ status: 'done' });

		const checkbox = screen.getByRole('checkbox', { name: '完成「完成第 2 章习题」' });
		expect((checkbox as HTMLButtonElement).getAttribute('aria-checked')).toBe('true');
		expect((checkbox as HTMLButtonElement).disabled).toBe(true);

		fireEvent.click(checkbox);
		expect(handlers.onComplete).not.toHaveBeenCalled();
	});
});

describe('操作', () => {
	it('勾选完成调用 onComplete，传的是任务 id', () => {
		const handlers = renderRow();

		fireEvent.click(screen.getByRole('checkbox', { name: '完成「完成第 2 章习题」' }));

		expect(handlers.onComplete).toHaveBeenCalledWith('t-1');
	});

	it('提交中禁用勾选，避免重复提交', () => {
		renderRow({}, { pendingTaskId: 't-1' });

		expect(
			(screen.getByRole('checkbox', { name: '完成「完成第 2 章习题」' }) as HTMLButtonElement)
				.disabled,
		).toBe(true);
	});

	it('移动按钮把整条安排交给对话框', () => {
		const handlers = renderRow();

		fireEvent.click(screen.getByRole('button', { name: '移动「完成第 2 章习题」' }));

		expect(handlers.onMove).toHaveBeenCalledWith(expect.objectContaining({ id: 'pe-1' }));
	});

	it('移除按钮把整条安排交给确认框', () => {
		const handlers = renderRow();

		fireEvent.click(screen.getByRole('button', { name: '从计划移除「完成第 2 章习题」' }));

		expect(handlers.onRemove).toHaveBeenCalledWith(expect.objectContaining({ id: 'pe-1' }));
	});
});
