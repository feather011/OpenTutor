// @vitest-environment jsdom
/** 资料导入：项目内自动关联；全局导入可一次选择项目或仅存资料库。 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ResourceImportButton } from '@/components/resource/ResourceImportButton';

const mocks = vi.hoisted(() => ({
	upload: vi.fn(),
	update: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/hooks/use-learning-data', () => ({
	useDomainAvailability: () => 'api',
	useImportResource: () => ({ mutateAsync: mocks.upload, isPending: false }),
	useUpdateResource: () => ({ mutateAsync: mocks.update, isPending: false }),
	useLearningProjects: () => ({
		data: [
			{ id: 'p-1', name: '线性代数' },
			{ id: 'p-2', name: '概率论' },
		],
	}),
}));

const RESOURCE = { id: 'r-1', title: '笔记' };

function file(): File {
	return new File(['# 笔记'], 'note.md', { type: 'text/markdown' });
}

function renderButton(projectId?: string) {
	return render(
		<MemoryRouter>
			<ResourceImportButton projectId={projectId} />
		</MemoryRouter>,
	);
}

async function chooseFile() {
	fireEvent.change(screen.getByLabelText('选择文件'), { target: { files: [file()] } });
}

beforeEach(() => {
	mocks.upload.mockReset().mockResolvedValue(RESOURCE);
	mocks.update.mockReset().mockResolvedValue(RESOURCE);
});

afterEach(cleanup);

describe('ResourceImportButton', () => {
	it('项目内导入直接带上当前项目，不再询问项目', async () => {
		renderButton('p-1');
		fireEvent.click(screen.getByRole('button', { name: /导入资料/ }));
		expect(screen.queryByText('关联项目')).toBeNull();
		await chooseFile();
		fireEvent.click(screen.getByRole('button', { name: '导入' }));

		await waitFor(() =>
			expect(mocks.upload).toHaveBeenCalledWith({ file: expect.any(File), projectId: 'p-1' }),
		);
		expect(mocks.update).not.toHaveBeenCalled();
	});

	it('全局导入可选择多个项目，一次提交完成关联', async () => {
		renderButton();
		fireEvent.click(screen.getByRole('button', { name: /导入资料/ }));
		await chooseFile();
		fireEvent.click(screen.getByLabelText('关联项目 线性代数'));
		fireEvent.click(screen.getByLabelText('关联项目 概率论'));
		fireEvent.click(screen.getByRole('button', { name: '导入' }));

		await waitFor(() =>
			expect(mocks.upload).toHaveBeenCalledWith({ file: expect.any(File), projectId: 'p-1' }),
		);
		await waitFor(() =>
			expect(mocks.update).toHaveBeenCalledWith({
				resourceId: 'r-1',
				patch: { projectIds: ['p-1', 'p-2'] },
			}),
		);
	});

	it('不选项目时只保存到资料库', async () => {
		renderButton();
		fireEvent.click(screen.getByRole('button', { name: /导入资料/ }));
		await chooseFile();
		fireEvent.click(screen.getByRole('button', { name: '导入' }));

		await waitFor(() =>
			expect(mocks.upload).toHaveBeenCalledWith({ file: expect.any(File), projectId: undefined }),
		);
		expect(mocks.update).not.toHaveBeenCalled();
	});
});
