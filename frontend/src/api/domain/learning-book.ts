/**
 * 学习书数据源分派。
 *
 * Mock 模式用于演示，API 模式显式走真实后端；不静默回落。
 */

import * as api from './learning-book.api';
import * as mock from './learning-book.mock';
import { resolveSource } from './source';
import type {
	LearningBook,
	LearningBookChapterView,
	LearningBookCreateInput,
	LearningBookPreviewConfirmation,
	BookPracticeDraft,
} from '@/domain/learning-book';

function apiSelected(): boolean {
	return resolveSource('learningBook') === 'api';
}

export function listLearningBooks(projectId: string): Promise<LearningBook[]> {
	return apiSelected() ? api.listLearningBooks(projectId) : mock.listLearningBooks(projectId);
}

export function createLearningBook(input: LearningBookCreateInput): Promise<LearningBook> {
	return apiSelected() ? api.createLearningBook(input) : mock.createLearningBook(input);
}

export function getLearningBook(
	bookId: string,
	projectId: string,
): Promise<LearningBook | undefined> {
	return apiSelected() ? api.getLearningBook(bookId, projectId) : mock.getLearningBook(bookId, projectId);
}

export function deleteLearningBook(bookId: string, projectId: string): Promise<void> {
	return apiSelected() ? api.deleteLearningBook(bookId, projectId) : mock.deleteLearningBook(bookId, projectId);
}

export function selectLearningBookSources(
	bookId: string,
	projectId: string,
	resourceIds: string[],
): Promise<LearningBook> {
	return apiSelected()
		? api.selectLearningBookSources(bookId, projectId, resourceIds)
		: mock.selectLearningBookSources(bookId, projectId, resourceIds);
}

export function generateLearningBookOutline(
	bookId: string,
	projectId: string,
	input: { clientRequestId: string; expectedOutlineVersion: number },
): Promise<LearningBook> {
	return apiSelected()
		? api.generateLearningBookOutline(bookId, projectId, input)
		: mock.generateLearningBookOutline(bookId, projectId, input);
}

export function addLearningBookChapter(
	bookId: string,
	projectId: string,
	input: { title: string; position: number; expectedOutlineVersion: number },
): Promise<LearningBook> {
	return apiSelected()
		? api.addLearningBookChapter(bookId, projectId, input)
		: mock.addLearningBookChapter(bookId, projectId, input);
}

export function renameLearningBookChapter(
	bookId: string,
	projectId: string,
	chapterId: string,
	input: { title: string; expectedOutlineVersion: number },
): Promise<LearningBook> {
	return apiSelected()
		? api.renameLearningBookChapter(bookId, projectId, chapterId, input)
		: mock.renameLearningBookChapter(bookId, projectId, chapterId, input);
}

export function reorderLearningBookChapters(
	bookId: string,
	projectId: string,
	input: { chapterIds: string[]; expectedOutlineVersion: number },
): Promise<LearningBook> {
	return apiSelected()
		? api.reorderLearningBookChapters(bookId, projectId, input)
		: mock.reorderLearningBookChapters(bookId, projectId, input);
}

export function deleteLearningBookChapter(
	bookId: string,
	projectId: string,
	chapterId: string,
	expectedOutlineVersion: number,
): Promise<LearningBook> {
	return apiSelected()
		? api.deleteLearningBookChapter(bookId, projectId, chapterId, expectedOutlineVersion)
		: mock.deleteLearningBookChapter(bookId, projectId, chapterId, expectedOutlineVersion);
}

export function confirmLearningBookOutline(
	bookId: string,
	projectId: string,
	expectedOutlineVersion: number,
): Promise<LearningBook> {
	return apiSelected()
		? api.confirmLearningBookOutline(bookId, projectId, expectedOutlineVersion)
		: mock.confirmLearningBookOutline(bookId, projectId, expectedOutlineVersion);
}

export function getLearningBookChapter(
	bookId: string,
	projectId: string,
	chapterId: string,
): Promise<LearningBookChapterView | undefined> {
	return apiSelected()
		? api.getLearningBookChapter(bookId, projectId, chapterId)
		: mock.getLearningBookChapter(bookId, projectId, chapterId);
}

export function generateLearningBookChapter(
	bookId: string,
	projectId: string,
	chapterId: string,
	input: { clientRequestId: string; expectedChapterVersion: number },
): Promise<LearningBookChapterView> {
	return apiSelected()
		? api.generateLearningBookChapter(bookId, projectId, chapterId, input)
		: mock.generateLearningBookChapter(bookId, projectId, chapterId, input);
}

export function updateLearningBookChapter(
	bookId: string,
	projectId: string,
	chapterId: string,
	input: { title?: string; content?: string; expectedChapterVersion: number },
): Promise<LearningBookChapterView> {
	return apiSelected()
		? api.updateLearningBookChapter(bookId, projectId, chapterId, input)
		: mock.updateLearningBookChapter(bookId, projectId, chapterId, input);
}

export function confirmLearningBookPreview(
	bookId: string,
	projectId: string,
	chapterId: string,
	previewId: string,
	expectedChapterVersion: number,
): Promise<LearningBookPreviewConfirmation> {
	return apiSelected()
		? api.confirmLearningBookPreview(
				bookId,
				projectId,
				chapterId,
				previewId,
				expectedChapterVersion,
			)
		: mock.confirmLearningBookPreview(
				bookId,
				projectId,
				chapterId,
				previewId,
				expectedChapterVersion,
			);
}

export function discardLearningBookPreview(
	bookId: string,
	projectId: string,
	chapterId: string,
	previewId: string,
): Promise<void> {
	return apiSelected()
		? api.discardLearningBookPreview(bookId, projectId, chapterId, previewId)
		: mock.discardLearningBookPreview(bookId, projectId, chapterId, previewId);
}

export function createBookPracticeDraft(
	bookId: string,
	projectId: string,
	chapterId: string,
	clientRequestId: string,
): Promise<BookPracticeDraft> {
	return apiSelected()
		? api.createBookPracticeDraft(bookId, projectId, chapterId, clientRequestId)
		: mock.createBookPracticeDraft(bookId, projectId, chapterId, clientRequestId);
}

export function getBookPracticeDraft(draftId: string): Promise<BookPracticeDraft> {
	return apiSelected() ? api.getBookPracticeDraft(draftId) : mock.getBookPracticeDraft(draftId);
}

export function confirmBookPracticeDraft(draftId: string): Promise<BookPracticeDraft> {
	return apiSelected()
		? api.confirmBookPracticeDraft(draftId)
		: mock.confirmBookPracticeDraft(draftId);
}
