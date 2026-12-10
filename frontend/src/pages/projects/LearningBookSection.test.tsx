// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LearningProject, Resource } from '@/domain/learning';
import type { LearningBook, LearningBookChapterView } from '@/domain/learning-book';
import { LearningBookSection } from '@/pages/projects/LearningBookSection';

const mocks = vi.hoisted(() => ({
	book: { data: null as LearningBook | null, isLoading: false, error: null as unknown },
	chapter: { data: null as LearningBookChapterView | null, isLoading: false, error: null },
	resources: { data: [] as Resource[], isLoading: false },
	create: vi.fn(),
	remove: vi.fn(),
	selectSources: vi.fn(),
	generateOutline: vi.fn(),
	addChapter: vi.fn(),
	renameChapter: vi.fn(),
	reorderChapters: vi.fn(),
	deleteChapter: vi.fn(),
	confirmOutline: vi.fn(),
	generateChapter: vi.fn(),
	updateChapter: vi.fn(),
	confirmPreview: vi.fn(),
	discardPreview: vi.fn(),
	createPractice: vi.fn(),
	confirmPractice: vi.fn(),
	position: null as string | null,
	savePosition: vi.fn(),
}));

vi.mock('@/hooks/use-learning-data', () => ({
	useLearningResourcesByProject: () => mocks.resources,
}));

vi.mock('@/hooks/use-learning-book', () => ({
	useSession: () => 'user-a',
	useLearningBook: () => mocks.book,
	useLearningBookChapter: () => mocks.chapter,
	useCreateLearningBook: () => ({ mutate: mocks.create, isPending: false, error: null }),
	useDeleteLearningBook: () => ({ mutate: mocks.remove, isPending: false, error: null }),
	useSelectLearningBookSources: () => ({
		mutate: mocks.selectSources,
		isPending: false,
		error: null,
	}),
	useGenerateLearningBookOutline: () => ({
		mutate: mocks.generateOutline,
		isPending: false,
		error: null,
	}),
	useAddLearningBookChapter: () => ({ mutate: mocks.addChapter, isPending: false, error: null }),
	useRenameLearningBookChapter: () => ({
		mutate: mocks.renameChapter,
		isPending: false,
		error: null,
	}),
	useReorderLearningBookChapters: () => ({
		mutate: mocks.reorderChapters,
		isPending: false,
		error: null,
	}),
	useDeleteLearningBookChapter: () => ({
		mutate: mocks.deleteChapter,
		isPending: false,
		error: null,
	}),
	useConfirmLearningBookOutline: () => ({
		mutate: mocks.confirmOutline,
		isPending: false,
		error: null,
	}),
	useGenerateLearningBookChapter: () => ({
		mutate: mocks.generateChapter,
		isPending: false,
		error: null,
	}),
	useUpdateLearningBookChapter: () => ({
		mutate: mocks.updateChapter,
		isPending: false,
		error: null,
	}),
	useConfirmLearningBookPreview: () => ({
		mutate: mocks.confirmPreview,
		isPending: false,
		error: null,
	}),
	useDiscardLearningBookPreview: () => ({
		mutate: mocks.discardPreview,
		isPending: false,
		error: null,
	}),
	useCreateBookPractice: () => ({
		mutate: mocks.createPractice,
		isPending: false,
		error: null,
	}),
	useConfirmBookPractice: () => ({
		mutate: mocks.confirmPractice,
		isPending: false,
		error: null,
	}),
	loadLearningBookPosition: () => mocks.position,
	saveLearningBookPosition: mocks.savePosition,
}));

const project: LearningProject = {
	id: 'project-1',
	name: '线性代数',
	goal: '',
	description: '',
	subject: '',
	status: 'active',
	createdAt: '2026-12-10T00:00:00.000Z',
	updatedAt: '2026-12-10T00:00:00.000Z',
} as LearningProject;

const resource: Resource = {
	id: 'resource-1',
	title: '讲义',
	kind: 'note',
	status: 'ready',
	projectIds: ['project-1'],
	createdAt: '2026-12-10T00:00:00.000Z',
	updatedAt: '2026-12-10T00:00:00.000Z',
} as unknown as Resource;

function draftBook(): LearningBook {
	return {
		id: 'book-1',
		projectId: 'project-1',
		goal: '理解判别式',
		status: 'outline_draft',
		outlineStale: false,
		selectedResourceIds: ['resource-1'],
		outlineVersion: 3,
		generationEpoch: 1,
		chapters: [
			{
				id: 'chapter-1',
				position: 0,
				title: '判别式',
				status: 'outline',
				version: 1,
				hasContent: false,
			},
		],
		activeRun: null,
		pendingPreviews: [],
		createdAt: '2026-12-10T00:00:00.000Z',
		updatedAt: '2026-12-10T00:00:00.000Z',
	};
}

function confirmedBook(): LearningBook {
	return { ...draftBook(), status: 'confirmed' };
}

function chapterView(withPreview: boolean): LearningBookChapterView {
	return {
		id: 'chapter-1',
		bookId: 'book-1',
		position: 0,
		title: '判别式',
		content: '已保存正文',
		status: 'ready',
		version: 2,
		citations: [
			{
				resourceId: 'resource-1',
				paragraphId: 'p0',
				textSha256: 'hash',
				available: true,
				status: 'available',
				reason: null,
				quote: 'Δ = b² − 4ac',
				sourceName: '讲义',
				page: null,
			},
		],
		pendingPreview: withPreview
			? {
					id: 'preview-1',
					content: '模型生成的候选正文',
					baseChapterVersion: 2,
					staleBased: false,
					status: 'pending',
					citations: [
						{
							resourceId: 'resource-1',
							paragraphId: 'p0',
							textSha256: 'hash',
							available: true,
							status: 'available',
							reason: null,
							quote: 'Δ = b² − 4ac',
							sourceName: '讲义',
							page: null,
						},
					],
				}
			: null,
		activeRun: null,
	};
}

