// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ReadingMentorPanel } from '@/components/mentor/ReadingMentorPanel';
import type { MentorMessage } from '@/domain/learning';

const USER: MentorMessage = {
	id: 'u-1',
	role: 'user',
	content: '这段是什么意思？',
	status: 'complete',
	toolCalls: [],
	citations: [],
	answerScope: 'selected',
	answerResourceIds: ['r-1'],
	answerFocusResourceId: 'r-1',
	answerFocusParagraphId: 'p3',
	createdAt: '2026-12-03T00:00:00.000Z',
	completedAt: '2026-12-03T00:00:00.000Z',
};

const ASSISTANT: MentorMessage = {
	id: 'a-1',
	role: 'assistant',
	content: '这一段讲的是特征值。',
	status: 'complete',
	toolCalls: [],
	citations: [
		{
			resourceId: 'r-1',
			paragraphId: 'p3',
			quote: '选段原文',
			sourceName: '线性代数.pdf',
			page: 12,
		},
	],
	retrieval: {
		scope: 'selected',
		searchedResources: 1,
		searchedParagraphs: 1,
		evidenceParagraphs: 1,
		unreadable: [],
		unavailableSelected: [],
		partial: false,
		reasons: [],
	},
	createdAt: '2026-12-03T00:00:01.000Z',
	completedAt: '2026-12-03T00:00:02.000Z',
};

vi.mock('@/hooks/use-learning-data', () => ({
	useMentorSession: () => ({ data: { projectAvailable: true } }),
	useMentorMessages: () => ({
		data: { items: [USER, ASSISTANT], hasMore: false, running: false },
		isLoading: false,
	}),
	useMentorStream: () => ({
		send: vi.fn(),
		retry: vi.fn(),
		stop: vi.fn(),
		running: false,
	}),
	useResourceSegment: () => ({ data: undefined, isLoading: false, isError: false, error: null }),
}));

afterEach(cleanup);

describe('ReadingMentorPanel', () => {
	it('uses the shared activity module for a focused selection answer', () => {
		render(
			<MemoryRouter>
				<ReadingMentorPanel
					sessionId="s-1"
					projectId="p-1"
					resourceTitle="线性代数.pdf"
					focus={{ resourceId: 'r-1', paragraphId: 'p3' }}
					focusSnippet="选段原文"
				/>
			</MemoryRouter>,
		);

		const activity = screen.getByTestId('mentor-activity-toggle');
		expect(activity.textContent).toContain('选段');
		fireEvent.click(activity);
		expect(screen.getByTestId('mentor-activity-details').textContent).toContain(
			'线性代数.pdf · p3 · 第 12 页',
		);
		expect(screen.getByTestId('mentor-activity-details').textContent).toContain(
			'选段原文 1 段；没有检索其他资料',
		);
	});
});
