// @vitest-environment jsdom
/** 添加网页：预览、恢复未完成候选、确认与容量提示。 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiRequestError } from '@/api/domain/learning';
import { WebResourceImportButton } from '@/components/resource/WebResourceImportButton';
import type { Resource, WebPreview } from '@/domain/learning';

const mocks = vi.hoisted(() => ({
	create: vi.fn(),
	confirm: vi.fn(),
	cancel: vi.fn(),
	previews: vi.fn(),
	detail: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/hooks/use-learning-data', () => ({
	useDomainAvailability: () => 'api',
	useLearningProjects: () => ({
		data: [
			{ id: 'p-1', name: '线性代数' },
			{ id: 'p-2', name: '概率论' },
		],
	}),
	useCreateWebPreview: () => ({ mutateAsync: mocks.create, isPending: false }),
	useConfirmWebPreview: () => ({ mutateAsync: mocks.confirm, isPending: false }),
	useCancelWebPreview: () => ({ mutateAsync: mocks.cancel, isPending: false }),
	useWebPreviews: () => mocks.previews(),
	useWebPreview: () => mocks.detail(),
}));

const PREVIEW: WebPreview = {
	candidateId: 'c-1',
	status: 'pending',
	projectId: 'p-1',
	title: '特征值分解入门',
	sourceName: 'example.org',
	requestedUrl: 'https://example.org/article',
	resolvedUrl: 'https://example.org/article',
	excerpt: '第一段摘录',
	textBytes: 40,
	textChars: 20,
	paragraphCount: 3,
	truncated: false,
	coverage: {
		htmlBytes: 1000,
		textChars: 20,
		paragraphCount: 3,
		characterLimit: 400_000,
		paragraphLimit: 5_000,
		truncated: false,
	},
	fetchedAt: '2026-12-07T00:00:00Z',
	expiresAt: '2026-12-07T00:30:00Z',
	createdAt: '2026-12-07T00:00:00Z',
};

const CONFIRMED: Resource = {
	id: 'r-1',
	title: '特征值分解入门',
	type: 'web',
	category: '',
	sourceName: 'example.org',
	sourceUrl: 'https://example.org/article',
	updatedAt: '2026-12-07T00:00:00Z',
	projectIds: ['p-1'],
	modelSummary: '',
	summaryBasis: 'none',
	keywords: [],
};

function renderButton(projectId?: string) {
	return render(
		<MemoryRouter>
			<WebResourceImportButton projectId={projectId} />
		</MemoryRouter>,
	);
}

beforeEach(() => {
	mocks.create.mockReset().mockResolvedValue(PREVIEW);
	mocks.confirm.mockReset().mockResolvedValue(CONFIRMED);
	mocks.cancel.mockReset().mockResolvedValue(undefined);
	mocks.previews.mockReset().mockReturnValue({ data: [], isLoading: false });
	mocks.detail.mockReset().mockReturnValue({
		data: { ...PREVIEW, text: '第一段\n\n第二段' },
		isLoading: false,
	});
});

afterEach(cleanup);

describe('WebResourceImportButton', () => {
	it('提交 URL 后预览，可展开完整内容并确认', async () => {
		renderButton('p-1');
		fireEvent.click(screen.getByRole('button', { name: /添加网页/ }));
		fireEvent.change(screen.getByLabelText('网页地址'), {
			target: { value: 'https://example.org/article' },
		});
		fireEvent.click(screen.getByRole('button', { name: '获取预览' }));

		await waitFor(() =>
			expect(mocks.create).toHaveBeenCalledWith({
				url: 'https://example.org/article',
				projectId: 'p-1',
			}),
		);
		expect((await screen.findByTestId('web-preview-title')).textContent).toContain(
			'特征值分解入门',
		);

		fireEvent.click(screen.getByRole('button', { name: '查看完整提取内容' }));
		expect((await screen.findByTestId('web-preview-full-text')).textContent).toContain('第二段');

		fireEvent.click(screen.getByRole('button', { name: '保存为资料' }));
		await waitFor(() => expect(mocks.confirm).toHaveBeenCalledWith('c-1'));
		expect((await screen.findByRole('link', { name: '开始阅读' })).getAttribute('href')).toBe(
			'/read/r-1?projectId=p-1',
		);
		expect(
			screen.getByRole('link', { name: /打开原网页/ }).getAttribute('rel'),
		).toBe('noopener noreferrer');
	});

	it('关闭再打开后从服务端候选列表恢复，可取消', async () => {
		mocks.previews.mockReturnValue({ data: [PREVIEW], isLoading: false });
		renderButton();
		fireEvent.click(screen.getByRole('button', { name: /添加网页/ }));
		expect((await screen.findByTestId('web-preview-list')).textContent).toContain(
			'特征值分解入门',
		);
		fireEvent.click(screen.getByRole('button', { name: '继续查看' }));
		expect(screen.getByTestId('web-preview-title')).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: '取消预览' }));
		await waitFor(() => expect(mocks.cancel).toHaveBeenCalledWith('c-1'));
	});

	it('切换项目会清空当前预览，重新获取使用新项目', async () => {
		mocks.create
			.mockReset()
			.mockResolvedValueOnce(PREVIEW)
			.mockResolvedValueOnce({
				...PREVIEW,
				candidateId: 'c-2',
				projectId: 'p-2',
				requestedUrl: 'https://example.org/another',
				resolvedUrl: 'https://example.org/another',
				title: '概率文章',
			});
		renderButton();
		fireEvent.click(screen.getByRole('button', { name: /添加网页/ }));
		fireEvent.change(screen.getByLabelText('关联项目'), { target: { value: 'p-1' } });
		fireEvent.change(screen.getByLabelText('网页地址'), {
			target: { value: 'https://example.org/article' },
		});
		fireEvent.click(screen.getByRole('button', { name: '获取预览' }));
		expect(await screen.findByTestId('web-preview-title')).toBeTruthy();
		expect(screen.getByTestId('web-preview-project').textContent).toContain('线性代数');

		fireEvent.change(screen.getByLabelText('关联项目'), { target: { value: 'p-2' } });
		expect(screen.queryByTestId('web-preview-title')).toBeNull();
		fireEvent.change(screen.getByLabelText('网页地址'), {
			target: { value: 'https://example.org/another' },
		});
		fireEvent.click(screen.getByRole('button', { name: '获取预览' }));
		expect((await screen.findByTestId('web-preview-title')).textContent).toContain('概率文章');
		expect(mocks.create).toHaveBeenLastCalledWith({
			url: 'https://example.org/another',
			projectId: 'p-2',
		});
		expect(screen.getByTestId('web-preview-project').textContent).toContain('概率论');

		fireEvent.click(screen.getByRole('button', { name: '重新获取' }));
		await waitFor(() =>
			expect(mocks.create).toHaveBeenLastCalledWith({
				url: 'https://example.org/another',
				projectId: 'p-2',
			}),
		);
	});

	it('容量满时保留候选列表并显示可处理的提示', async () => {
		mocks.previews.mockReturnValue({ data: [PREVIEW], isLoading: false });
		mocks.create.mockRejectedValue(
			new ApiRequestError('容量已满', {
				status: 409,
				code: 'web_preview_capacity_reached',
			}),
		);
		renderButton();
		fireEvent.click(screen.getByRole('button', { name: /添加网页/ }));
		fireEvent.change(screen.getByLabelText('网页地址'), {
			target: { value: 'https://example.org/another' },
		});
		fireEvent.click(screen.getByRole('button', { name: '获取预览' }));

		expect(await screen.findByText(/未完成的网页预览已达上限/)).toBeTruthy();
		expect(screen.getByTestId('web-preview-list').textContent).toContain('特征值分解入门');
		expect(screen.getByTestId('web-preview-list').textContent).toContain('线性代数');
		expect(screen.queryByRole('button', { name: '保存为资料' })).toBeNull();
	});

	it('当前项目外的候选占满容量时仍然可见并可处理', async () => {
		mocks.previews.mockReturnValue({
			data: [
				PREVIEW,
				{
					...PREVIEW,
					candidateId: 'c-unlinked',
					projectId: undefined,
					title: '未关联候选',
				},
			],
			isLoading: false,
		});
		mocks.create.mockRejectedValue(
			new ApiRequestError('容量已满', {
				status: 409,
				code: 'web_preview_capacity_reached',
			}),
		);
		renderButton('p-2');
		fireEvent.click(screen.getByRole('button', { name: /添加网页/ }));
		expect(screen.getByTestId('web-preview-list').textContent).toContain('线性代数');
		expect(screen.getByTestId('web-preview-list').textContent).toContain('仅保存到资料库');
		fireEvent.change(screen.getByLabelText('网页地址'), {
			target: { value: 'https://example.org/overflow' },
		});
		fireEvent.click(screen.getByRole('button', { name: '获取预览' }));
		expect(await screen.findByText(/未完成的网页预览已达上限/)).toBeTruthy();
		expect(screen.getByTestId('web-preview-list').textContent).toContain('未关联候选');
	});

	it('候选列表加载失败时显示错误和重试，不冒充空列表', async () => {
		const refetch = vi.fn();
		mocks.previews.mockReturnValue({
			data: undefined,
			isLoading: false,
			isError: true,
			error: new Error('network'),
			refetch,
		});
		renderButton('p-1');
		fireEvent.click(screen.getByRole('button', { name: /添加网页/ }));
		expect(screen.getByTestId('web-preview-list-error')).toBeTruthy();
		expect(screen.queryByText('没有未完成的网页预览。')).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: '重试' }));
		expect(refetch).toHaveBeenCalled();
	});

	it('有缓存时刷新失败保留列表并提示可能过期', async () => {
		mocks.previews.mockReturnValue({
			data: [PREVIEW],
			isLoading: false,
			isError: true,
			error: new Error('network'),
			refetch: vi.fn(),
		});
		renderButton('p-1');
		fireEvent.click(screen.getByRole('button', { name: /添加网页/ }));
		expect(screen.getByTestId('web-preview-list-stale')).toBeTruthy();
		expect(screen.getByTestId('web-preview-list').textContent).toContain('特征值分解入门');
	});

	it('缓存为空时刷新失败显示状态未知，并保留重试', async () => {
		const refetch = vi.fn();
		mocks.previews.mockReturnValue({
			data: [],
			isLoading: false,
			isError: true,
			error: new Error('network'),
			refetch,
		});
		renderButton('p-1');
		fireEvent.click(screen.getByRole('button', { name: /添加网页/ }));
		const unknown = screen.getByTestId('web-preview-list-empty-unknown');
		expect(unknown.textContent).toContain('上次读取时为空');
		expect(unknown.textContent).toContain('无法确认');
		expect(screen.queryByText('没有未完成的网页预览。')).toBeNull();
		expect(screen.queryByTestId('web-preview-list-stale')).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: '重试' }));
		expect(refetch).toHaveBeenCalled();
	});

	it('成功且没有候选时显示空列表', async () => {
		mocks.previews.mockReturnValue({
			data: [],
			isLoading: false,
			isError: false,
			error: null,
			refetch: vi.fn(),
		});
		renderButton('p-1');
		fireEvent.click(screen.getByRole('button', { name: /添加网页/ }));
		expect(screen.getByText('没有未完成的网页预览。')).toBeTruthy();
		expect(screen.queryByTestId('web-preview-list-empty-unknown')).toBeNull();
		expect(screen.queryByTestId('web-preview-list-error')).toBeNull();
		expect(screen.queryByTestId('web-preview-list-stale')).toBeNull();
	});

	it('抓取失败给出可读错误且不产生预览', async () => {
		mocks.create.mockRejectedValue(
			new ApiRequestError('来源不是可读取的网页', {
				status: 422,
				code: 'web_preview_no_content',
			}),
		);
		renderButton('p-1');
		fireEvent.click(screen.getByRole('button', { name: /添加网页/ }));
		fireEvent.change(screen.getByLabelText('网页地址'), {
			target: { value: 'https://example.org/spa' },
		});
		fireEvent.click(screen.getByRole('button', { name: '获取预览' }));
		expect((await screen.findByRole('alert')).textContent).toContain('来源不是可读取的网页');
		expect(screen.queryByTestId('web-preview-title')).toBeNull();
	});
});
