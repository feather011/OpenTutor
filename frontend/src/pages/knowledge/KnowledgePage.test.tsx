// @vitest-environment jsdom
/**
 * 知识结构页（`/knowledge`）的行为回归。
 *
 * 覆盖三件事：
 *
 * 1. **三态**：加载中不闪现空状态、失败走错误态、真空状态才显示空文案；
 * 2. **管理操作**：新建知识点、删除章节/节点先确认（并说明连带影响）；
 * 3. **掌握度缺省**：后端不返回掌握度时显示「未评估」，不伪造等级。
 *
 * 用例不碰真实后端：hooks 的替身接管全部取数。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiRequestError } from '@/api/domain/learning';
import type { DomainAvailability } from '@/api/domain/learning';
import type {
	KnowledgeChapter,
	KnowledgeNode,
	LearningProject,
	Resource,
} from '@/domain/learning';
import { KnowledgePage } from '@/pages/knowledge/KnowledgePage';

type QueryState = {
	data: unknown[] | undefined;
	isLoading: boolean;
	isError: boolean;
	error: unknown;
	refetch: ReturnType<typeof vi.fn>;
};

function makeQuery(overrides: Partial<QueryState> = {}): QueryState {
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
	projects: makeQuery(),
	chapters: makeQuery(),
	nodes: makeQuery(),
	resources: makeQuery(),
	availability: 'mock' as DomainAvailability,
	createChapter: vi.fn(),
	updateChapter: vi.fn(),
	deleteChapter: vi.fn(),
	createNode: vi.fn(),
	updateNode: vi.fn(),
	deleteNode: vi.fn(),
}));

vi.mock('sonner', () => ({
	toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/auth/session', async (importOriginal) => {
	const actual = await importOriginal<typeof import('@/auth/session')>();
	return { ...actual, useSession: () => 'test-user' };
});

vi.mock('@/hooks/use-learning-data', () => ({
	useLearningProjects: () => mocks.projects,
	useLearningChapters: () => mocks.chapters,
	useLearningKnowledgeNodes: () => mocks.nodes,
	useLearningResources: () => mocks.resources,
	useDomainAvailability: () => mocks.availability,
	useCreateChapter: () => ({ mutateAsync: mocks.createChapter, isPending: false }),
	useUpdateChapter: () => ({ mutateAsync: mocks.updateChapter, isPending: false }),
	useDeleteChapter: () => ({ mutateAsync: mocks.deleteChapter, isPending: false }),
	useCreateKnowledgeNode: () => ({ mutateAsync: mocks.createNode, isPending: false }),
	useUpdateKnowledgeNode: () => ({ mutateAsync: mocks.updateNode, isPending: false }),
	useDeleteKnowledgeNode: () => ({ mutateAsync: mocks.deleteNode, isPending: false }),
}));

const PROJECT: LearningProject = {
	id: 'p-1',
	name: '线性代数',
	goal: '掌握特征值',
	description: '',
	subject: '数学',
	status: 'active',
	createdAt: '2026-10-20T00:00:00.000Z',
	updatedAt: '2026-10-20T00:00:00.000Z',
	progress: {
		percent: 0,
		basis: 'mock',
		updatedAt: '2026-10-20T00:00:00.000Z',
		evidenceCount: 0,
		summary: '暂无学习证据。',
	},
	resourceIds: [],
	knowledgeNodeIds: ['n-1'],
	taskIds: [],
	assessmentIds: [],
	mentorSessionIds: [],
	relationsAvailability: {
		resourceIds: 'available',
		knowledgeNodeIds: 'available',
		taskIds: 'unavailable',
		assessmentIds: 'unavailable',
		mentorSessionIds: 'unavailable',
	},
};

const CHAPTER: KnowledgeChapter = {
	id: 'ch-1',
	projectId: 'p-1',
	title: '第一章 向量',
	description: '向量与线性组合',
	position: 0,
	nodeIds: ['n-1'],
};

const NODE: KnowledgeNode = {
	id: 'n-1',
	chapterId: 'ch-1',
	projectId: 'p-1',
	title: '向量与线性组合',
	objective: '能用向量描述量',
	position: 0,
	prerequisiteIds: [],
	resourceIds: [],
};

const RESOURCE: Resource = {
	id: 'r-1',
	title: '线性代数教材',
	type: 'document',
	category: '教材',
	sourceName: 'MIT OCW',
	updatedAt: '2026-10-20T00:00:00.000Z',
	projectIds: ['p-1'],
	modelSummary: '',
	summaryBasis: 'none',
	keywords: [],
};

function renderPage(initialPath = '/knowledge') {
	return render(
		<MemoryRouter initialEntries={[initialPath]}>
			<KnowledgePage />
		</MemoryRouter>,
	);
}

/**
 * Radix 的尺寸观察依赖 `ResizeObserver`，jsdom 没有实现。
 * 只在这个文件里补一个空实现——组件不依赖它测量出真实尺寸。
 */
class ResizeObserverStub {
	observe(): void {}
	unobserve(): void {}
	disconnect(): void {}
}

beforeEach(() => {
	vi.stubGlobal('ResizeObserver', ResizeObserverStub);
	mocks.projects = makeQuery({ data: [PROJECT] });
	mocks.chapters = makeQuery({ data: [CHAPTER] });
	mocks.nodes = makeQuery({ data: [NODE] });
	mocks.resources = makeQuery({ data: [RESOURCE] });
	mocks.availability = 'mock';
	for (const mutation of [
		mocks.createChapter,
		mocks.updateChapter,
		mocks.deleteChapter,
		mocks.createNode,
		mocks.updateNode,
		mocks.deleteNode,
	]) {
		mutation.mockReset();
	}
});

