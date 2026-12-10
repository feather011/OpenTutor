/**
 * 学习书查询与变更 hooks。
 *
 * 所有缓存键都包含 userId：身份变化时不会读到上一个账号的学习书。
 * Mock 模式不依赖身份，但仍把 userId 放进键里，保持两种数据源同形。
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
	addLearningBookChapter,
	confirmLearningBookOutline,
	confirmLearningBookPreview,
	createLearningBook,
	deleteLearningBook,
	deleteLearningBookChapter,
	discardLearningBookPreview,
	generateLearningBookChapter,
	generateLearningBookOutline,
	getLearningBookChapter,
	listLearningBooks,
	renameLearningBookChapter,
	reorderLearningBookChapters,
	selectLearningBookSources,
	updateLearningBookChapter,
	createBookPracticeDraft,
	confirmBookPracticeDraft,
} from '@/api/domain/learning-book';
import { useSession } from '@/auth/session';
import type { BookPracticeDraft, LearningBookCreateInput } from '@/domain/learning-book';

const LOCAL_STALE_TIME = Number.POSITIVE_INFINITY;

export const learningBookKeys = {
	books: (userId: string, projectId: string) =>
		['learning', 'learning-book', userId, 'project', projectId] as const,
	book: (userId: string, bookId: string, projectId: string) =>
		['learning', 'learning-book', userId, bookId, projectId] as const,
	chapter: (userId: string, bookId: string, projectId: string, chapterId: string) =>
		['learning', 'learning-book', userId, bookId, projectId, 'chapter', chapterId] as const,
};

export function useLearningBook(projectId: string | undefined) {
	const userId = useSession();
	return useQuery({
		queryKey: learningBookKeys.books(userId ?? '', projectId ?? ''),
		queryFn: async () => {
			const books = await listLearningBooks(projectId ?? '');
			return books[0] ?? null;
		},
		enabled: Boolean(projectId),
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useLearningBookChapter(
	bookId: string | undefined,
	projectId: string | undefined,
	chapterId: string | undefined,
) {
	const userId = useSession();
	return useQuery({
		queryKey: learningBookKeys.chapter(
			userId ?? '',
			bookId ?? '',
			projectId ?? '',
			chapterId ?? '',
		),
		queryFn: () => getLearningBookChapter(bookId ?? '', projectId ?? '', chapterId ?? ''),
		enabled: Boolean(bookId && projectId && chapterId),
		staleTime: LOCAL_STALE_TIME,
	});
}

function useBookMutation<TInput>(
	projectId: string,
	bookId: string | null,
	action: (input: TInput) => Promise<unknown>,
) {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: action,
		onSuccess: () => {
			void queryClient.invalidateQueries({
				queryKey: learningBookKeys.books(userId ?? '', projectId),
			});
			if (bookId) {
				void queryClient.invalidateQueries({
					queryKey: learningBookKeys.book(userId ?? '', bookId, projectId),
				});
				void queryClient.invalidateQueries({
					queryKey: [...learningBookKeys.book(userId ?? '', bookId, projectId), 'chapter'],
				});
			}
		},
	});
}

export function useCreateLearningBook(projectId: string) {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (input: LearningBookCreateInput) => createLearningBook(input),
		onSuccess: (book) => {
			queryClient.setQueryData(learningBookKeys.books(userId ?? '', projectId), book);
		},
	});
}

export function useDeleteLearningBook(projectId: string, bookId: string | null) {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: () => deleteLearningBook(bookId ?? '', projectId),
		onSuccess: () => {
			queryClient.setQueryData(learningBookKeys.books(userId ?? '', projectId), null);
		},
	});
}

export function useSelectLearningBookSources(projectId: string, bookId: string | null) {
	return useBookMutation<{ resourceIds: string[] }>(projectId, bookId, (input) =>
		selectLearningBookSources(bookId ?? '', projectId, input.resourceIds),
	);
}

export function useGenerateLearningBookOutline(projectId: string, bookId: string | null) {
	return useBookMutation<{ clientRequestId: string; expectedOutlineVersion: number }>(
		projectId,
		bookId,
		(input) => generateLearningBookOutline(bookId ?? '', projectId, input),
	);
}

export function useAddLearningBookChapter(projectId: string, bookId: string | null) {
	return useBookMutation<{
		title: string;
		position: number;
		expectedOutlineVersion: number;
	}>(projectId, bookId, (input) => addLearningBookChapter(bookId ?? '', projectId, input));
}

export function useRenameLearningBookChapter(projectId: string, bookId: string | null) {
	return useBookMutation<{
		chapterId: string;
		title: string;
		expectedOutlineVersion: number;
	}>(projectId, bookId, (input) =>
		renameLearningBookChapter(bookId ?? '', projectId, input.chapterId, {
			title: input.title,
			expectedOutlineVersion: input.expectedOutlineVersion,
		}),
	);
}

export function useReorderLearningBookChapters(projectId: string, bookId: string | null) {
	return useBookMutation<{
		chapterIds: string[];
		expectedOutlineVersion: number;
	}>(projectId, bookId, (input) =>
		reorderLearningBookChapters(bookId ?? '', projectId, input),
	);
}

export function useDeleteLearningBookChapter(projectId: string, bookId: string | null) {
	return useBookMutation<{
		chapterId: string;
		expectedOutlineVersion: number;
	}>(projectId, bookId, (input) =>
		deleteLearningBookChapter(
			bookId ?? '',
			projectId,
			input.chapterId,
			input.expectedOutlineVersion,
		),
	);
}

export function useConfirmLearningBookOutline(projectId: string, bookId: string | null) {
	return useBookMutation<{ expectedOutlineVersion: number }>(projectId, bookId, (input) =>
		confirmLearningBookOutline(bookId ?? '', projectId, input.expectedOutlineVersion),
	);
}

export function useGenerateLearningBookChapter(projectId: string, bookId: string | null) {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (input: {
			chapterId: string;
			clientRequestId: string;
			expectedChapterVersion: number;
		}) =>
			generateLearningBookChapter(bookId ?? '', projectId, input.chapterId, {
				clientRequestId: input.clientRequestId,
				expectedChapterVersion: input.expectedChapterVersion,
			}),
		onSuccess: (chapter) => {
			queryClient.setQueryData(
				learningBookKeys.chapter(userId ?? '', bookId ?? '', projectId, chapter.id),
				chapter,
			);
			void queryClient.invalidateQueries({
				queryKey: learningBookKeys.books(userId ?? '', projectId),
			});
		},
	});
}

export function useUpdateLearningBookChapter(projectId: string, bookId: string | null) {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (input: {
			chapterId: string;
			title?: string;
			content?: string;
			expectedChapterVersion: number;
		}) =>
			updateLearningBookChapter(bookId ?? '', projectId, input.chapterId, {
				title: input.title,
				content: input.content,
				expectedChapterVersion: input.expectedChapterVersion,
			}),
		onSuccess: (chapter) => {
			queryClient.setQueryData(
				learningBookKeys.chapter(userId ?? '', bookId ?? '', projectId, chapter.id),
				chapter,
			);
			void queryClient.invalidateQueries({
				queryKey: learningBookKeys.books(userId ?? '', projectId),
			});
		},
	});
}

export function useConfirmLearningBookPreview(projectId: string, bookId: string | null) {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (input: {
			chapterId: string;
			previewId: string;
			expectedChapterVersion: number;
		}) =>
			confirmLearningBookPreview(
				bookId ?? '',
				projectId,
				input.chapterId,
				input.previewId,
				input.expectedChapterVersion,
			),
		onSuccess: (_result, input) => {
			void queryClient.invalidateQueries({
				queryKey: learningBookKeys.chapter(
					userId ?? '',
					bookId ?? '',
					projectId,
					input.chapterId,
				),
			});
			void queryClient.invalidateQueries({
				queryKey: learningBookKeys.books(userId ?? '', projectId),
			});
		},
	});
}

export function useDiscardLearningBookPreview(projectId: string, bookId: string | null) {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (input: { chapterId: string; previewId: string }) =>
			discardLearningBookPreview(
				bookId ?? '',
				projectId,
				input.chapterId,
				input.previewId,
			),
		onSuccess: (_result, input) => {
			void queryClient.invalidateQueries({
				queryKey: learningBookKeys.chapter(
					userId ?? '',
					bookId ?? '',
					projectId,
					input.chapterId,
				),
			});
			void queryClient.invalidateQueries({
				queryKey: learningBookKeys.books(userId ?? '', projectId),
			});
		},
	});
}

// ---------------------------------------------------------------- 阅读位置

const POSITION_PREFIX = 'opentutor.learning-book-position.v1';
const SCROLL_PREFIX = 'opentutor.learning-book-scroll.v1';

export function learningBookPositionKey(
	userId: string | null,
	projectId: string,
	bookId: string,
): string {
	return `${POSITION_PREFIX}:${userId ?? ''}:${projectId}:${bookId}`;
}

export function loadLearningBookPosition(
	userId: string | null,
	projectId: string,
	bookId: string,
): string | null {
	try {
		return window.localStorage.getItem(learningBookPositionKey(userId, projectId, bookId));
	} catch {
		return null;
	}
}

export function saveLearningBookPosition(
	userId: string | null,
	projectId: string,
	bookId: string,
	chapterId: string,
): void {
	try {
		window.localStorage.setItem(
			learningBookPositionKey(userId, projectId, bookId),
			chapterId,
		);
	} catch {
		// 隐私模式或配额耗尽时忽略：阅读位置只是本地便利，不是学习证据。
	}
}

export function learningBookScrollKey(
	userId: string | null,
	projectId: string,
	bookId: string,
	chapterId: string,
): string {
	return `${SCROLL_PREFIX}:${userId ?? ''}:${projectId}:${bookId}:${chapterId}`;
}

export function loadLearningBookScroll(
	userId: string | null,
	projectId: string,
	bookId: string,
	chapterId: string,
): number | null {
	try {
		const raw = window.localStorage.getItem(
			learningBookScrollKey(userId, projectId, bookId, chapterId),
		);
		if (raw === null) {
			return null;
		}
		const value = Number(raw);
		return Number.isFinite(value) && value >= 0 ? value : null;
	} catch {
		return null;
	}
}

export function saveLearningBookScroll(
	userId: string | null,
	projectId: string,
	bookId: string,
	chapterId: string,
	scrollTop: number,
): void {
	try {
		window.localStorage.setItem(
			learningBookScrollKey(userId, projectId, bookId, chapterId),
			String(Math.max(0, Math.round(scrollTop))),
		);
	} catch {
		// 隐私模式或配额耗尽时忽略：阅读位置只是本地便利，不是学习证据。
	}
}

export { useSession };

export function useCreateBookPractice(projectId: string, bookId: string | null) {
	return useMutation({
		mutationFn: (input: { chapterId: string; clientRequestId: string }) =>
			createBookPracticeDraft(
				bookId ?? '',
				projectId,
				input.chapterId,
				input.clientRequestId,
			),
	});
}

export function useConfirmBookPractice() {
	return useMutation({
		mutationFn: (draft: BookPracticeDraft) => confirmBookPracticeDraft(draft.id),
	});
}
