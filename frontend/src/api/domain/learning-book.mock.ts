/**
 * 学习书 Mock 实现：演示数据，不代表真实学习证据。
 *
 * 状态只保存在当前页面内存中；刷新后回到 Mock 初始状态。生成结果是固定的
 * 演示大纲/正文，绝不调用模型。引用是标注清楚的演示引文。
 */

import type {
	LearningBook,
	LearningBookChapterView,
	LearningBookCitation,
	LearningBookCreateInput,
	LearningBookPreviewConfirmation,
	BookPracticeCitation,
	BookPracticeDraft,
} from '@/domain/learning-book';

interface MockState {
	books: Map<string, LearningBook>;
	chapters: Map<string, LearningBookChapterView[]>;
	practices: Map<string, BookPracticeDraft[]>;
	nextId: number;
}

const state: MockState = {
	books: new Map(),
	chapters: new Map(),
	practices: new Map(),
	nextId: 1,
};

function now(): string {
	return new Date().toISOString();
}

function id(prefix: string): string {
	const value = `${prefix}-mock-${state.nextId}`;
	state.nextId += 1;
	return value;
}

function touch(book: LearningBook): void {
	book.updatedAt = now();
}

function demoCitation(resourceId: string): LearningBookCitation {
	return {
		resourceId,
		paragraphId: 'p0',
		textSha256: `mock-${resourceId}-p0`,
		available: true,
		status: 'available',
		reason: null,
		quote: '演示引文：这段文字来自演示数据，不是真实资料的引用核验结果。',
		sourceName: '演示资料',
		page: null,
	};
}

function newBook(input: LearningBookCreateInput): LearningBook {
	return {
		id: id('book'),
		projectId: input.projectId,
		goal: input.goal.trim(),
		status: 'outline_draft',
		outlineStale: false,
		selectedResourceIds: [...input.selectedResourceIds],
		outlineVersion: 1,
		generationEpoch: 0,
		chapters: [],
		activeRun: null,
		pendingPreviews: [],
		createdAt: now(),
		updatedAt: now(),
	};
}

export async function listLearningBooks(projectId: string): Promise<LearningBook[]> {
	return [...state.books.values()].filter((book) => book.projectId === projectId);
}

export async function createLearningBook(input: LearningBookCreateInput): Promise<LearningBook> {
	const existing = [...state.books.values()].find((book) => book.projectId === input.projectId);
	if (existing) {
		throw new Error('该项目已有学习书。');
	}
	const book = newBook(input);
	state.books.set(book.id, book);
	state.chapters.set(book.id, []);
	return book;
}

export async function getLearningBook(
	bookId: string,
	projectId: string,
): Promise<LearningBook | undefined> {
	const book = state.books.get(bookId);
	return book && book.projectId === projectId ? book : undefined;
}

export async function deleteLearningBook(bookId: string, projectId: string): Promise<void> {
	const book = state.books.get(bookId);
	if (!book || book.projectId !== projectId) {
		return;
	}
	state.books.delete(bookId);
	state.chapters.delete(bookId);
	state.practices.delete(bookId);
}

export async function selectLearningBookSources(
	bookId: string,
	projectId: string,
	resourceIds: string[],
): Promise<LearningBook> {
	const book = state.books.get(bookId);
	if (!book || book.projectId !== projectId) {
		throw new Error('学习书不存在');
	}
	if (book.status !== 'outline_draft') {
		throw new Error('大纲已确认，不能再修改所选资料。');
	}
	book.selectedResourceIds = [...resourceIds];
	book.outlineStale = true;
	book.outlineVersion += 1;
	touch(book);
	return book;
}

export async function generateLearningBookOutline(
	bookId: string,
	projectId: string,
	input: { clientRequestId: string; expectedOutlineVersion: number },
): Promise<LearningBook> {
	const book = state.books.get(bookId);
	if (!book || book.projectId !== projectId) {
		throw new Error('学习书不存在');
	}
	if (book.outlineVersion !== input.expectedOutlineVersion) {
		throw new Error('大纲已变化，请刷新后重试。');
	}
	const titles = ['资料概览', '核心概念', '练习与巩固'];
	state.chapters.set(
		book.id,
		titles.map((title, position) => ({
			id: id('chapter'),
			bookId: book.id,
			position,
			title,
			content: '',
			status: 'outline',
			version: 1,
			citations: [],
			pendingPreview: null,
			activeRun: null,
		})),
	);
	book.outlineVersion += 1;
	book.outlineStale = false;
	book.generationEpoch += 1;
	syncSummaries(book);
	touch(book);
	return book;
}

