// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MentorArchivedPage } from '@/pages/mentor/MentorArchivedPage';

const mocks = vi.hoisted(() => ({
	projects: { data: [{ id: 'p-1', name: '线性代数' }], isLoading: false, isError: false, error: null },
	sessions: {
		data: [
			{
				id: 's-1',
				projectId: 'p-1',
				projectName: '线性代数',
				title: '归档会话',
				projectAvailable: true,
				archivedAt: '2026-12-01T00:00:00.000Z',
				selectedResourceIds: [],
				createdAt: '2026-11-20T00:00:00.000Z',
				updatedAt: '2026-11-20T00:00:00.000Z',
			},
		],
		isLoading: false,
		isError: false,
		error: null,
		refetch: vi.fn(),
	},
	restore: vi.fn(),
	remove: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/hooks/use-learning-data', () => ({
	useLearningProjects: () => mocks.projects,
	useMentorSessions: () => mocks.sessions,
	useRestoreMentorSession: () => ({ mutateAsync: mocks.restore, isPending: false }),
	useDeleteMentorSession: () => ({ mutateAsync: mocks.remove, isPending: false }),
	useDomainAvailability: () => 'api',
}));

afterEach(cleanup);

beforeEach(() => {
	mocks.restore.mockReset().mockResolvedValue({});
	mocks.remove.mockReset().mockResolvedValue(undefined);
});

function renderPage() {
	return render(
		<MemoryRouter initialEntries={['/mentor/archived']}>
			<MentorArchivedPage />
		</MemoryRouter>,
	);
}

describe('已归档会话', () => {
	it('列出归档会话并可打开只读对话', () => {
		renderPage();
		const link = screen.getByRole('link', { name: /归档会话/ });
		expect(link.getAttribute('href')).toBe('/mentor?session=s-1');
		expect(screen.getByText('已归档')).toBeTruthy();
	});

	it('恢复调用恢复接口', async () => {
		renderPage();
		fireEvent.click(screen.getByTestId('restore-session-s-1'));
		await waitFor(() => expect(mocks.restore).toHaveBeenCalledWith('s-1'));
	});

	it('永久删除需要确认，取消不删除', async () => {
		renderPage();
		fireEvent.click(screen.getByRole('button', { name: '永久删除会话 归档会话' }));
		expect(screen.getByText(/独立评估、作答与学习证据会保留/)).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: '取消' }));
		expect(mocks.remove).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole('button', { name: '永久删除会话 归档会话' }));
		fireEvent.click(screen.getByRole('button', { name: '永久删除' }));
		await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith('s-1'));
	});
});
