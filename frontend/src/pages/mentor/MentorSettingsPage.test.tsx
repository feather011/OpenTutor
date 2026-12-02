// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MentorProviderSchema } from '@/domain/learning';
import { MentorSettingsPage } from '@/pages/mentor/MentorSettingsPage';

const mocks = vi.hoisted(() => ({
	credentials: {
		data: { items: [] as unknown[], activeId: undefined as string | undefined },
		isLoading: false,
		isError: false,
		error: null as unknown,
		refetch: vi.fn(),
	},
	providers: {
		data: [
			{
				type: 'fake_credential',
				title: 'Fake Provider',
				fields: [
					{
						name: 'api_key',
						title: 'Api Key',
						type: 'string',
						required: true,
						secret: true,
					},
				],
			},
		] as unknown[],
		isLoading: false,
		isError: false,
		error: null as unknown,
		refetch: vi.fn(),
	},
	models: { data: [] as unknown[], isError: false },
	create: { mutateAsync: vi.fn(), isPending: false },
	update: { mutateAsync: vi.fn(), isPending: false },
	activate: { mutateAsync: vi.fn(), isPending: false },
	remove: { mutateAsync: vi.fn(), isPending: false },
	test: { mutateAsync: vi.fn(), isPending: false },
}));

vi.mock('@/hooks/use-learning-data', () => ({
	useMentorCredentials: () => mocks.credentials,
	useMentorProviders: () => mocks.providers,
	useMentorModels: () => mocks.models,
	useCreateMentorCredential: () => mocks.create,
	useUpdateMentorCredential: () => mocks.update,
	useActivateMentorCredential: () => mocks.activate,
	useTestMentorCredential: () => mocks.test,
	useDeleteMentorCredential: () => mocks.remove,
}));

function defaultProviders(): MentorProviderSchema[] {
	return [
		{
			type: 'fake_credential',
			title: 'Fake Provider',
			fields: [
				{
					name: 'api_key',
					title: 'Api Key',
					type: 'string',
					required: true,
					secret: true,
				},
			],
		},
	];
}

beforeEach(() => {
	for (const mutation of [mocks.create, mocks.update, mocks.activate, mocks.remove, mocks.test]) {
		mutation.mutateAsync.mockReset();
	}
	mocks.credentials = {
		...mocks.credentials,
		data: { items: [], activeId: undefined },
		isLoading: false,
		isError: false,
		error: null,
	};
	mocks.models = { data: [], isError: false };
	mocks.providers = { ...mocks.providers, data: defaultProviders(), isError: false, error: null };
});

afterEach(cleanup);

function renderPage() {
	return render(
		<MemoryRouter>
			<MentorSettingsPage />
		</MemoryRouter>,
	);
}