function chaptersFor(bookId: string): LearningBookChapterView[] {
	const chapters = state.chapters.get(bookId);
	if (!chapters) {
		throw new Error('学习书不存在');
	}
	return chapters;
}

function syncSummaries(book: LearningBook): void {
	const chapters = chaptersFor(book.id);
	book.chapters = chapters.map((chapter) => ({
		id: chapter.id,
		position: chapter.position,
		title: chapter.title,
		status: chapter.status,
		version: chapter.version,
		hasContent: chapter.content.trim().length > 0,
	}));
	book.pendingPreviews = chapters
		.filter((chapter) => chapter.pendingPreview !== null)
		.map((chapter) => ({
			id: chapter.pendingPreview!.id,
			chapterId: chapter.id,
			baseChapterVersion: chapter.pendingPreview!.baseChapterVersion,
			staleBased: chapter.pendingPreview!.baseChapterVersion !== chapter.version,
			createdAt: now(),
		}));
}

function reindex(chapters: LearningBookChapterView[]): void {
	chapters.forEach((chapter, index) => {
		chapter.position = index;
	});
}

export async function addLearningBookChapter(
	bookId: string,
	projectId: string,
	input: { title: string; position: number; expectedOutlineVersion: number },
): Promise<LearningBook> {
	const book = state.books.get(bookId);
	if (!book || book.projectId !== projectId) {
		throw new Error('学习书不存在');
	}
	if (book.outlineVersion !== input.expectedOutlineVersion) {
		throw new Error('大纲已变化，请刷新后重试。');
	}
	const chapters = chaptersFor(bookId);
	chapters.splice(input.position, 0, {
		id: id('chapter'),
		bookId,
		position: input.position,
		title: input.title.trim(),
		content: '',
		status: 'outline',
		version: 1,
		citations: [],
		pendingPreview: null,
		activeRun: null,
	});
	reindex(chapters);
	book.outlineVersion += 1;
	syncSummaries(book);
	touch(book);
	return book;
}

export async function renameLearningBookChapter(
	bookId: string,
	projectId: string,
	chapterId: string,
	input: { title: string; expectedOutlineVersion: number },
): Promise<LearningBook> {
	const book = state.books.get(bookId);
	if (!book || book.projectId !== projectId) {
		throw new Error('学习书不存在');
	}
	if (book.outlineVersion !== input.expectedOutlineVersion) {
		throw new Error('大纲已变化，请刷新后重试。');
	}
	const chapter = chaptersFor(bookId).find((item) => item.id === chapterId);
	if (!chapter) {
		throw new Error('章节不存在');
	}
	chapter.title = input.title.trim();
	book.outlineVersion += 1;
	syncSummaries(book);
	touch(book);
	return book;
}

export async function reorderLearningBookChapters(
	bookId: string,
	projectId: string,
	input: { chapterIds: string[]; expectedOutlineVersion: number },
): Promise<LearningBook> {
	const book = state.books.get(bookId);
	if (!book || book.projectId !== projectId) {
		throw new Error('学习书不存在');
	}
	if (book.outlineVersion !== input.expectedOutlineVersion) {
		throw new Error('大纲已变化，请刷新后重试。');
	}
	const chapters = chaptersFor(bookId);
	const byId = new Map(chapters.map((chapter) => [chapter.id, chapter]));
	const reordered = input.chapterIds.map((chapterId) => byId.get(chapterId));
	if (reordered.some((chapter) => chapter === undefined) || reordered.length !== chapters.length) {
		throw new Error('排序必须包含且只包含当前全部章节');
	}
	reordered.forEach((chapter, index) => {
		chapter!.position = index;
	});
	state.chapters.set(book.id, reordered as LearningBookChapterView[]);
	book.outlineVersion += 1;
	syncSummaries(book);
	touch(book);
	return book;
}

