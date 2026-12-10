// @vitest-environment jsdom
import { createHash } from 'node:crypto';

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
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
	segment: null as { text: string; sourceName: string } | null,
	getSegment: vi.fn(),
	scroll: 0 as number | null,
	saveScroll: vi.fn(),
}));

vi.mock('@/hooks/use-learning-data', () => ({
	useLearningResourcesByProject: () => mocks.resources,
}));

vi.mock('@/api/domain/learning', () => ({
	getResourceSegment: mocks.getSegment,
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
	loadLearningBookScroll: () => mocks.scroll,
	saveLearningBookScroll: mocks.saveScroll,
}));

const CITATION_HASH = createHash('sha256').update('Δ = b² − 4ac').digest('hex');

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
				textSha256: CITATION_HASH,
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
							textSha256: CITATION_HASH,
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
		mocks.segment = null;
		mocks.scroll = 0;
		mocks.getSegment.mockReset();
		mocks.getSegment.mockImplementation(async () => ({
			resourceId: 'resource-1',
			resourceTitle: '讲义',
			paragraphId: 'p0',
			text: mocks.segment?.text ?? '',
			sourceName: mocks.segment?.sourceName ?? '讲义',
		}));
	});

	it('没有学习书时创建并带入选定资料', async () => {
		mocks.resources = { data: [resource], isLoading: false };
		render(
			<MemoryRouter>
				<LearningBookSection project={project} />
			</MemoryRouter>,
		);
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
		render(
			<MemoryRouter>
				<LearningBookSection project={project} />
			</MemoryRouter>,
		);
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
		render(
			<MemoryRouter>
				<LearningBookSection project={project} />
			</MemoryRouter>,
		);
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

	it('章节正文和待审预览渲染 Markdown，编辑时保留原始内容', async () => {
		const chapter = chapterView(true);
		chapter.content = '# 正文章节\n\n这是 **重点**。\n\n- 第一项\n- 第二项';
		if (!chapter.pendingPreview) throw new Error('缺少待审预览');
		chapter.pendingPreview.content = '## 预览标题\n\n- 预览条目';
		mocks.book = { data: confirmedBook(), isLoading: false, error: null };
		mocks.chapter = { data: chapter, isLoading: false, error: null };
		render(<MemoryRouter><LearningBookSection project={project} /></MemoryRouter>);
		const body = await screen.findByTestId('learning-book-content');
		expect(body.querySelector('h1')?.textContent).toBe('正文章节');
		expect(body.querySelector('[data-streamdown="strong"]')?.textContent).toBe('重点');
		expect(body.querySelectorAll('li')).toHaveLength(2);
		const preview = screen.getByTestId('learning-book-preview-content');
		expect(preview.querySelector('h2')?.textContent).toBe('预览标题');
		expect(preview.querySelector('li')?.textContent).toBe('预览条目');
		fireEvent.click(screen.getByTestId('learning-book-edit'));
		expect((screen.getByTestId('learning-book-content-input') as HTMLTextAreaElement).value).toBe(chapter.content);
	});

	it('可发起章节练习并显示出题状态', async () => {
		mocks.book = { data: confirmedBook(), isLoading: false, error: null };
		mocks.chapter = { data: chapterView(false), isLoading: false, error: null };
		render(
			<MemoryRouter>
				<LearningBookSection project={project} />
			</MemoryRouter>,
		);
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
		render(
			<MemoryRouter>
				<LearningBookSection project={project} />
			</MemoryRouter>,
		);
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
		render(
			<MemoryRouter>
				<LearningBookSection project={project} />
			</MemoryRouter>,
		);
		await waitFor(() => expect(screen.getByTestId('learning-book-chapter-citations')).toBeTruthy());
		expect(screen.getByTestId('learning-book-chapter-citations').textContent).toContain(
			'资料已删除或移出项目',
		);
		expect(screen.getByTestId('learning-book-chapter-citations').textContent).not.toContain('Δ = b²');
	});

	it('可用引用可以重新核验并打开当前段落', async () => {
		mocks.book = { data: confirmedBook(), isLoading: false, error: null };
		mocks.chapter = { data: chapterView(false), isLoading: false, error: null };
		mocks.segment = { text: 'Δ = b² − 4ac', sourceName: '讲义' };
		render(
			<MemoryRouter>
				<LearningBookSection project={project} />
			</MemoryRouter>,
		);
		await waitFor(() =>
			expect(screen.getByTestId('learning-book-chapter-citations-verify-p0')).toBeTruthy(),
		);
		fireEvent.click(screen.getByTestId('learning-book-chapter-citations-verify-p0'));
		await waitFor(() =>
			expect(
				screen.getByTestId('learning-book-chapter-citations-current-p0').textContent,
			).toContain('与生成时一致'),
		);
		expect(
			screen.getByTestId('learning-book-chapter-citations-open-p0').getAttribute('href'),
		).toBe('/read/resource-1?projectId=project-1&paragraph=p0');
	});

	it('引用已变化时显示当前段落并标注与生成时不同', async () => {
		const chapter = chapterView(false);
		chapter.citations[0] = {
			...chapter.citations[0],
			available: false,
			status: 'changed',
			quote: '',
			sourceName: '',
			reason: '当前正文与生成时不同',
		};
		mocks.book = { data: confirmedBook(), isLoading: false, error: null };
		mocks.chapter = { data: chapter, isLoading: false, error: null };
		mocks.segment = { text: '完全不同的当前正文', sourceName: '讲义' };
		render(
			<MemoryRouter>
				<LearningBookSection project={project} />
			</MemoryRouter>,
		);
		await waitFor(() =>
			expect(screen.getByTestId('learning-book-chapter-citations-verify-p0')).toBeTruthy(),
		);
		fireEvent.click(screen.getByTestId('learning-book-chapter-citations-verify-p0'));
		await waitFor(() =>
			expect(
				screen.getByTestId('learning-book-chapter-citations-current-p0').textContent,
			).toContain('与生成时不同'),
		);
		const current = screen.getByTestId('learning-book-chapter-citations-current-p0');
		expect(current.textContent).toContain('完全不同的当前正文');
		expect(current.textContent).not.toContain('Δ = b²');
	});

	it('章节内滚动位置保存并在刷新后恢复', async () => {
		mocks.book = { data: confirmedBook(), isLoading: false, error: null };
		mocks.chapter = { data: chapterView(false), isLoading: false, error: null };
		mocks.scroll = 420;
		render(
			<MemoryRouter>
				<LearningBookSection project={project} />
			</MemoryRouter>,
		);
		const scroll = await screen.findByTestId('learning-book-scroll');
		await waitFor(() => expect(scroll.scrollTop).toBe(420));
		fireEvent.scroll(scroll, { target: { scrollTop: 250 } });
		expect(mocks.saveScroll).toHaveBeenCalledWith(
			'user-a',
			'project-1',
			'book-1',
			'chapter-1',
			250,
		);
	});

	it('页面停留期间资料变化时，每次核验都重新读取并隐藏旧引用', async () => {
		mocks.book = { data: confirmedBook(), isLoading: false, error: null };
		mocks.chapter = { data: chapterView(false), isLoading: false, error: null };
		mocks.segment = { text: 'Δ = b² − 4ac', sourceName: '讲义' };
		render(
			<MemoryRouter>
				<LearningBookSection project={project} />
			</MemoryRouter>,
		);
		const verify = await screen.findByTestId('learning-book-chapter-citations-verify-p0');
		fireEvent.click(verify);
		await waitFor(() =>
			expect(
				screen.getByTestId('learning-book-chapter-citations-status-p0').textContent,
			).toBe('已核验'),
		);

		mocks.segment = { text: '资料在页面停留期间已经被替换。', sourceName: '当前资料' };
		fireEvent.click(verify);
		await waitFor(() =>
			expect(
				screen.getByTestId('learning-book-chapter-citations-status-p0').textContent,
			).toBe('与生成时不同'),
		);
		const item = screen.getByTestId('learning-book-citation-p0');
		expect(item.textContent).toContain('资料在页面停留期间已经被替换。');
		expect(item.textContent).not.toContain('Δ = b² − 4ac');

		mocks.getSegment.mockRejectedValueOnce(new Error('404'));
		fireEvent.click(verify);
		await waitFor(() =>
			expect(
				screen.getByTestId('learning-book-chapter-citations-status-p0').textContent,
			).toBe('不可用'),
		);
		expect(screen.getByTestId('learning-book-chapter-citations-current-error-p0')).toBeTruthy();
		expect(screen.getByTestId('learning-book-citation-p0').textContent).not.toContain(
			'Δ = b² − 4ac',
		);
		expect(mocks.getSegment).toHaveBeenCalledTimes(3);
	});

	it('服务端引用变为不可用后清除本地核验状态和旧引用', async () => {
		mocks.book = { data: confirmedBook(), isLoading: false, error: null };
		mocks.chapter = { data: chapterView(false), isLoading: false, error: null };
		mocks.segment = { text: 'Δ = b² − 4ac', sourceName: '讲义' };
		const view = render(
			<MemoryRouter>
				<LearningBookSection project={project} />
			</MemoryRouter>,
		);
		fireEvent.click(await screen.findByTestId('learning-book-chapter-citations-verify-p0'));
		await waitFor(() =>
			expect(
				screen.getByTestId('learning-book-chapter-citations-current-p0'),
			).toBeTruthy(),
		);

		const unavailable = chapterView(false);
		unavailable.citations[0] = {
			...unavailable.citations[0],
			available: false,
			status: 'unavailable',
			quote: '',
			sourceName: '',
			reason: '资料已删除或移出项目',
		};
		mocks.chapter = { data: unavailable, isLoading: false, error: null };
		view.rerender(
			<MemoryRouter>
				<LearningBookSection project={project} />
			</MemoryRouter>,
		);
		expect(
			screen.getByTestId('learning-book-chapter-citations-status-p0').textContent,
		).toBe('不可用');
		expect(screen.queryByTestId('learning-book-chapter-citations-current-p0')).toBeNull();
		expect(screen.getByTestId('learning-book-citation-p0').textContent).not.toContain(
			'Δ = b² − 4ac',
		);
	});

	it('服务端引用变为 changed 后不保留旧的“已核验”状态', async () => {
		mocks.book = { data: confirmedBook(), isLoading: false, error: null };
		mocks.chapter = { data: chapterView(false), isLoading: false, error: null };
		mocks.segment = { text: 'Δ = b² − 4ac', sourceName: '讲义' };
		const view = render(
			<MemoryRouter>
				<LearningBookSection project={project} />
			</MemoryRouter>,
		);
		fireEvent.click(await screen.findByTestId('learning-book-chapter-citations-verify-p0'));
		await waitFor(() =>
			expect(
				screen.getByTestId('learning-book-chapter-citations-status-p0').textContent,
			).toBe('已核验'),
		);

		const changed = chapterView(false);
		changed.citations[0] = {
			...changed.citations[0],
			available: false,
			status: 'changed',
			quote: '',
			sourceName: '',
			reason: '当前正文与生成时不同',
		};
		mocks.chapter = { data: changed, isLoading: false, error: null };
		view.rerender(
			<MemoryRouter>
				<LearningBookSection project={project} />
			</MemoryRouter>,
		);
		expect(
			screen.getByTestId('learning-book-chapter-citations-status-p0').textContent,
		).toBe('与生成时不同');
		expect(screen.queryByTestId('learning-book-chapter-citations-current-p0')).toBeNull();
		expect(screen.getByTestId('learning-book-citation-p0').textContent).not.toContain(
			'Δ = b² − 4ac',
		);
	});

	it('同资源段落哈希替换后旧核验结果失效，并按新哈希重新核验', async () => {
		const newText = '替换后的段落正文。';
		const newHash = createHash('sha256').update(newText).digest('hex');
		mocks.book = { data: confirmedBook(), isLoading: false, error: null };
		mocks.chapter = { data: chapterView(false), isLoading: false, error: null };
		mocks.segment = { text: 'Δ = b² − 4ac', sourceName: '讲义' };
		const view = render(
			<MemoryRouter>
				<LearningBookSection project={project} />
			</MemoryRouter>,
		);
		fireEvent.click(await screen.findByTestId('learning-book-chapter-citations-verify-p0'));
		await waitFor(() =>
			expect(
				screen.getByTestId('learning-book-chapter-citations-status-p0').textContent,
			).toBe('已核验'),
		);

		const replaced = chapterView(false);
		replaced.citations[0] = {
			...replaced.citations[0],
			textSha256: newHash,
			quote: newText,
		};
		mocks.chapter = { data: replaced, isLoading: false, error: null };
		view.rerender(
			<MemoryRouter>
				<LearningBookSection project={project} />
			</MemoryRouter>,
		);
		expect(screen.queryByTestId('learning-book-chapter-citations-current-p0')).toBeNull();

		mocks.segment = { text: newText, sourceName: '讲义' };
		fireEvent.click(screen.getByTestId('learning-book-chapter-citations-verify-p0'));
		await waitFor(() =>
			expect(
				screen.getByTestId('learning-book-chapter-citations-current-p0').textContent,
			).toContain(newText),
		);
		expect(
			screen.getByTestId('learning-book-chapter-citations-status-p0').textContent,
		).toBe('已核验');
	});

	it('旧核验请求晚返回时不能覆盖新的服务端引用状态', async () => {
		let resolveOld: ((value: {
			resourceId: string;
			resourceTitle: string;
			paragraphId: string;
			text: string;
			sourceName: string;
		}) => void) | null = null;
		mocks.book = { data: confirmedBook(), isLoading: false, error: null };
		mocks.chapter = { data: chapterView(false), isLoading: false, error: null };
		mocks.getSegment.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					resolveOld = resolve;
				}),
		);
		const view = render(
			<MemoryRouter>
				<LearningBookSection project={project} />
			</MemoryRouter>,
		);
		fireEvent.click(await screen.findByTestId('learning-book-chapter-citations-verify-p0'));

		const changed = chapterView(false);
		changed.citations[0] = {
			...changed.citations[0],
			available: false,
			status: 'changed',
			quote: '',
			sourceName: '',
			reason: '当前正文与生成时不同',
		};
		mocks.chapter = { data: changed, isLoading: false, error: null };
		view.rerender(
			<MemoryRouter>
				<LearningBookSection project={project} />
			</MemoryRouter>,
		);
		await act(async () => {
			resolveOld?.({
				resourceId: 'resource-1',
				resourceTitle: '讲义',
				paragraphId: 'p0',
				text: '旧请求返回的正文',
				sourceName: '讲义',
			});
		});
		expect(
			screen.getByTestId('learning-book-chapter-citations-status-p0').textContent,
		).toBe('与生成时不同');
		expect(screen.queryByTestId('learning-book-chapter-citations-current-p0')).toBeNull();
		expect(screen.getByTestId('learning-book-citation-p0').textContent).not.toContain(
			'旧请求返回的正文',
		);
	});
});
