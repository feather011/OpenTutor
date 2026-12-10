/**
 * 学习书真实 API 实现。
 *
 * 后端契约见 `backend/app/api/learning_books.py` 与
 * `backend/app/schemas/learning_book.py`。所有请求走统一 `requestJson()`，
 * 身份由会话/开发头解析，前端不提交 userId。
 */

import { invalidResponse, isRecord, requestJson } from '@/api/http';
import type {
	LearningBook,
	LearningBookActiveRun,
	LearningBookChapterSummary,
	LearningBookChapterView,
	LearningBookCitation,
	LearningBookCreateInput,
	LearningBookPendingPreview,
	LearningBookPreviewConfirmation,
	LearningBookPreviewView,
	BookPracticeDraft,
	BookPracticeQuestion,
	BookPracticeCitation,
} from '@/domain/learning-book';

function text(value: unknown, field: string): string {
	if (typeof value !== 'string') {
		throw invalidResponse(`${field} 应为字符串`);
	}
	return value;
}

function number(value: unknown, field: string): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		throw invalidResponse(`${field} 应为数字`);
	}
	return value;
}

function bool(value: unknown, field: string): boolean {
	if (typeof value !== 'boolean') {
		throw invalidResponse(`${field} 应为布尔值`);
	}
	return value;
}

function list(value: unknown, field: string): unknown[] {
	if (!Array.isArray(value)) {
		throw invalidResponse(`${field} 应为数组`);
	}
	return value;
}

function parseActiveRun(value: unknown): LearningBookActiveRun | null {
	if (value === null || value === undefined) {
		return null;
	}
	if (!isRecord(value)) {
		throw invalidResponse('activeRun 形状错误');
	}
	return {
		id: text(value.id, 'activeRun.id'),
		kind: text(value.kind, 'activeRun.kind') as LearningBookActiveRun['kind'],
		status: text(value.status, 'activeRun.status'),
		chapterId: value.chapterId === null ? null : text(value.chapterId, 'activeRun.chapterId'),
		leaseExpiresAt: text(value.leaseExpiresAt, 'activeRun.leaseExpiresAt'),
		startedAt: text(value.startedAt, 'activeRun.startedAt'),
	};
}

function parseChapterSummary(value: unknown): LearningBookChapterSummary {
	if (!isRecord(value)) {
		throw invalidResponse('章节形状错误');
	}
	return {
		id: text(value.id, 'chapter.id'),
		position: number(value.position, 'chapter.position'),
		title: text(value.title, 'chapter.title'),
		status: text(value.status, 'chapter.status') as LearningBookChapterSummary['status'],
		version: number(value.version, 'chapter.version'),
		hasContent: bool(value.hasContent, 'chapter.hasContent'),
	};
}

function parsePendingPreview(value: unknown): LearningBookPendingPreview {
	if (!isRecord(value)) {
		throw invalidResponse('待审预览形状错误');
	}
	return {
		id: text(value.id, 'pendingPreview.id'),
		chapterId: text(value.chapterId, 'pendingPreview.chapterId'),
		baseChapterVersion: number(value.baseChapterVersion, 'pendingPreview.baseChapterVersion'),
		staleBased: bool(value.staleBased, 'pendingPreview.staleBased'),
		createdAt: text(value.createdAt, 'pendingPreview.createdAt'),
	};
}

export function parseLearningBook(value: unknown): LearningBook {
	if (!isRecord(value)) {
		throw invalidResponse('学习书应为对象');
	}
	return {
		id: text(value.id, 'book.id'),
		projectId: text(value.projectId, 'book.projectId'),
		goal: text(value.goal, 'book.goal'),
		status: text(value.status, 'book.status') as LearningBook['status'],
		outlineStale: bool(value.outlineStale, 'book.outlineStale'),
		selectedResourceIds: list(value.selectedResourceIds, 'book.selectedResourceIds').map(
			(item) => text(item, 'book.selectedResourceIds[]'),
		),
		outlineVersion: number(value.outlineVersion, 'book.outlineVersion'),
		generationEpoch: number(value.generationEpoch, 'book.generationEpoch'),
		chapters: list(value.chapters, 'book.chapters').map(parseChapterSummary),
		activeRun: parseActiveRun(value.activeRun),
		pendingPreviews: list(value.pendingPreviews, 'book.pendingPreviews').map(
			parsePendingPreview,
		),
		createdAt: text(value.createdAt, 'book.createdAt'),
		updatedAt: text(value.updatedAt, 'book.updatedAt'),
	};
}

