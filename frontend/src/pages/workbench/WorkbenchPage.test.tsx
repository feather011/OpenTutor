// @vitest-environment jsdom
/** 今天页：继续阅读、今天复习、空态与失败态。 */

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { QuestionBankItem, Resource } from '@/domain/learning';
import { localDateKey, todayKey } from '@/lib/calendar-date';
import { writeRecentReading } from '@/lib/reading-recent';
import { WorkbenchPage } from '@/pages/workbench/WorkbenchPage';

type QueryState = {
	data: unknown;
	isLoading: boolean;
	isError: boolean;
	error: unknown;
	refetch: ReturnType<typeof vi.fn>;
};

function query(overrides: Partial<QueryState> = {}): QueryState {
	return {
		data: undefined,
		isLoading: false,
		isError: false,
		error: null,
		refetch: vi.fn(),
		...overrides,
	};
}

const mocks = vi.hoisted(() => ({
	projects: query(),
	resources: query(),
	items: query(),
	resource: query(),
}));

vi.mock('@/auth/session', () => ({ useSession: () => 'alice' }));
vi.mock('@/components/common/SourceNotice', () => ({ SourceNotice: () => null }));
vi.mock('@/components/resource/ResourceImportButton', () => ({
	ResourceImportButton: () => <button type="button">导入资料</button>,
}));
vi.mock('@/components/resource/WebResourceImportButton', () => ({
	WebResourceImportButton: () => <button type="button">添加网页</button>,
}));
vi.mock('@/hooks/use-learning-data', () => ({
	useLearningProjects: () => mocks.projects,
	useLearningResources: () => mocks.resources,
	useQuestionBankItems: () => mocks.items,
	useLearningResource: () => mocks.resource,
}));

const PROJECT = { id: 'p-1', name: '线性代数' };
const RESOURCE: Resource = {
	id: 'r-1',
	title: '特征值笔记',
	type: 'note',
	category: '笔记',
	sourceName: '课堂',
	updatedAt: '2026-12-01T00:00:00.000Z',
	projectIds: ['p-1'],
	modelSummary: '',
	summaryBasis: 'none',
	keywords: [],
};

function reviewItem(
	id: string,
	plannedDate: string,
	attempts: QuestionBankItem['attempts'] = [],
): QuestionBankItem {
	return {
		id,
		projectId: 'p-1',
		prompt: `题目 ${id}`,
		options: ['甲', '乙'],
		kind: 'single-choice',
		origin: 'import',
		knowledgeNodeIds: [],
		revealed: false,
		attempts,
		review: {
			id: `rv-${id}`,
			bankItemId: id,
			projectId: 'p-1',
			title: id,
			plannedDate,
			attemptCount: attempts.length,
		},
		createdAt: '2026-12-01T00:00:00.000Z',
		updatedAt: '2026-12-01T00:00:00.000Z',
	};
}

function renderPage() {
	return render(
		<MemoryRouter>
			<WorkbenchPage />
		</MemoryRouter>,
	);
}

beforeEach(() => {
	window.localStorage.clear();
	mocks.projects = query({ data: [PROJECT] });
	mocks.resources = query({ data: [RESOURCE] });
	mocks.items = query({ data: [] });
	mocks.resource = query({ data: RESOURCE });
});

afterEach(() => {
	cleanup();
	window.localStorage.clear();
});

describe('今天页', () => {
	it('没有资料时主操作是导入资料', () => {
		mocks.resources = query({ data: [] });
		renderPage();
		expect(screen.getByRole('button', { name: '导入资料' })).toBeTruthy();
	});

	it('有资料但没有阅读记录时打开资料库', () => {
		renderPage();
		expect(screen.getByRole('link', { name: /打开资料库/ })).toBeTruthy();
	});

	it('最近阅读显示资料、项目与继续入口', () => {
		writeRecentReading('alice', {
			resourceId: 'r-1',
			projectId: 'p-1',
			paragraphId: 'p12',
			scrollTop: 100,
			updatedAt: '2026-12-01T00:00:00.000Z',
		});
		renderPage();

		expect(screen.getByText('特征值笔记')).toBeTruthy();
		expect(screen.getByText(/线性代数/)).toBeTruthy();
		const link = screen.getByRole('link', { name: /继续阅读/ });
		expect(link.getAttribute('href')).toBe('/read/r-1?projectId=p-1');
	});

	it('只列出今天到期的复习，完成与未来不出现', () => {
		const tomorrow = new Date();
		tomorrow.setDate(tomorrow.getDate() + 1);
		mocks.items = query({
			data: [
				reviewItem('due', todayKey()),
				reviewItem('later', localDateKey(tomorrow)),
				reviewItem('done', todayKey(), [
					{
						id: 'a-1',
						selectedIndex: 0,
						isCorrect: true,
						answeredAt: new Date().toISOString(),
					},
				]),
			],
		});
		renderPage();

		const due = screen.getAllByTestId('home-review-item');
		expect(due).toHaveLength(1);
		expect(due[0]?.textContent).toContain('题目 due');
		expect(screen.queryByText('题目 later')).toBeNull();
		expect(screen.queryByText('题目 done')).toBeNull();
	});

	it('复习加载失败时给出错误态，不谎报为 0', () => {
		mocks.items = query({ isError: true, error: new Error('boom') });
		renderPage();
		expect(screen.getAllByTestId('query-error-state').length).toBeGreaterThan(0);
		expect(screen.queryByText('今天没有到期的复习。')).toBeNull();
	});

	it('失效的最近阅读会被清除并回退到资料库', async () => {
		writeRecentReading('alice', {
			resourceId: 'r-gone',
			projectId: 'p-1',
			paragraphId: 'p0',
			scrollTop: 0,
			updatedAt: '2026-12-01T00:00:00.000Z',
		});
		mocks.resource = query({ data: null });
		renderPage();

		await waitFor(() => expect(screen.getByRole('link', { name: /打开资料库/ })).toBeTruthy());
		expect(window.localStorage.getItem('opentutor.reading-recent.v1.alice')).toBeNull();
	});

	it('资料已移出记录中的项目时清除指针', async () => {
		writeRecentReading('alice', {
			resourceId: 'r-1',
			projectId: 'p-1',
			paragraphId: 'p0',
			scrollTop: 0,
			updatedAt: '2026-12-01T00:00:00.000Z',
		});
		mocks.resource = query({ data: { ...RESOURCE, projectIds: ['p-2'] } });
		renderPage();

		await waitFor(() => expect(screen.getByRole('link', { name: /打开资料库/ })).toBeTruthy());
		expect(window.localStorage.getItem('opentutor.reading-recent.v1.alice')).toBeNull();
	});

	it('回到页面时重新读取最近阅读指针', async () => {
		renderPage();
		expect(screen.getByRole('link', { name: /打开资料库/ })).toBeTruthy();

		writeRecentReading('alice', {
			resourceId: 'r-1',
			projectId: 'p-1',
			paragraphId: 'p3',
			scrollTop: 10,
			updatedAt: '2026-12-01T00:00:00.000Z',
		});
		document.dispatchEvent(new Event('visibilitychange'));

		await waitFor(() => expect(screen.getByText('特征值笔记')).toBeTruthy());
	});
});
