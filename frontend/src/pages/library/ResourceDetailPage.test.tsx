// @vitest-environment jsdom
/**
 * 资源详情的「问导师」入口。
 *
 * 三条产品规则：没有关联项目时不可用；只有一个项目时直接进入；多个项目时先选项目。
 * 进入后必须带着这份资料，并且导航到对应项目的会话。
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ResourceDetailPage } from '@/pages/library/ResourceDetailPage';

const mocks = vi.hoisted(() => ({
	resource: { data: undefined as unknown, isLoading: false, isError: false, error: null as unknown, refetch: vi.fn() },
	projects: { data: [] as unknown[], isLoading: false, isError: false, error: null as unknown, refetch: vi.fn() },
	nodes: { data: [] as unknown[], isError: false, error: null as unknown, refetch: vi.fn() },
	askMentor: { mutateAsync: vi.fn(), isPending: false },
}));

vi.mock('@/hooks/use-learning-data', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@/hooks/use-learning-data')>();
	return {
		...actual,
		useLearningResource: () => mocks.resource,
		useLearningProjects: () => mocks.projects,
		useLearningKnowledgeNodesByResource: () => mocks.nodes,
		useLearningChapters: () => ({ data: [], error: null }),
		useLearningKnowledgeNodes: () => ({ data: [] }),
		useDeleteResource: () => ({ mutateAsync: vi.fn(), isPending: false }),
		useAskMentorAboutResource: () => mocks.askMentor,
	};
});

const BASE_RESOURCE = {
	id: 'r-1',
	title: '精读笔记',
	type: 'note',
	category: '笔记',
	sourceName: '笔记.md',
	updatedAt: '2026-11-20T00:00:00.000Z',
	projectIds: [] as string[],
	summaryBasis: 'none',
	keywords: [],
	file: { name: '笔记.md', sizeBytes: 12 },
};

const PROJECTS = [
	{ id: 'p-1', name: '线性代数' },
	{ id: 'p-2', name: '机器学习' },
];

function MentorStub() {
	const location = useLocation();
	return <p>导师工作区 {location.search}</p>;
}

function ReadingStub() {
	const location = useLocation();
	return (
		<p>
			阅读页 {location.pathname} {location.search}
		</p>
	);
}

function renderPage() {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	return render(
		<QueryClientProvider client={queryClient}>
			<MemoryRouter initialEntries={['/library/r-1']}>
				<Routes>
					<Route path="/library/:resourceId" element={<ResourceDetailPage />} />
					<Route path="/mentor" element={<MentorStub />} />
					<Route path="/read/:resourceId" element={<ReadingStub />} />
				</Routes>
			</MemoryRouter>
		</QueryClientProvider>,
	);
}

afterEach(cleanup);

beforeEach(() => {
	mocks.askMentor = {
		mutateAsync: vi.fn().mockResolvedValue({ id: 's-1' }),
		isPending: false,
	};
	mocks.projects = { ...mocks.projects, data: PROJECTS };
	mocks.resource = {
		...mocks.resource,
		data: { ...BASE_RESOURCE, projectIds: ['p-1'] },
	};
});

describe('资源详情的问导师入口', () => {
	it('没有关联项目时入口不可用，并说明原因', () => {
		mocks.resource = { ...mocks.resource, data: { ...BASE_RESOURCE, projectIds: [] } };
		renderPage();
		expect(screen.getByTestId('ask-mentor').hasAttribute('disabled')).toBe(true);
		expect(screen.getByText(/还没有关联学习项目/)).toBeTruthy();
	});

	it('只有一个项目时直接进入该项目的会话并带上这份资料', async () => {
		renderPage();
		fireEvent.click(screen.getByTestId('ask-mentor'));
		await waitFor(() =>
			expect(mocks.askMentor.mutateAsync).toHaveBeenCalledWith({
				projectId: 'p-1',
				resourceId: 'r-1',
			}),
		);
		expect(await screen.findByText(/导师工作区/)).toBeTruthy();
		expect(screen.getByText(/scope=selected/)).toBeTruthy();
	});

	it('关联多个项目时先让用户选择', async () => {
		mocks.resource = {
			...mocks.resource,
			data: { ...BASE_RESOURCE, projectIds: ['p-1', 'p-2'] },
		};
		renderPage();
		fireEvent.click(screen.getByTestId('ask-mentor'));
		expect(await screen.findByText('在哪个项目里问导师？')).toBeTruthy();
		expect(mocks.askMentor.mutateAsync).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole('button', { name: '机器学习' }));
		await waitFor(() =>
			expect(mocks.askMentor.mutateAsync).toHaveBeenCalledWith({
				projectId: 'p-2',
				resourceId: 'r-1',
			}),
		);
	});
});

describe('资源详情的读原文入口', () => {
	it('没有关联项目时不可用', () => {
		mocks.resource = { ...mocks.resource, data: { ...BASE_RESOURCE, projectIds: [] } };
		renderPage();
		expect(screen.getByTestId('reading-open').hasAttribute('disabled')).toBe(true);
	});

	it('只有一个项目时直接进入该项目的阅读页', async () => {
		renderPage();
		fireEvent.click(screen.getByTestId('reading-open'));
		expect(await screen.findByText(/阅读页 \/read\/r-1/)).toBeTruthy();
		expect(screen.getByText(/projectId=p-1/)).toBeTruthy();
	});

	it('多个项目时先选择再进入', async () => {
		mocks.resource = {
			...mocks.resource,
			data: { ...BASE_RESOURCE, projectIds: ['p-1', 'p-2'] },
		};
		renderPage();
		fireEvent.click(screen.getByTestId('reading-open'));
		expect(await screen.findByText('在哪个项目里阅读？')).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: '机器学习' }));
		expect(await screen.findByText(/projectId=p-2/)).toBeTruthy();
	});
});


describe('资源详情的网页快照', () => {
	it('旧数据中的无协议外链不会变成项目内相对路径', () => {
		mocks.resource = { ...mocks.resource, data: { ...BASE_RESOURCE, sourceUrl: 'example.org/article' } };
		renderPage();
		expect(screen.getByTestId('resource-source-url').getAttribute('href')).toBe('https://example.org/article');
	});
	it('显示快照身份、获取时间与安全外链，并可进入阅读', () => {
		mocks.resource = {
			...mocks.resource,
			data: {
				...BASE_RESOURCE,
				type: 'web',
				file: undefined,
				sourceUrl: 'https://example.org/article',
				webSnapshot: {
					requestedUrl: 'https://example.org/article',
					resolvedUrl: 'https://example.org/article',
					fetchedAt: '2026-12-07T00:00:00Z',
					contentType: 'text/html',
					charset: 'utf-8',
					extractorVersion: 'trafilatura-2.4.0',
					textChars: 20,
					textBytes: 40,
					truncated: false,
				},
				projectIds: ['p-1'],
			},
		};
		renderPage();
		expect(screen.getByText('网页快照')).toBeTruthy();
		expect(screen.getByText(/获取于/)).toBeTruthy();
		const link = screen.getByTestId('resource-source-url');
		expect(link.getAttribute('rel')).toBe('noopener noreferrer');
		expect(screen.getByTestId('reading-open').hasAttribute('disabled')).toBe(false);
	});
});