function parseCitation(value: unknown): LearningBookCitation {
	if (!isRecord(value)) {
		throw invalidResponse('引用形状错误');
	}
	return {
		resourceId: text(value.resourceId, 'citation.resourceId'),
		paragraphId: text(value.paragraphId, 'citation.paragraphId'),
		textSha256: text(value.textSha256, 'citation.textSha256'),
		available: bool(value.available, 'citation.available'),
		status: text(value.status, 'citation.status') as LearningBookCitation['status'],
		reason: value.reason === null ? null : text(value.reason, 'citation.reason'),
		quote: text(value.quote, 'citation.quote'),
		sourceName: text(value.sourceName, 'citation.sourceName'),
		page: value.page === null ? null : number(value.page, 'citation.page'),
	};
}

function parsePreviewView(value: unknown): LearningBookPreviewView | null {
	if (value === null || value === undefined) {
		return null;
	}
	if (!isRecord(value)) {
		throw invalidResponse('预览形状错误');
	}
	return {
		id: text(value.id, 'preview.id'),
		content: text(value.content, 'preview.content'),
		baseChapterVersion: number(value.baseChapterVersion, 'preview.baseChapterVersion'),
		staleBased: bool(value.staleBased, 'preview.staleBased'),
		status: text(value.status, 'preview.status'),
		citations: list(value.citations, 'preview.citations').map(parseCitation),
	};
}

export function parseChapterView(value: unknown): LearningBookChapterView {
	if (!isRecord(value)) {
		throw invalidResponse('章节视图应为对象');
	}
	return {
		id: text(value.id, 'chapter.id'),
		bookId: text(value.bookId, 'chapter.bookId'),
		position: number(value.position, 'chapter.position'),
		title: text(value.title, 'chapter.title'),
		content: text(value.content, 'chapter.content'),
		status: text(value.status, 'chapter.status') as LearningBookChapterView['status'],
		version: number(value.version, 'chapter.version'),
		citations: list(value.citations, 'chapter.citations').map(parseCitation),
		pendingPreview: parsePreviewView(value.pendingPreview),
		activeRun: parseActiveRun(value.activeRun),
	};
}

function bookQuery(projectId: string): Record<string, string> {
	return { projectId };
}

function parsePracticeCitation(value: unknown): BookPracticeCitation {
	if (!isRecord(value)) {
		throw invalidResponse('练习引用形状错误');
	}
	return {
		resourceId: text(value.resourceId, 'practiceCitation.resourceId'),
		paragraphId: text(value.paragraphId, 'practiceCitation.paragraphId'),
		quote: text(value.quote, 'practiceCitation.quote'),
		sourceName: text(value.sourceName, 'practiceCitation.sourceName'),
		textSha256: text(value.textSha256, 'practiceCitation.textSha256'),
		available: bool(value.available, 'practiceCitation.available'),
		status: text(value.status, 'practiceCitation.status'),
		reason: value.reason === null ? null : text(value.reason, 'practiceCitation.reason'),
		page: value.page === null ? null : number(value.page, 'practiceCitation.page'),
	};
}

function parsePracticeQuestion(value: unknown): BookPracticeQuestion {
	if (!isRecord(value)) {
		throw invalidResponse('练习题形状错误');
	}
	return {
		prompt: text(value.prompt, 'question.prompt'),
		options: list(value.options, 'question.options').map((item) =>
			text(item, 'question.options[]'),
		),
		correctIndex: number(value.correctIndex, 'question.correctIndex'),
		explanation: text(value.explanation, 'question.explanation'),
		citations: list(value.citations, 'question.citations').map(parsePracticeCitation),
	};
}

export function parseBookPracticeDraft(value: unknown): BookPracticeDraft {
	if (!isRecord(value)) {
		throw invalidResponse('练习草稿应为对象');
	}
	return {
		id: text(value.id, 'practice.id'),
		bookId: text(value.bookId, 'practice.bookId'),
		chapterId: text(value.chapterId, 'practice.chapterId'),
		projectId: text(value.projectId, 'practice.projectId'),
		title: text(value.title, 'practice.title'),
		resourceIds: list(value.resourceIds, 'practice.resourceIds').map((item) =>
			text(item, 'practice.resourceIds[]'),
		),
		questions: list(value.questions, 'practice.questions').map(parsePracticeQuestion),
		status: text(value.status, 'practice.status') as BookPracticeDraft['status'],
		assessmentId:
			value.assessmentId === null ? null : text(value.assessmentId, 'practice.assessmentId'),
		createdAt: text(value.createdAt, 'practice.createdAt'),
	};
}