describe('导师模型设置', () => {
	it('添加凭据时提交 credential 对象与模型，不显示 secret', async () => {
		mocks.create.mutateAsync.mockResolvedValue({ id: 'c-1' });
		renderPage();

		fireEvent.change(screen.getByLabelText('模型名称'), { target: { value: 'fake-model' } });
		fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'super-secret' } });
		fireEvent.click(screen.getByRole('button', { name: '添加凭据' }));

		await waitFor(() =>
			expect(mocks.create.mutateAsync).toHaveBeenCalledWith(
				expect.objectContaining({
					model: 'fake-model',
					credential: expect.objectContaining({
						type: 'fake_credential',
						api_key: 'super-secret',
					}),
				}),
			),
		);
		expect(screen.queryByText('super-secret')).toBeNull();
	});

	it('列出多个凭据：标记当前使用中，可切换、编辑与删除', async () => {
		mocks.credentials = {
			...mocks.credentials,
			data: {
				items: [
					{
						id: 'c-1',
						name: '主凭据',
						provider: 'fake_credential',
						model: 'fake-model',
						parameters: {},
						isActive: true,
						formatVersion: 1,
						keyVersion: 1,
						updatedAt: '2026-11-24T00:00:00.000Z',
					},
					{
						id: 'c-2',
						name: '备用',
						provider: 'fake_credential',
						model: 'fake-model-2',
						parameters: {},
						isActive: false,
						formatVersion: 1,
						keyVersion: 1,
						updatedAt: '2026-11-24T00:00:00.000Z',
					},
				],
				activeId: 'c-1',
			},
		};
		renderPage();

		expect(screen.getAllByText('当前使用中')).toHaveLength(1);
		fireEvent.click(screen.getByRole('button', { name: '使用' }));
		expect(mocks.activate.mutateAsync).toHaveBeenCalledWith('c-2');

		fireEvent.click(screen.getAllByRole('button', { name: '编辑' })[1]);
		expect((screen.getByLabelText('模型名称') as HTMLInputElement).value).toBe('fake-model-2');
		expect(screen.getByRole('button', { name: '保存修改' })).toBeTruthy();

		fireEvent.click(screen.getAllByRole('button', { name: '删除' })[0]);
		expect(mocks.remove.mutateAsync).toHaveBeenCalledWith('c-1');
	});

	it('编辑时提交 PATCH 并复用原凭据 id', async () => {
		mocks.credentials = {
			...mocks.credentials,
			data: {
				items: [
					{
						id: 'c-9',
						name: '旧凭据',
						provider: 'fake_credential',
						model: 'fake-model',
						parameters: {},
						isActive: true,
						formatVersion: 1,
						keyVersion: 1,
						updatedAt: '2026-11-24T00:00:00.000Z',
					},
				],
				activeId: 'c-9',
			},
		};
		mocks.update.mutateAsync.mockResolvedValue({ id: 'c-9' });
		renderPage();

		fireEvent.click(screen.getByRole('button', { name: '编辑' }));
		fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'rotated' } });
		fireEvent.click(screen.getByRole('button', { name: '保存修改' }));

		await waitFor(() =>
			expect(mocks.update.mutateAsync).toHaveBeenCalledWith(
				expect.objectContaining({
					credentialId: 'c-9',
					credential: expect.objectContaining({ api_key: 'rotated' }),
				}),
			),
		);
	});

	it('没有凭据时显示空态', () => {
		renderPage();
		expect(screen.getByText('还没有保存凭据')).toBeTruthy();
	});

	it('模型目录自动选中 active 模型，并支持自定义模型名', async () => {
		mocks.models = {
			data: [
				{
					name: 'active-model',
					label: 'Active Model',
					status: 'active',
					contextSize: 1000000,
					outputSize: 32000,
					inputTypes: ['text/plain'],
					outputTypes: ['text/plain'],
				},
				{
					name: 'old-model',
					label: 'Old Model',
					status: 'sunset',
					contextSize: 4096,
					outputSize: 1024,
					inputTypes: ['text/plain'],
					outputTypes: ['text/plain'],
				},
			],
			isError: false,
		};
		mocks.create.mutateAsync.mockResolvedValue({ id: 'c-1' });
		renderPage();

		const select = screen.getByLabelText('模型名称') as HTMLSelectElement;
		await waitFor(() => expect(select.value).toBe('active-model'));
		expect(screen.getByText(/上下文 1\.0M/)).toBeTruthy();

		fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'sk-x' } });
		fireEvent.change(select, { target: { value: '__custom__' } });
		fireEvent.change(screen.getByLabelText('模型名称'), { target: { value: 'my-model' } });
		fireEvent.click(screen.getByRole('button', { name: '添加凭据' }));

		await waitFor(() =>
			expect(mocks.create.mutateAsync).toHaveBeenCalledWith(
				expect.objectContaining({ model: 'my-model' }),
			),
		);
	});

	it('切换 Provider 时自动填入官方 Base URL 默认值', () => {
		mocks.providers = {
			...mocks.providers,
			data: [
				...defaultProviders(),
				{
					type: 'deepseek_credential',
					title: 'DeepSeek API',
					fields: [
						{
							name: 'api_key',
							title: 'Api Key',
							type: 'string',
							required: true,
							secret: true,
						},
						{
							name: 'base_url',
							title: 'Base Url',
							type: 'string',
							required: false,
							secret: false,
							default: 'https://api.deepseek.com',
							description: 'The base URL for the DeepSeek API.',
						},
					],
				},
			] as unknown[],
		};
		renderPage();

		fireEvent.change(screen.getByLabelText('Provider'), {
			target: { value: 'deepseek_credential' },
		});
		const baseUrl = screen.getByLabelText('Base URL（可选）') as HTMLInputElement;
		expect(baseUrl.value).toBe('https://api.deepseek.com');
		expect(screen.getByText('The base URL for the DeepSeek API.')).toBeTruthy();
	});

	it('测试连接成功时显示模型与耗时，且不保存凭据', async () => {
		mocks.test.mutateAsync.mockResolvedValue({ ok: true, latencyMs: 42 });
		renderPage();

		fireEvent.change(screen.getByLabelText('模型名称'), { target: { value: 'fake-model' } });
		fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'sk-test' } });
		fireEvent.click(screen.getByRole('button', { name: '测试连接' }));

		await waitFor(() =>
			expect(screen.getByRole('status').textContent).toContain('42 ms'),
		);
		expect(mocks.create.mutateAsync).not.toHaveBeenCalled();
		expect(screen.queryByText('sk-test')).toBeNull();
	});

	it('测试连接失败时显示具体原因与错误码', async () => {
		mocks.test.mutateAsync.mockRejectedValue(
			new Error('Provider 拒绝了该 API Key（认证失败）。'),
		);
		renderPage();

		fireEvent.change(screen.getByLabelText('模型名称'), { target: { value: 'fake-model' } });
		fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'sk-bad' } });
		fireEvent.click(screen.getByRole('button', { name: '测试连接' }));

		await waitFor(() => expect(screen.getByRole('status').textContent).toContain('认证失败'));
	});
});