export async function deleteLearningBookChapter(
	bookId: string,
	projectId: string,
	chapterId: string,
	expectedOutlineVersion: number,
): Promise<LearningBook> {
	const book = state.books.get(bookId);
	if (!book || book.projectId !== projectId) {
		throw new Error('学习书不存在');
	}
	if (book.outlineVersion !== expectedOutlineVersion) {
		throw new Error('大纲已变化，请刷新后重试。');
	}
	const chapters = chaptersFor(bookId);
	const chapter = chapters.find((item) => item.id === chapterId);
	if (!chapter) {
		throw new Error('章节不存在');
	}
	if (chapter.content.trim() || chapter.pendingPreview) {
		throw new Error('已有正文或待审预览的章节不能删除。');
	}
	state.chapters.set(
		book.id,
		chapters.filter((item) => item.id !== chapterId),
	);
	reindex(chaptersFor(bookId));
	book.outlineVersion += 1;
	syncSummaries(book);
	touch(book);
	return book;
}

export async function confirmLearningBookOutline(
	bookId: string,
	projectId: string,
	expectedOutlineVersion: number,
): Promise<LearningBook> {
	const book = state.books.get(bookId);
	if (!book || book.projectId !== projectId) {
		throw new Error('学习书不存在');
	}
	if (book.status === 'confirmed') {
		return book;
	}
	if (book.outlineVersion !== expectedOutlineVersion) {
		throw new Error('大纲已变化，请刷新后重试。');
	}
	if (!chaptersFor(bookId).length) {
		throw new Error('大纲没有章节，不能确认。');
	}
	book.status = 'confirmed';
	touch(book);
	return book;
}

export async function getLearningBookChapter(
	bookId: string,
	projectId: string,
	chapterId: string,
): Promise<LearningBookChapterView | undefined> {
	const book = state.books.get(bookId);
	if (!book || book.projectId !== projectId) {
		return undefined;
	}
	return chaptersFor(bookId).find((chapter) => chapter.id === chapterId);
}

export async function generateLearningBookChapter(
	bookId: string,
	projectId: string,
	chapterId: string,
	input: { clientRequestId: string; expectedChapterVersion: number },
): Promise<LearningBookChapterView> {
	const book = state.books.get(bookId);
	if (!book || book.projectId !== projectId) {
		throw new Error('学习书不存在');
	}
	if (book.status !== 'confirmed') {
		throw new Error('请先确认大纲，再生成章节正文。');
	}
	const chapter = chaptersFor(bookId).find((item) => item.id === chapterId);
	if (!chapter) {
		throw new Error('章节不存在');
	}
	if (chapter.version !== input.expectedChapterVersion) {
		throw new Error('章节已变化，请刷新后重试。');
	}
	if (chapter.pendingPreview) {
		throw new Error('该章节已有待确认预览，请先确认或放弃。');
	}
	const resourceId = book.selectedResourceIds[0] ?? 'demo-resource';
	chapter.pendingPreview = {
		id: `preview-mock-${state.nextId++}`,
		content: `演示正文：本章围绕「${chapter.title}」展开。这是 Mock 数据，不是真实模型输出。`,
		baseChapterVersion: chapter.version,
		staleBased: false,
		status: 'pending',
		citations: [demoCitation(resourceId)],
	};
	syncSummaries(book);
	touch(book);
	return chapter;
}

export async function updateLearningBookChapter(
	bookId: string,
	projectId: string,
	chapterId: string,
	input: { title?: string; content?: string; expectedChapterVersion: number },
): Promise<LearningBookChapterView> {
	const book = state.books.get(bookId);
	if (!book || book.projectId !== projectId) {
		throw new Error('学习书不存在');
	}
	const chapter = chaptersFor(bookId).find((item) => item.id === chapterId);
	if (!chapter) {
		throw new Error('章节不存在');
	}
	if (chapter.version !== input.expectedChapterVersion) {
		throw new Error('章节已变化，请刷新后重试。');
	}
	if (input.title !== undefined) {
		chapter.title = input.title.trim();
	}
	if (input.content !== undefined) {
		chapter.content = input.content.trim();
		if (chapter.content) {
			chapter.status = 'ready';
		}
	}
	chapter.version += 1;
	if (chapter.pendingPreview) {
		chapter.pendingPreview.staleBased =
			chapter.pendingPreview.baseChapterVersion !== chapter.version;
	}
	syncSummaries(book);
	touch(book);
	return chapter;
}

