// @vitest-environment jsdom
/**
 * 资源表单。
 *
 * 对应 tasks 6.1：标题必填；提交载荷与领域契约一致；编辑模式预填。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ResourceFormDialog } from '@/components/resource/ResourceFormDialog';
import type { Resource } from '@/domain/learning';

const mocks = vi.hoisted(() => ({
	create: vi.fn(),
	update: vi.fn(),
	projects: [{ id: 'p-1', name: '项目一' }],
}));

vi.mock('@/hooks/use-learning-data', () => ({
	useLearningProjects: () => ({ data: mocks.projects }),
	useCreateResource: () => ({ mutateAsync: mocks.create }),
	useUpdateResource: () => ({ mutateAsync: mocks.update }),
}));

vi.mock('sonner', () => ({
	toast: { success: vi.fn(), error: vi.fn() },
}));

const TITLE_PLACEHOLDER = '例如：《线性代数及其应用》第 2 章';

function renderDialog(resource: Resource | null = null): void {
	render(
		<ResourceFormDialog open onOpenChange={() => undefined} resource={resource} />,
	);
}

afterEach(() => {
	cleanup();
	mocks.create.mockReset();
	mocks.update.mockReset();
});

describe('ResourceFormDialog', () => {
	it('标题为空时拒绝提交', async () => {
		renderDialog();

		fireEvent.click(screen.getByRole('button', { name: '创建资源' }));

		await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('资源名称不能为空'));
		expect(mocks.create).not.toHaveBeenCalled();
	});

	it('提交时发送标题与勾选的项目', async () => {
		mocks.create.mockResolvedValue({});
		renderDialog();

		fireEvent.change(screen.getByPlaceholderText(TITLE_PLACEHOLDER), {
			target: { value: '新资料' },
		});
		fireEvent.click(screen.getByRole('checkbox'));
		fireEvent.click(screen.getByRole('button', { name: '创建资源' }));

		await waitFor(() => expect(mocks.create).toHaveBeenCalled());
		expect(mocks.create).toHaveBeenCalledWith(
			expect.objectContaining({ title: '新资料', projectIds: ['p-1'] }),
		);
	});

	it('没有协议的来源域名保存为外部 HTTPS 链接', async () => {
		mocks.create.mockResolvedValue({});
		renderDialog();
		fireEvent.change(screen.getByPlaceholderText(TITLE_PLACEHOLDER), { target: { value: '资料' } });
		fireEvent.change(screen.getByPlaceholderText('https://…（可选）'), { target: { value: 'example.com/path' } });
		fireEvent.click(screen.getByRole('button', { name: '创建资源' }));
		await waitFor(() => expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ sourceUrl: 'https://example.com/path' })));
	});

	it('编辑模式预填已有字段并调用更新', async () => {
		mocks.update.mockResolvedValue({});
		const resource: Resource = {
			id: 'r-1',
			title: '已有资料',
			type: 'note',
			category: '笔记',
			sourceName: '个人笔记',
			updatedAt: '2026-11-10T15:45:57.259Z',
			projectIds: ['p-1'],
			modelSummary: '',
			summaryBasis: 'none',
			keywords: ['矩阵'],
		};
		renderDialog(resource);

		expect(screen.getByDisplayValue('已有资料')).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: '保存修改' }));

		await waitFor(() => expect(mocks.update).toHaveBeenCalled());
		expect(mocks.update).toHaveBeenCalledWith(
			expect.objectContaining({ resourceId: 'r-1' }),
		);
	});

	it('没有项目时提示可以先建资源再关联', () => {
		mocks.projects.splice(0, mocks.projects.length);
		renderDialog();

		expect(screen.getByText('还没有学习项目，可以先创建资源，之后再关联。')).toBeTruthy();
		mocks.projects.push({ id: 'p-1', name: '项目一' });
	});
});
