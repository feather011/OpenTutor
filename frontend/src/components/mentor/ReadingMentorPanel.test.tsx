// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ReadingMentorPanel } from '@/components/mentor/ReadingMentorPanel';
import type { MentorMessage } from '@/domain/learning';

const streamMocks = vi.hoisted(() => ({
	send: vi.fn(),
	retry: vi.fn(),
	stop: vi.fn(),
	running: false,
	handler: null as ((event: Record<string, unknown>) => void) | null,
}));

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
	useMentorStream: (
		_sessionId: string | undefined,
		handler: (event: Record<string, unknown>) => void,
	) => {
		streamMocks.handler = handler;
		return streamMocks;
	},
	useResourceSegment: () => ({ data: undefined, isLoading: false, isError: false, error: null }),
}));

afterEach(cleanup);

beforeEach(() => {
	streamMocks.send.mockReset();
	streamMocks.send.mockResolvedValue(undefined);
	streamMocks.handler = null;
});

function renderFocusedPanel(props: { onBeforeSend?: () => Promise<void> } = {}) {
	return render(
		<MemoryRouter>
			<ReadingMentorPanel
				sessionId="s-1"
				projectId="p-1"
				resourceTitle="线性代数.pdf"
				focus={{ resourceId: 'r-1', paragraphId: 'p3' }}
				focusSnippet="选段原文"
				onBeforeSend={props.onBeforeSend}
			/>
		</MemoryRouter>,
	);
}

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

	it('offers the teaching approach and sends the selected one', () => {
		renderFocusedPanel();

		const select = screen.getByLabelText('教学方式') as HTMLSelectElement;
		expect(select.value).toBe('auto');
		fireEvent.change(select, { target: { value: 'hint' } });
		fireEvent.change(screen.getByLabelText('导师消息'), { target: { value: '这段什么意思' } });
		fireEvent.click(screen.getByTestId('reading-send'));

		expect(streamMocks.send).toHaveBeenCalledWith(
			'这段什么意思',
			expect.any(String),
			'selected',
			{ resourceId: 'r-1', paragraphId: 'p3' },
			'hint',
		);
		expect(screen.getByText('请求：先给提示')).toBeTruthy();
	});

	it('captures the approach at click while the resource is being preselected', async () => {
		let release: (() => void) | undefined;
		renderFocusedPanel({
			onBeforeSend: () =>
				new Promise<void>((resolve) => {
					release = resolve;
				}),
		});

		const select = screen.getByLabelText('教学方式') as HTMLSelectElement;
		fireEvent.change(select, { target: { value: 'hint' } });
		fireEvent.change(screen.getByLabelText('导师消息'), { target: { value: '先提示我' } });
		fireEvent.click(screen.getByTestId('reading-send'));
		fireEvent.change(select, { target: { value: 'guided' } });

		await act(async () => {
			release?.();
		});
		await waitFor(() =>
			expect(streamMocks.send).toHaveBeenCalledWith(
				'先提示我',
				expect.any(String),
				'selected',
				{ resourceId: 'r-1', paragraphId: 'p3' },
				'hint',
			),
		);
	});

	it('warns when the server does not report the approach', () => {
		renderFocusedPanel();

		act(() => {
			streamMocks.handler?.({
				type: 'message_start',
				userMessageId: 'u-9',
				teachingApproach: null,
				teachingApproachReported: false,
			});
		});

		expect(screen.getByTestId('reading-teaching-notice').textContent).toContain('未确认');
	});
});
