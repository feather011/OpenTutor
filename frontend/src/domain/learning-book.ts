/**
 * 学习书领域类型（与 backend/app/schemas/learning_book.py 对齐）。
 *
 * 章节正文与引用分开建模：正文是模型/用户写作的内容，引用是服务端校验过的
 * 原文段落视图。引用在资源被移出或段落变化后仍保留状态，但不再返回旧引文。
 */

export type LearningBookStatus = 'outline_draft' | 'confirmed';
export type LearningBookChapterStatus = 'outline' | 'ready';
export type LearningBookCitationStatus = 'available' | 'changed' | 'unavailable';

export interface LearningBookChapterSummary {
	id: string;
	position: number;
	title: string;
	status: LearningBookChapterStatus;
	version: number;
	hasContent: boolean;
}

export interface LearningBookActiveRun {
	id: string;
	kind: 'outline' | 'chapter';
	status: string;
	chapterId: string | null;
	leaseExpiresAt: string;
	startedAt: string;
}

export interface LearningBookPendingPreview {
	id: string;
	chapterId: string;
	baseChapterVersion: number;
	staleBased: boolean;
	createdAt: string;
}

export interface LearningBook {
	id: string;
	projectId: string;
	goal: string;
	status: LearningBookStatus;
	outlineStale: boolean;
	selectedResourceIds: string[];
	outlineVersion: number;
	generationEpoch: number;
	chapters: LearningBookChapterSummary[];
	activeRun: LearningBookActiveRun | null;
	pendingPreviews: LearningBookPendingPreview[];
	createdAt: string;
	updatedAt: string;
}

export interface LearningBookCitation {
	resourceId: string;
	paragraphId: string;
	textSha256: string;
	available: boolean;
	status: LearningBookCitationStatus;
	reason: string | null;
	quote: string;
	sourceName: string;
	page: number | null;
}

export interface LearningBookPreviewView {
	id: string;
	content: string;
	baseChapterVersion: number;
	staleBased: boolean;
	status: string;
	citations: LearningBookCitation[];
}

export interface LearningBookChapterView {
	id: string;
	bookId: string;
	position: number;
	title: string;
	content: string;
	status: LearningBookChapterStatus;
	version: number;
	citations: LearningBookCitation[];
	pendingPreview: LearningBookPreviewView | null;
	activeRun: LearningBookActiveRun | null;
}

export interface LearningBookCreateInput {
	projectId: string;
	goal: string;
	selectedResourceIds: string[];
}

export interface LearningBookPreviewConfirmation {
	previewId: string;
	chapterVersion: number;
	resultDigest: string;
	replayed: boolean;
}

export interface BookPracticeCitation {
	resourceId: string;
	paragraphId: string;
	quote: string;
	sourceName: string;
	textSha256: string;
	available: boolean;
	status: string;
	reason: string | null;
	page: number | null;
}

export interface BookPracticeQuestion {
	prompt: string;
	options: string[];
	correctIndex: number;
	explanation: string;
	citations: BookPracticeCitation[];
}

export interface BookPracticeDraft {
	id: string;
	bookId: string;
	chapterId: string;
	projectId: string;
	title: string;
	resourceIds: string[];
	questions: BookPracticeQuestion[];
	status: 'pending' | 'confirmed';
	assessmentId: string | null;
	createdAt: string;
}
