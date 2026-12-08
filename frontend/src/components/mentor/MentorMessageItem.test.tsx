// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MentorMessageItem } from '@/components/mentor/MentorMessageItem';
import type { MentorMessage, MentorRetrieval } from '@/domain/learning';

vi.mock('@/hooks/use-learning-data', () => ({
	useResourceSegment: () => ({ data: undefined, isLoading: false, isError: false, error: null }),
}));

const MESSAGE: MentorMessage = {
	id: 'm-1',
	role: 'assistant',
	content: '**加粗**\n\n- 一\n- 二',
	status: 'complete',
	toolCalls: [],
	citations: [],
	createdAt: '2026-12-02T00:00:00.000Z',
	completedAt: '2026-12-02T00:00:01.000Z',
};

function userMessage(overrides: Partial<MentorMessage> = {}): MentorMessage {
	return {
		id: 'u-1',
		role: 'user',
		content: '问题',
		status: 'complete',
		toolCalls: [],
		citations: [],
		createdAt: '2026-12-02T00:00:00.000Z',
		completedAt: '2026-12-02T00:00:00.000Z',
		...overrides,
	};
}

function assistantMessage(overrides: Partial<MentorMessage> = {}): MentorMessage {
	return { ...MESSAGE, ...overrides };
}

function retrieval(overrides: Partial<MentorRetrieval> = {}): MentorRetrieval {
	return {
		scope: 'project',
		searchedResources: 2,
		searchedParagraphs: 18,
		evidenceParagraphs: 3,
		unreadable: [],
		unavailableSelected: [],
		partial: false,
		reasons: [],
		...overrides,
	};
}

function renderItem(message: MentorMessage, prompt?: MentorMessage, focusResourceName?: string) {
	return render(
		<MemoryRouter>
			<MentorMessageItem
				message={message}
				prompt={prompt}
				projectId="p-1"
				focusResourceName={focusResourceName}
			/>
		</MemoryRouter>,
	);
}

afterEach(cleanup);