export async function listLearningBooks(projectId: string): Promise<LearningBook[]> {
	const raw = await requestJson({
		method: 'GET',
		path: '/learning-books',
		query: bookQuery(projectId),
	});
	if (!isRecord(raw)) {
		throw invalidResponse('学习书列表应为对象');
	}
	return list(raw.items, 'items').map(parseLearningBook);
}

export async function createLearningBook(input: LearningBookCreateInput): Promise<LearningBook> {
	const raw = await requestJson({
		method: 'POST',
		path: '/learning-books',
		body: {
			projectId: input.projectId,
			goal: input.goal,
			selectedResourceIds: input.selectedResourceIds,
		},
	});
	return parseLearningBook(raw);
}

export async function getLearningBook(
	bookId: string,
	projectId: string,
): Promise<LearningBook | undefined> {
	try {
		const raw = await requestJson({
			method: 'GET',
			path: `/learning-books/${encodeURIComponent(bookId)}`,
			query: bookQuery(projectId),
		});
		return parseLearningBook(raw);
	} catch (error) {
		if (error instanceof Error && 'status' in error && error.status === 404) {
			return undefined;
		}
		throw error;
	}
}

export async function deleteLearningBook(bookId: string, projectId: string): Promise<void> {
	await requestJson({
		method: 'DELETE',
		path: `/learning-books/${encodeURIComponent(bookId)}`,
		query: bookQuery(projectId),
	});
}

export async function selectLearningBookSources(
	bookId: string,
	projectId: string,
	resourceIds: string[],
): Promise<LearningBook> {
	const raw = await requestJson({
		method: 'PATCH',
		path: `/learning-books/${encodeURIComponent(bookId)}/sources`,
		query: bookQuery(projectId),
		body: { resourceIds },
	});
	return parseLearningBook(raw);
}

export async function generateLearningBookOutline(
	bookId: string,
	projectId: string,
	input: { clientRequestId: string; expectedOutlineVersion: number },
): Promise<LearningBook> {
	const raw = await requestJson({
		method: 'POST',
		path: `/learning-books/${encodeURIComponent(bookId)}/outline/generate`,
		query: bookQuery(projectId),
		body: input,
	});
	return parseLearningBook(raw);
}

export async function addLearningBookChapter(
	bookId: string,
	projectId: string,
	input: { title: string; position: number; expectedOutlineVersion: number },
): Promise<LearningBook> {
	const raw = await requestJson({
		method: 'POST',
		path: `/learning-books/${encodeURIComponent(bookId)}/outline/chapters`,
		query: bookQuery(projectId),
		body: input,
	});
	return parseLearningBook(raw);
}

export async function renameLearningBookChapter(
	bookId: string,
	projectId: string,
	chapterId: string,
	input: { title: string; expectedOutlineVersion: number },
): Promise<LearningBook> {
	const raw = await requestJson({
		method: 'PATCH',
		path: `/learning-books/${encodeURIComponent(bookId)}/outline/chapters/${encodeURIComponent(chapterId)}`,
		query: bookQuery(projectId),
		body: input,
	});
	return parseLearningBook(raw);
}

export async function reorderLearningBookChapters(
	bookId: string,
	projectId: string,
	input: { chapterIds: string[]; expectedOutlineVersion: number },
): Promise<LearningBook> {
	const raw = await requestJson({
		method: 'PUT',
		path: `/learning-books/${encodeURIComponent(bookId)}/outline/chapters/order`,
		query: bookQuery(projectId),
		body: input,
	});
	return parseLearningBook(raw);
}

export async function deleteLearningBookChapter(
	bookId: string,
	projectId: string,
	chapterId: string,
	expectedOutlineVersion: number,
): Promise<LearningBook> {
	const raw = await requestJson({
		method: 'DELETE',
		path: `/learning-books/${encodeURIComponent(bookId)}/outline/chapters/${encodeURIComponent(chapterId)}`,
		query: { projectId, expectedOutlineVersion: String(expectedOutlineVersion) },
	});
	return parseLearningBook(raw);
}

export async function confirmLearningBookOutline(
	bookId: string,
	projectId: string,
	expectedOutlineVersion: number,
): Promise<LearningBook> {
	const raw = await requestJson({
		method: 'POST',
		path: `/learning-books/${encodeURIComponent(bookId)}/outline/confirm`,
		query: bookQuery(projectId),
		body: { expectedOutlineVersion },
	});
	return parseLearningBook(raw);
}