afterEach(() => {
	cleanup();
});

/* ------------------------------ 三态 ------------------------------ */

describe('三态', () => {
	it('加载中显示加载文案，不闪现空状态', () => {
		mocks.chapters = makeQuery({ isLoading: true });
		mocks.nodes = makeQuery({ isLoading: true });
		mocks.resources = makeQuery({ isLoading: true });
		renderPage();

		expect(screen.getByText('正在加载知识结构…')).toBeTruthy();
		expect(screen.queryByText('还没有知识结构')).toBeNull();
		expect(screen.queryByTestId('query-error-state')).toBeNull();
	});

	it('取数失败时走错误态，而不是说「还没有知识结构」', () => {
		mocks.chapters = makeQuery({
			isError: true,
			error: new ApiRequestError('知识结构读取失败', {
				status: 500,
				code: 'internal_error',
			}),
		});
		renderPage();

		expect(screen.getByTestId('query-error-state')).toBeTruthy();
		expect(screen.getByText('知识结构读取失败')).toBeTruthy();
		expect(screen.queryByText('还没有知识结构')).toBeNull();
	});

	it('确实没有章节与节点时才显示空状态', () => {
		mocks.chapters = makeQuery({ data: [] });
		mocks.nodes = makeQuery({ data: [] });
		renderPage();

		expect(screen.getByTestId('knowledge-empty')).toBeTruthy();
		expect(screen.getByText('还没有知识结构')).toBeTruthy();
	});
});

/* ------------------------------ 展示 ------------------------------ */

describe('展示', () => {
	it('渲染章节与知识点，缺掌握度时显示「未评估」而不是编一个等级', () => {
		renderPage();

		expect(screen.getByText('第一章 向量')).toBeTruthy();
		// 树与详情都会出现节点标题。
		expect(screen.getAllByText('向量与线性组合').length).toBeGreaterThan(0);
		expect(screen.getAllByText('未评估').length).toBeGreaterThan(0);
		expect(screen.getByText('还没有评估覆盖这个知识点；完成一次评估后会显示掌握度。')).toBeTruthy();
	});

	it('节点详情展示学习目标与前置关系说明', () => {
		renderPage();

		expect(screen.getByTestId('knowledge-node-detail')).toBeTruthy();
		expect(screen.getByText('没有前置要求。')).toBeTruthy();
	});
});

/* ------------------------------ 写操作 ------------------------------ */

describe('写操作', () => {
	it('新建知识点默认归属第一个章节', async () => {
		mocks.createNode.mockResolvedValue(NODE);
		renderPage();

		fireEvent.click(screen.getByTestId('knowledge-create-node'));
		fireEvent.change(screen.getByLabelText('知识点名称'), {
			target: { value: '新知识点' },
		});
		fireEvent.click(screen.getByRole('button', { name: '创建知识点' }));

		await waitFor(() =>
			expect(mocks.createNode).toHaveBeenCalledWith(
				expect.objectContaining({ chapterId: 'ch-1', title: '新知识点' }),
			),
		);
	});

	it('新建章节在项目筛选下默认落到该项目', async () => {
		mocks.createChapter.mockResolvedValue(CHAPTER);
		renderPage('/knowledge?project=p-1');

		fireEvent.click(screen.getByTestId('knowledge-create-chapter'));
		fireEvent.change(screen.getByLabelText('章节名称'), {
			target: { value: '第二章 矩阵' },
		});
		fireEvent.click(screen.getByRole('button', { name: '创建章节' }));

		await waitFor(() =>
			expect(mocks.createChapter).toHaveBeenCalledWith(
				expect.objectContaining({ projectId: 'p-1', title: '第二章 矩阵' }),
			),
		);
	});

	it('删除章节前说明连带影响，确认后才删除', async () => {
		mocks.deleteChapter.mockResolvedValue(undefined);
		renderPage();

		fireEvent.click(screen.getByRole('button', { name: /删除章节「第一章 向量」/ }));
		expect(screen.getByText(/它下面的 1 个知识点会一并删除/)).toBeTruthy();
		expect(screen.getByText(/关联的学习资源本身会保留/)).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: '确认删除' }));

		await waitFor(() => expect(mocks.deleteChapter).toHaveBeenCalledWith('ch-1'));
	});

	it('删除知识点同样需要确认', async () => {
		mocks.deleteNode.mockResolvedValue(undefined);
		renderPage();

		fireEvent.click(screen.getByRole('button', { name: /删除「向量与线性组合」/ }));
		expect(screen.getByText(/确定删除「向量与线性组合」吗/)).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: '确认删除' }));

		await waitFor(() => expect(mocks.deleteNode).toHaveBeenCalledWith('n-1'));
	});

	it('管理关联资源：勾选后保存，只提交 resourceIds', async () => {
		mocks.updateNode.mockResolvedValue({ ...NODE, resourceIds: ['r-1'] });
		renderPage();

		fireEvent.click(screen.getByRole('button', { name: '管理关联资源' }));
		fireEvent.click(screen.getByRole('checkbox', { name: '关联资源「线性代数教材」' }));
		fireEvent.click(screen.getByRole('button', { name: '保存关联' }));

		await waitFor(() =>
			expect(mocks.updateNode).toHaveBeenCalledWith({
				nodeId: 'n-1',
				patch: { resourceIds: ['r-1'] },
			}),
		);
	});
});
