import { describe, expect, it } from 'vitest';

import {
	addLearningBookChapter,
	confirmLearningBookOutline,
	confirmLearningBookPreview,
	createLearningBook,
	generateLearningBookChapter,
	generateLearningBookOutline,
	getLearningBook,
	getLearningBookChapter,
	selectLearningBookSources,
	updateLearningBookChapter,
} from './learning-book';
import { learningBookPositionKey, learningBookScrollKey } from '@/hooks/use-learning-book';

describe('learning book mock flow', () => {
	it('runs outline → chapter → preview confirmation without model calls', async () => {
		const projectId = `project-${crypto.randomUUID()}`;
		const book = await createLearningBook({
			projectId,
			goal: '理解判别式',
			selectedResourceIds: ['resource-1'],
		});
		expect(book.status).toBe('outline_draft');

		const withSources = await selectLearningBookSources(book.id, projectId, ['resource-1']);
		expect(withSources.outlineVersion).toBe(2);
		expect(withSources.outlineStale).toBe(true);

		const outline = await generateLearningBookOutline(book.id, projectId, {
			clientRequestId: crypto.randomUUID(),
			expectedOutlineVersion: 2,
		});
		expect(outline.chapters).toHaveLength(3);
		expect(outline.outlineStale).toBe(false);

		const added = await addLearningBookChapter(book.id, projectId, {
			title: '补充',
			position: 1,
			expectedOutlineVersion: outline.outlineVersion,
		});
		expect(added.chapters.map((chapter) => chapter.title)).toContain('补充');
		const confirmed = await confirmLearningBookOutline(
			book.id,
			projectId,
			added.outlineVersion,
		);
		expect(confirmed.status).toBe('confirmed');

		const chapterId = confirmed.chapters[0].id;
		const generated = await generateLearningBookChapter(book.id, projectId, chapterId, {
			clientRequestId: crypto.randomUUID(),
			expectedChapterVersion: 1,
		});
		expect(generated.pendingPreview?.citations[0].status).toBe('available');

		const confirmation = await confirmLearningBookPreview(
			book.id,
			projectId,
			chapterId,
			generated.pendingPreview!.id,
			1,
		);
		expect(confirmation.chapterVersion).toBe(2);
		const view = await getLearningBookChapter(book.id, projectId, chapterId);
		expect(view?.content).toContain('演示正文');
		expect(view?.pendingPreview).toBeNull();

		const edited = await updateLearningBookChapter(book.id, projectId, chapterId, {
			content: '用户编辑后的正文',
			expectedChapterVersion: 2,
		});
		expect(edited.version).toBe(3);
		expect(edited.content).toBe('用户编辑后的正文');
		expect(await getLearningBook(book.id, projectId)).toBeTruthy();
	});

	it('rejects stale versions and a second book for the same project', async () => {
		const projectId = `project-${crypto.randomUUID()}`;
		const book = await createLearningBook({
			projectId,
			goal: '目标',
			selectedResourceIds: [],
		});
		await expect(
			generateLearningBookOutline(book.id, projectId, {
				clientRequestId: crypto.randomUUID(),
				expectedOutlineVersion: 9,
			}),
		).rejects.toThrow('大纲已变化');
		await expect(
			createLearningBook({ projectId, goal: '第二本', selectedResourceIds: [] }),
		).rejects.toThrow('已有学习书');
	});
});

describe('learning book local position keys', () => {
	it('isolates account, project, book and chapter', () => {
		const base = learningBookScrollKey('user-a', 'project-1', 'book-1', 'chapter-1');
		expect(base).not.toBe(
			learningBookScrollKey('user-b', 'project-1', 'book-1', 'chapter-1'),
		);
		expect(base).not.toBe(
			learningBookScrollKey('user-a', 'project-2', 'book-1', 'chapter-1'),
		);
		expect(base).not.toBe(
			learningBookScrollKey('user-a', 'project-1', 'book-2', 'chapter-1'),
		);
		expect(base).not.toBe(
			learningBookScrollKey('user-a', 'project-1', 'book-1', 'chapter-2'),
		);
		expect(learningBookPositionKey('user-a', 'project-1', 'book-1')).not.toBe(
			learningBookPositionKey('user-b', 'project-1', 'book-1'),
		);
	});
});