export async function confirmLearningBookPreview(
	bookId: string,
	projectId: string,
	chapterId: string,
	previewId: string,
	expectedChapterVersion: number,
): Promise<LearningBookPreviewConfirmation> {
	const book = state.books.get(bookId);
	if (!book || book.projectId !== projectId) {
		throw new Error('学习书不存在');
	}
	const chapter = chaptersFor(bookId).find((item) => item.id === chapterId);
	const preview = chapter?.pendingPreview;
	if (!chapter || !preview || preview.id !== previewId) {
		throw new Error('预览不存在');
	}
	if (chapter.version !== expectedChapterVersion) {
		throw new Error('章节已变化，请刷新后重试。');
	}
	chapter.content = preview.content;
	chapter.citations = preview.citations;
	chapter.status = 'ready';
	chapter.version += 1;
	chapter.pendingPreview = null;
	syncSummaries(book);
	touch(book);
	return {
		previewId,
		chapterVersion: chapter.version,
		resultDigest: `mock-digest-${previewId}`,
		replayed: false,
	};
}

export async function discardLearningBookPreview(
	bookId: string,
	projectId: string,
	chapterId: string,
	previewId: string,
): Promise<void> {
	const book = state.books.get(bookId);
	if (!book || book.projectId !== projectId) {
		throw new Error('学习书不存在');
	}
	const chapter = chaptersFor(bookId).find((item) => item.id === chapterId);
	if (chapter?.pendingPreview?.id === previewId) {
		chapter.pendingPreview = null;
		syncSummaries(book);
		touch(book);
	}
}

function practiceCitation(citation: LearningBookCitation): BookPracticeCitation {
	return {
		resourceId: citation.resourceId,
		paragraphId: citation.paragraphId,
		quote: citation.quote,
		sourceName: citation.sourceName,
		textSha256: citation.textSha256,
		available: citation.available,
		status: citation.status,
		reason: citation.reason,
		page: citation.page,
	};
}

export async function createBookPracticeDraft(
	bookId: string,
	projectId: string,
	chapterId: string,
	clientRequestId: string,
): Promise<BookPracticeDraft> {
	void clientRequestId;
	const book = state.books.get(bookId);
	if (!book || book.projectId !== projectId) {
		throw new Error('学习书不存在');
	}
	const chapter = chaptersFor(bookId).find((item) => item.id === chapterId);
	if (!chapter) {
		throw new Error('章节不存在');
	}
	if (!chapter.citations.length) {
		throw new Error('本章还没有可核验的原文引用，不能生成练习。');
	}
	const citation = practiceCitation(chapter.citations[0]);
	const draft: BookPracticeDraft = {
		id: `practice-mock-${state.nextId++}`,
		bookId,
		chapterId,
		projectId,
		title: `章节练习：${chapter.title}`,
		resourceIds: [citation.resourceId],
		questions: [1, 2].map((index) => ({
			prompt: `演示练习 ${index}：这段资料的主要结论是什么？`,
			options: ['演示选项 A', '演示选项 B'],
			correctIndex: 0,
			explanation: '演示解析；确认后会创建一个演示评估。',
			citations: [citation],
		})),
		status: 'pending',
		assessmentId: null,
		createdAt: now(),
	};
	state.practices.set(bookId, [...(state.practices.get(bookId) ?? []), draft]);
	return draft;
}

function findPractice(draftId: string): BookPracticeDraft | undefined {
	for (const practices of state.practices.values()) {
		const found = practices.find((draft) => draft.id === draftId);
		if (found) {
			return found;
		}
	}
	return undefined;
}

export async function getBookPracticeDraft(draftId: string): Promise<BookPracticeDraft> {
	const draft = findPractice(draftId);
	if (!draft) {
		throw new Error('练习草稿不存在');
	}
	return draft;
}

export async function confirmBookPracticeDraft(draftId: string): Promise<BookPracticeDraft> {
	const draft = findPractice(draftId);
	if (!draft) {
		throw new Error('练习草稿不存在');
	}
	if (draft.status === 'confirmed') {
		return draft;
	}
	draft.status = 'confirmed';
	draft.assessmentId = `assessment-${draft.id}`;
	return draft;
}