describe('MentorMessageItem', () => {
	it('renders assistant Markdown instead of raw markers', async () => {
		const { container } = render(
			<MemoryRouter>
				<MentorMessageItem message={MESSAGE} projectId="p-1" />
			</MemoryRouter>,
		);
		await waitFor(() =>
			expect(container.querySelector('[data-streamdown="strong"]')?.textContent).toBe('加粗'),
		);
		expect(container.querySelectorAll('[data-streamdown="list-item"]')).toHaveLength(2);
		expect(screen.queryByText(/\*\*加粗\*\*/)).toBeNull();
		const assistant = screen.getByTestId('mentor-message');
		expect(assistant.className).toContain('bg-background');
		expect(assistant.querySelector('.cn-markdown')?.className).toContain('[overflow-wrap:anywhere]');
	});

	it('learner bubble is light green and wraps long text', () => {
		const longText = 'A'.repeat(240);
		render(
			<MemoryRouter>
				<MentorMessageItem
					message={{ ...MESSAGE, role: 'user', content: longText }}
					projectId="p-1"
				/>
			</MemoryRouter>,
		);
		const learner = screen.getByTestId('mentor-message');
		expect(learner.className).toContain('bg-[#eaf2ec]');
		expect(learner.className).toContain('border-[#dbe7dd]');
		expect(learner.querySelector('p')?.className).toContain('[overflow-wrap:anywhere]');
	});

	it('labels a recorded hint or guided request without claiming compliance', () => {
		renderItem(userMessage({ teachingApproach: 'hint' }));
		expect(screen.getByTestId('mentor-teaching-request').textContent).toBe('请求：先给提示');
		cleanup();

		renderItem(userMessage({ teachingApproach: 'guided' }));
		expect(screen.getByTestId('mentor-teaching-request').textContent).toBe('请求：引导思考');
		cleanup();

		renderItem(userMessage({ teachingApproach: 'auto' }));
		expect(screen.queryByTestId('mentor-teaching-request')).toBeNull();
		cleanup();

		renderItem(userMessage());
		expect(screen.queryByTestId('mentor-teaching-request')).toBeNull();
		cleanup();

		renderItem(assistantMessage({ teachingApproach: 'hint' }));
		expect(screen.queryByTestId('mentor-teaching-request')).toBeNull();
	});

	it('hides an empty activity module for ordinary chat', () => {
		renderItem(assistantMessage(), userMessage({ answerScope: 'general' }));
		expect(screen.queryByTestId('mentor-activity')).toBeNull();
	});

	it('shows a collapsed project retrieval summary and expands it on demand', () => {
		const prompt = userMessage({ answerScope: 'project' });
		const message = assistantMessage({
			retrieval: retrieval(),
			citations: [
				{
					resourceId: 'r-1',
					paragraphId: 'p1',
					quote: '原文一',
					sourceName: '线性代数.pdf',
					page: 2,
				},
			],
		});
		renderItem(message, prompt);

		const toggle = screen.getByTestId('mentor-activity-toggle');
		expect(toggle.getAttribute('aria-expanded')).toBe('false');
		expect(toggle.tagName).toBe('BUTTON');
		expect(toggle.getAttribute('tabindex')).toBeNull();
		expect(toggle.getAttribute('aria-controls')).toBeTruthy();
		expect(toggle.textContent).toContain('项目资料');
		expect(toggle.textContent).toContain('检索 2 份资料 / 18 个段落');
		expect(toggle.textContent).toContain('引用 1 段');
		expect(screen.queryByTestId('mentor-activity-details')).toBeNull();

		fireEvent.click(toggle);
		expect(toggle.getAttribute('aria-expanded')).toBe('true');
		const details = screen.getByTestId('mentor-activity-details');
		expect(details.textContent).toContain('候选范围：项目资料（当前学习项目范围）');
		expect(details.textContent).toContain('实际检索：检索 2 份资料 / 18 个段落');
		expect(details.textContent).toContain('预先传入模型的证据：3 段');
		expect(details.textContent).toContain('回答引用：1 段原文');

		fireEvent.click(toggle);
		expect(toggle.getAttribute('aria-expanded')).toBe('false');
		expect(screen.queryByTestId('mentor-activity-details')).toBeNull();
	});

	it('shows the selected-resource snapshot without naming unselected resources', () => {
		const prompt = userMessage({
			answerScope: 'selected',
			answerResourceIds: ['r-1', 'r-2'],
		});
		renderItem(
			assistantMessage({
				retrieval: retrieval({ scope: 'selected', searchedResources: 2, searchedParagraphs: 4 }),
			}),
			prompt,
		);

		const toggle = screen.getByTestId('mentor-activity-toggle');
		expect(toggle.textContent).toContain('已选资料（2 份）');
		fireEvent.click(toggle);
		expect(screen.getByTestId('mentor-activity-details').textContent).toContain(
			'已选资料 · 发送时选择 2 份',
		);
		expect(screen.queryByText(/未选/)).toBeNull();
	});

	it('shows the focused resource with its paragraph and page for a selection question', () => {
		const prompt = userMessage({
			answerScope: 'selected',
			answerResourceIds: ['r-1'],
			answerFocusResourceId: 'r-1',
			answerFocusParagraphId: 'p3',
		});
		renderItem(
			assistantMessage({
				retrieval: retrieval({
					scope: 'selected',
					searchedResources: 1,
					searchedParagraphs: 1,
					evidenceParagraphs: 1,
				}),
				citations: [
					{
						resourceId: 'r-1',
						paragraphId: 'p3',
						quote: '选段原文',
						sourceName: '线性代数.pdf',
						page: 12,
					},
				],
			}),
			prompt,
		);

		const toggle = screen.getByTestId('mentor-activity-toggle');
		expect(toggle.textContent).toContain('选段');
		fireEvent.click(toggle);
		expect(screen.getByTestId('mentor-activity-details').textContent).toContain(
			'线性代数.pdf · p3 · 第 12 页',
		);
	});

	it('marks partial coverage and unreadable resources in both summary and details', () => {
		renderItem(
			assistantMessage({
				retrieval: retrieval({
					partial: true,
					reasons: ['file_limit'],
					unreadable: [{ resourceId: 'r-9', reason: 'pdf_no_text' }],
					unavailableSelected: ['r-8'],
				}),
			}),
			userMessage({ answerScope: 'project' }),
		);

		const toggle = screen.getByTestId('mentor-activity-toggle');
		expect(toggle.textContent).toContain('部分覆盖');
		expect(toggle.textContent).toContain('1 份不可读');
		fireEvent.click(toggle);
		const details = screen.getByTestId('mentor-activity-details');
		expect(details.textContent).toContain('扫描件或没有文本层');
		expect(details.textContent).toContain('达到文件数量上限');
		expect(details.textContent).toContain('1 份已选资料');
	});

	it('shows a failure in the collapsed summary without raw provider details', () => {
		renderItem(
			assistantMessage({ status: 'failed', errorCode: 'provider_error' }),
			userMessage({ answerScope: 'project' }),
		);

		const toggle = screen.getByTestId('mentor-activity-toggle');
		expect(toggle.textContent).toContain('本轮失败');
		fireEvent.click(toggle);
		const details = screen.getByTestId('mentor-activity-details');
		expect(details.textContent).toContain('模型服务暂时不可用');
		expect(details.textContent).toContain('错误码：provider_error');
		expect(details.textContent).not.toContain('stack');
	});

	it('renders friendly tool names and safe summaries instead of raw JSON', () => {
		renderItem(
			assistantMessage({
				toolCalls: [
					{
						id: 'c-1',
						name: 'list_tasks',
						status: 'success',
						inputSummary: '{"limit":5}',
						resultSummary: '{"source":"tasks","items":[1,2],"truncated":false}',
						durationMs: 12,
					},
					{
						id: 'c-2',
						name: 'read_resource_excerpt',
						status: 'error',
						inputSummary: 'startParagraph=0, paragraphCount=2',
						resultSummary: '{"status":"unreadable","message":"这份资料暂时无法阅读。"}',
						durationMs: 8,
					},
				],
			}),
			userMessage({ answerScope: 'general' }),
		);

		const toggle = screen.getByTestId('mentor-activity-toggle');
		expect(toggle.textContent).toContain('工具 2 次');
		expect(toggle.textContent).toContain('工具失败');
		fireEvent.click(toggle);
		const details = screen.getByTestId('mentor-activity-details');
		expect(details.textContent).toContain('查看任务');
		expect(details.textContent).toContain('阅读资料原文');
		expect(details.textContent).toContain('成功');
		expect(details.textContent).toContain('失败');
		expect(details.textContent).toContain('耗时 12 ms');
		expect(details.textContent).toContain('耗时 8 ms');
		expect(details.textContent).toContain('有工具调用失败，请结合下方引用核对回答');
		expect(details.textContent).not.toContain('只基于仍然可用的结果');
		expect(details.textContent).toContain('输入：数量 5');
		expect(details.textContent).toContain('结果：2 项');
		expect(details.textContent).toContain('输入：起始段落 0 · 段落数 2');
		expect(details.textContent).toContain('结果：资料不可读');
		expect(details.textContent).not.toContain('这份资料暂时无法阅读');
		expect(details.textContent).not.toContain('{"');
		expect(details.textContent).not.toContain('startParagraph=');
	});

	it('does not claim a general chat had no resource reads when tools returned citations', () => {
		renderItem(
			assistantMessage({
				toolCalls: [
					{
						id: 'c-1',
						name: 'read_resource_excerpt',
						status: 'success',
						inputSummary: '{"resourceId":"r-1","startParagraph":0}',
						resultSummary: '{"citations":[1]}',
						durationMs: 5,
					},
				],
				citations: [
					{
						resourceId: 'r-1',
						paragraphId: 'p1',
						quote: '原文一',
						sourceName: '线性代数.pdf',
					},
				],
			}),
			userMessage({ answerScope: 'general' }),
		);

		fireEvent.click(screen.getByTestId('mentor-activity-toggle'));
		const details = screen.getByTestId('mentor-activity-details');
		expect(details.textContent).toContain(
			'实际检索：没有预检索；资料读取情况见工具调用和引用',
		);
		expect(details.textContent).toContain('预先传入模型的证据：无（普通对话不预先传入资料）');
		expect(details.textContent).toContain('工具实际返回的原文计入「回答引用」');
		expect(details.textContent).toContain('回答引用：1 段原文');
		expect(details.textContent).not.toContain('普通对话没有资料检索');
	});

	it('falls back safely when a tool summary is not a recognized whitelist shape', () => {
		renderItem(
			assistantMessage({
				toolCalls: [
					{
						id: 'c-1',
						name: 'read_resource_excerpt',
						status: 'success',
						inputSummary: 'secret raw tool input: /home/user/private.txt',
						resultSummary: 'raw tool result that must not be shown',
						durationMs: 1,
					},
				],
			}),
			userMessage({ answerScope: 'general' }),
		);

		fireEvent.click(screen.getByTestId('mentor-activity-toggle'));
		const details = screen.getByTestId('mentor-activity-details');
		expect(details.textContent).toContain('输入：已记录参数');
		expect(details.textContent).toContain('结果：已返回结果');
		expect(details.textContent).not.toContain('secret raw tool input');
		expect(details.textContent).not.toContain('raw tool result');
	});

	it('uses one disclosure and keeps each citation excerpt collapsed', () => {
		renderItem(
			assistantMessage({
				retrieval: retrieval(),
				citations: [
					{
						resourceId: 'r-1',
						paragraphId: 'p1',
						quote: '原文一',
						sourceName: '线性代数.pdf',
						page: 2,
					},
				],
			}),
			userMessage({ answerScope: 'project' }),
		);

		expect(screen.queryByTestId('mentor-citations')).toBeNull();
		expect(screen.queryByText(/本轮用到的原文/)).toBeNull();
		const activity = screen.getByTestId('mentor-activity-toggle');
		fireEvent.click(activity);
		expect(activity.getAttribute('aria-expanded')).toBe('true');
		expect(screen.getByTestId('mentor-activity-details')).toBeTruthy();
		expect(screen.getByTestId('mentor-citations')).toBeTruthy();
		expect(screen.queryByText(/本轮用到的原文/)).toBeNull();

		const citation = screen
			.getByTestId('mentor-citation')
			.querySelector('button[aria-expanded]') as HTMLButtonElement;
		expect(citation.getAttribute('aria-expanded')).toBe('false');
		expect(screen.queryByText('原文一')).toBeNull();
		fireEvent.click(citation);
		expect(citation.getAttribute('aria-expanded')).toBe('true');
		expect(screen.getByText('原文一')).toBeTruthy();
	});
});