export async function getLearningBookChapter(
	bookId: string,
	projectId: string,
	chapterId: string,
): Promise<LearningBookChapterView | undefined> {
	try {
		const raw = await requestJson({
			method: 'GET',
			path: `/learning-books/${encodeURIComponent(bookId)}/chapters/${encodeURIComponent(chapterId)}`,
			query: bookQuery(projectId),
		});
		if (!isRecord(raw)) {
			throw invalidResponse('章节响应应为对象');
		}
		return parseChapterView(raw.chapter);
	} catch (error) {
		if (error instanceof Error && 'status' in error && error.status === 404) {
			return undefined;
		}
		throw error;
	}
}

export async function generateLearningBookChapter(
	bookId: string,
	projectId: string,
	chapterId: string,
	input: { clientRequestId: string; expectedChapterVersion: number },
): Promise<LearningBookChapterView> {
	const raw = await requestJson({
		method: 'POST',
		path: `/learning-books/${encodeURIComponent(bookId)}/chapters/${encodeURIComponent(chapterId)}/generate`,
		query: bookQuery(projectId),
		body: input,
	});
	if (!isRecord(raw)) {
		throw invalidResponse('章节生成响应应为对象');
	}
	return parseChapterView(raw.chapter);
}

export async function updateLearningBookChapter(
	bookId: string,
	projectId: string,
	chapterId: string,
	input: {
		title?: string;
		content?: string;
		expectedChapterVersion: number;
	},
): Promise<LearningBookChapterView> {
	const raw = await requestJson({
		method: 'PATCH',
		path: `/learning-books/${encodeURIComponent(bookId)}/chapters/${encodeURIComponent(chapterId)}`,
		query: bookQuery(projectId),
		body: input,
	});
	if (!isRecord(raw)) {
		throw invalidResponse('章节更新响应应为对象');
	}
	return parseChapterView(raw.chapter);
}

export async function confirmLearningBookPreview(
	bookId: string,
	projectId: string,
	chapterId: string,
	previewId: string,
	expectedChapterVersion: number,
): Promise<LearningBookPreviewConfirmation> {
	const raw = await requestJson({
		method: 'POST',
		path: `/learning-books/${encodeURIComponent(bookId)}/chapters/${encodeURIComponent(chapterId)}/previews/${encodeURIComponent(previewId)}/confirm`,
		query: bookQuery(projectId),
		body: { expectedChapterVersion },
	});
	if (!isRecord(raw)) {
		throw invalidResponse('预览确认响应应为对象');
	}
	return {
		previewId: text(raw.previewId, 'confirmation.previewId'),
		chapterVersion: number(raw.chapterVersion, 'confirmation.chapterVersion'),
		resultDigest: text(raw.resultDigest, 'confirmation.resultDigest'),
		replayed: bool(raw.replayed, 'confirmation.replayed'),
	};
}

export async function discardLearningBookPreview(
	bookId: string,
	projectId: string,
	chapterId: string,
	previewId: string,
): Promise<void> {
	await requestJson({
		method: 'POST',
		path: `/learning-books/${encodeURIComponent(bookId)}/chapters/${encodeURIComponent(chapterId)}/previews/${encodeURIComponent(previewId)}/discard`,
		query: bookQuery(projectId),
	});
}

export async function createBookPracticeDraft(
	bookId: string,
	projectId: string,
	chapterId: string,
	clientRequestId: string,
): Promise<BookPracticeDraft> {
	const raw = await requestJson({
		method: 'POST',
		path: `/learning-books/${encodeURIComponent(bookId)}/chapters/${encodeURIComponent(chapterId)}/practice-drafts`,
		query: bookQuery(projectId),
		body: { clientRequestId },
	});
	return parseBookPracticeDraft(raw);
}

export async function getBookPracticeDraft(draftId: string): Promise<BookPracticeDraft> {
	const raw = await requestJson({
		method: 'GET',
		path: `/learning-books/exercise-drafts/${encodeURIComponent(draftId)}`,
	});
	return parseBookPracticeDraft(raw);
}

export async function confirmBookPracticeDraft(draftId: string): Promise<BookPracticeDraft> {
	const raw = await requestJson({
		method: 'POST',
		path: `/learning-books/exercise-drafts/${encodeURIComponent(draftId)}/confirm`,
	});
	return parseBookPracticeDraft(raw);
}