describe('学习书页面', () => {
	afterEach(cleanup);

	beforeEach(() => {
		vi.clearAllMocks();
		mocks.book = { data: null, isLoading: false, error: null };
		mocks.chapter = { data: null, isLoading: false, error: null };
		mocks.resources = { data: [], isLoading: false };
		mocks.position = null;
	});

	it('没有学习书时创建并带入选定资料', async () => {
		mocks.resources = { data: [resource], isLoading: false };
		render(<LearningBookSection project={project} />);
		fireEvent.change(screen.getByTestId('learning-book-goal'), {
			target: { value: '理解判别式' },
		});
		fireEvent.click(screen.getByText('讲义'));
		fireEvent.click(screen.getByTestId('learning-book-create'));
		expect(mocks.create).toHaveBeenCalledWith({
			projectId: 'project-1',
			goal: '理解判别式',
			selectedResourceIds: ['resource-1'],
		});
	});

	it('大纲草稿可以生成与确认，确认请求带当前版本', async () => {
		mocks.book = { data: draftBook(), isLoading: false, error: null };
		render(<LearningBookSection project={project} />);
		expect(screen.getByTestId('learning-book-outline')).toBeTruthy();
		fireEvent.click(screen.getByTestId('learning-book-generate-outline'));
		expect(mocks.generateOutline.mock.calls[0][0]).toMatchObject({
			expectedOutlineVersion: 3,
		});
		fireEvent.click(screen.getByTestId('learning-book-confirm-outline'));
		expect(mocks.confirmOutline).toHaveBeenCalledWith({ expectedOutlineVersion: 3 });
	});

	it('已确认章节展示正文、引用和待审预览，确认预览带章节版本', async () => {
		mocks.book = { data: confirmedBook(), isLoading: false, error: null };
		mocks.chapter = { data: chapterView(true), isLoading: false, error: null };
		render(<LearningBookSection project={project} />);
		await waitFor(() => expect(screen.getByTestId('learning-book-content')).toBeTruthy());
		expect(screen.getByTestId('learning-book-content').textContent).toContain('已保存正文');
		expect(screen.getByTestId('learning-book-chapter-citations').textContent).toContain('Δ = b² − 4ac');
		expect(screen.getByTestId('learning-book-preview')).toBeTruthy();
		expect(screen.getByTestId('learning-book-preview').textContent).toContain(
			'模型生成的候选正文',
		);
		fireEvent.click(screen.getByTestId('learning-book-preview-confirm'));
		expect(mocks.confirmPreview).toHaveBeenCalledWith({
			chapterId: 'chapter-1',
			previewId: 'preview-1',
			expectedChapterVersion: 2,
		});
	});

	it('可发起章节练习并显示出题状态', async () => {
		mocks.book = { data: confirmedBook(), isLoading: false, error: null };
		mocks.chapter = { data: chapterView(false), isLoading: false, error: null };
		render(<LearningBookSection project={project} />);
		await waitFor(() => expect(screen.getByTestId('learning-book-practice')).toBeTruthy());
		fireEvent.click(screen.getByTestId('learning-book-create-practice'));
		expect(mocks.createPractice.mock.calls[0][0]).toMatchObject({
			chapterId: 'chapter-1',
		});
	});

	it('刷新时恢复有效章节位置，缺失章节回退到第一章', async () => {
		const book = confirmedBook();
		book.chapters.push({
			id: 'chapter-2',
			position: 1,
			title: '第二章',
			status: 'outline',
			version: 1,
			hasContent: false,
		});
		mocks.book = { data: book, isLoading: false, error: null };
		mocks.chapter = { data: chapterView(false), isLoading: false, error: null };
		mocks.position = 'missing-chapter';
		render(<LearningBookSection project={project} />);
		await waitFor(() => expect(screen.getByTestId('learning-book-reader')).toBeTruthy());
		expect(screen.getByTestId('learning-book-chapter-chapter-1').className).toContain(
			'bg-muted',
		);
		fireEvent.click(screen.getByTestId('learning-book-chapter-chapter-2'));
		expect(mocks.savePosition).toHaveBeenCalledWith(
			'user-a',
			'project-1',
			'book-1',
			'chapter-2',
		);
	});

	it('引用不可用时隐藏旧引文并说明原因', async () => {
		const chapter = chapterView(false);
		chapter.citations[0] = {
			...chapter.citations[0],
			available: false,
			status: 'unavailable',
			quote: '',
			sourceName: '',
			reason: '资料已删除或移出项目',
		};
		mocks.book = { data: confirmedBook(), isLoading: false, error: null };
		mocks.chapter = { data: chapter, isLoading: false, error: null };
		render(<LearningBookSection project={project} />);
		await waitFor(() => expect(screen.getByTestId('learning-book-chapter-citations')).toBeTruthy());
		expect(screen.getByTestId('learning-book-chapter-citations').textContent).toContain(
			'资料已删除或移出项目',
		);
		expect(screen.getByTestId('learning-book-chapter-citations').textContent).not.toContain('Δ = b²');
	});
});