describe('mentor suggestion block', () => {
	it('renders server-owned suggestions separately from model text', () => {
		renderItem(
			assistantMessage({
				content: '我已经帮你完成了任务。',
				suggestions: {
					asOf: '2026-12-07',
					dateBasis: 'client',
					status: 'ok',
					items: [
						{
							code: 'task_due',
							targetType: 'task',
							targetId: 't-1',
							title: '今天复习特征值',
							reason: '任务截止日期 2026-12-07，今天到期；当前状态 todo。',
							facts: {},
						},
					],
					truncated: false,
				},
			}),
		);

		const block = screen.getByTestId('mentor-suggestions');
		expect(block.textContent).toContain('下一步建议');
		expect(block.textContent).toContain('今天复习特征值');
		expect(block.textContent).toContain('今天到期');
		expect(screen.getByTestId('mentor-message').textContent).toContain('我已经帮你完成了任务。');
	});

	it('shows empty and failure states without inventing candidates', () => {
		renderItem(
			assistantMessage({
				suggestions: {
					asOf: '2026-12-07',
					dateBasis: 'server',
					status: 'empty',
					items: [],
					truncated: false,
					emptyReason: '当前项目没有可执行的建议。',
				},
			}),
		);
		expect(screen.getByTestId('mentor-suggestions').textContent).toContain(
			'当前项目没有可执行的建议。',
		);
		expect(screen.getByTestId('mentor-suggestions').textContent).toContain('服务器日期');
		cleanup();

		renderItem(
			assistantMessage({
				suggestions: {
					asOf: '2026-12-07',
					dateBasis: 'client',
					status: 'failed',
					items: [],
					truncated: false,
					emptyReason: '建议读取失败，请稍后重试。',
				},
			}),
		);
		expect(screen.getByTestId('mentor-suggestions').textContent).toContain(
			'建议读取失败，请稍后重试。',
		);
		expect(screen.queryByText('今天复习特征值')).toBeNull();
	});
});
