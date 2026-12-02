// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MentorSourcesPanel } from '@/components/mentor/MentorSourcesPanel';

const mocks = vi.hoisted(() => ({
	resources: {
		data: [] as unknown[],
		isLoading: false,
		isError: false,
		error: null as unknown,
		refetch: vi.fn(),
	},
	setResources: { mutateAsync: vi.fn(), isPending: false },
}));

vi.mock('@/hooks/use-learning-data', () => ({
	useLearningResourcesByProject: () => mocks.resources,
	useSetMentorSessionResources: () => mocks.setResources,
}));

const RESOURCES = [
	{ id: 'r-1', title: '精读笔记' },
	{ id: 'r-2', title: '课程讲义' },
];

afterEach(cleanup);

beforeEach(() => {
	mocks.resources = {
		...mocks.resources,
		data: RESOURCES,
	};
	mocks.setResources = { mutateAsync: vi.fn().mockResolvedValue({}), isPending: false };
});

describe('MentorSourcesPanel', () => {
	it('显示已选资料，并说明未选择时导师读不到原文', () => {
		render(
			<MentorSourcesPanel sessionId="s-1" projectId="p-1" selectedResourceIds={[]} />,
		);
		expect(screen.getByText(/未选择/)).toBeTruthy();
	});

	it('添加资料时提交完整的选中列表', async () => {
		render(
			<MentorSourcesPanel sessionId="s-1" projectId="p-1" selectedResourceIds={['r-1']} />,
		);
		fireEvent.change(screen.getByLabelText('添加资料'), { target: { value: 'r-2' } });
		await waitFor(() =>
			expect(mocks.setResources.mutateAsync).toHaveBeenCalledWith({
				sessionId: 's-1',
				resourceIds: ['r-1', 'r-2'],
			}),
		);
	});

	it('移除资料时只保留其余项', async () => {
		render(
			<MentorSourcesPanel
				sessionId="s-1"
				projectId="p-1"
				selectedResourceIds={['r-1', 'r-2']}
			/>,
		);
		fireEvent.click(screen.getByLabelText('移除 精读笔记'));
		await waitFor(() =>
			expect(mocks.setResources.mutateAsync).toHaveBeenCalledWith({
				sessionId: 's-1',
				resourceIds: ['r-2'],
			}),
		);
	});

	it('已删除或移出项目的选择标记为失效，并提示先移除', async () => {
		render(
			<MentorSourcesPanel
				sessionId="s-1"
				projectId="p-1"
				selectedResourceIds={['r-1', 'r-gone']}
			/>,
		);
		expect(screen.getByText('已失效的资料')).toBeTruthy();
		expect(screen.getByText(/已删除或移出本项目/)).toBeTruthy();
		expect(screen.getByLabelText('移除 已失效的资料')).toBeTruthy();
	});

	it('移除一个失效选择时清理同一会话的所有失效资料', async () => {
		render(
			<MentorSourcesPanel
				sessionId="s-1"
				projectId="p-1"
				selectedResourceIds={['r-gone', 'r-1', 'r-also-gone']}
			/>,
		);
		fireEvent.click(screen.getAllByRole('button', { name: '移除 已失效的资料' })[0]!);
		await waitFor(() =>
			expect(mocks.setResources.mutateAsync).toHaveBeenCalledWith({
				sessionId: 's-1',
				resourceIds: ['r-1'],
			}),
		);
	});

	it('更新失败时保留原选择并显示错误', async () => {
		mocks.setResources = {
			mutateAsync: vi.fn().mockRejectedValue(new Error('资料不存在')),
			isPending: false,
		};
		render(
			<MentorSourcesPanel sessionId="s-1" projectId="p-1" selectedResourceIds={['r-1']} />,
		);
		fireEvent.click(screen.getByLabelText('移除 精读笔记'));
		expect(await screen.findByRole('alert')).toBeTruthy();
	});
});
