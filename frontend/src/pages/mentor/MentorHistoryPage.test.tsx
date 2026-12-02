// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MentorHistoryPage } from '@/pages/mentor/MentorHistoryPage';

const mocks = vi.hoisted(() => ({
	projects: { data: [] as unknown[], isLoading: false, isError: false, error: null as unknown, refetch: vi.fn() },
	sessions: { data: [] as unknown[], isLoading: false, isError: false, error: null as unknown, refetch: vi.fn() },
	availability: 'api',
	archive: vi.fn(),
	remove: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock('@/hooks/use-learning-data', () => ({
	useLearningProjects: () => mocks.projects,
	useMentorSessions: () => mocks.sessions,
	useDeleteMentorSession: () => ({ mutateAsync: mocks.remove, isPending: false }),
	useArchiveMentorSession: () => ({ mutateAsync: mocks.archive, isPending: false }),
	useDomainAvailability: () => mocks.availability,
}));

const SESSION = {
	id: 's-1',
	projectId: 'p-1',
	projectName: '线性代数',
	title: '特征值',
	projectAvailable: true,
	createdAt: '2026-11-20T00:00:00.000Z',
	updatedAt: '2026-11-20T00:00:00.000Z',
};

afterEach(cleanup);

beforeEach(() => {
	mocks.projects = { ...mocks.projects, data: [{ id: 'p-1', name: '线性代数' }] };
	mocks.sessions = { ...mocks.sessions, data: [SESSION] };
	mocks.archive.mockReset().mockResolvedValue({});
	mocks.remove.mockReset().mockResolvedValue(undefined);
});

describe('历史会话', () => {
	it('列出真实会话与项目，并链接回工作区', () => {
		render(
			<MemoryRouter initialEntries={['/mentor/history']}>
				<MentorHistoryPage />
			</MemoryRouter>,
		);

		expect(screen.getByText('特征值')).toBeTruthy();
		expect(screen.getAllByText('线性代数').length).toBeGreaterThan(0);
		const link = screen.getByRole('link', { name: /特征值/ });
		expect(link.getAttribute('href')).toBe('/mentor?session=s-1');
	});

	it('空列表显示空态', () => {
		mocks.sessions = { ...mocks.sessions, data: [] };
		render(
			<MemoryRouter>
				<MentorHistoryPage />
			</MemoryRouter>,
		);
		expect(screen.getByTestId('mentor-history-empty')).toBeTruthy();
	});

	it('归档会调用归档接口', async () => {
		render(
			<MemoryRouter>
				<MentorHistoryPage />
			</MemoryRouter>,
		);
		fireEvent.click(screen.getByRole('button', { name: '归档会话 特征值' }));
		await waitFor(() => expect(mocks.archive).toHaveBeenCalledWith('s-1'));
	});

	it('永久删除需要确认，取消不调用删除', async () => {
		render(
			<MemoryRouter>
				<MentorHistoryPage />
			</MemoryRouter>,
		);
		fireEvent.click(screen.getByRole('button', { name: '永久删除会话 特征值' }));
		expect(screen.getByText(/永久删除，无法恢复/)).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: '取消' }));
		expect(mocks.remove).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole('button', { name: '永久删除会话 特征值' }));
		fireEvent.click(screen.getByRole('button', { name: '永久删除' }));
		await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith('s-1'));
	});

	it('项目已删除的会话仍可见并标注', () => {
		mocks.sessions = {
			...mocks.sessions,
			data: [{ ...SESSION, projectAvailable: false }],
		};
		render(
			<MemoryRouter>
				<MentorHistoryPage />
			</MemoryRouter>,
		);
		expect(screen.getByText('项目已删除')).toBeTruthy();
	});
});
