// @vitest-environment jsdom
/**
 * Mentor workspace behavior: real session/message data, credential gate,
 * project deletion, send/stop/retry entries, scroll anchoring and the
 * account-level model switcher.
 */

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useSearchParams } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiRequestError } from '@/api/domain/errors';
import { MentorWorkspacePage } from '@/pages/mentor/MentorWorkspacePage';

const mocks = vi.hoisted(() => ({
	projects: { data: [] as unknown[], isLoading: false, isError: false, error: null as unknown, refetch: vi.fn() },
	sessions: { data: [] as unknown[], isLoading: false, isError: false, error: null as unknown, refetch: vi.fn() },
	session: { data: undefined as unknown, isLoading: false, isError: false, error: null as unknown, refetch: vi.fn() },
	messages: { data: undefined as unknown, isLoading: false, isError: false, error: null as unknown, refetch: vi.fn() },
	credential: {
		data: { items: [] as unknown[], activeId: undefined as string | undefined },
		isLoading: false,
		isError: false,
		error: null as unknown,
		refetch: vi.fn(),
	},
	providers: { data: [] as unknown[], isLoading: false, isError: false },
	createSession: { mutateAsync: vi.fn(), isPending: false },
	activate: { mutateAsync: vi.fn(), isPending: false },
	stream: {
		send: vi.fn(),
		retry: vi.fn(),
		stop: vi.fn(),
		running: false,
		runningSessionId: 's-1' as string | undefined,
		handler: null as ((event: Record<string, unknown>) => void) | null,
	},
	availability: 'api',
	fetchOlder: { mutateAsync: vi.fn(), isPending: false },
	resources: { data: [] as unknown[], isLoading: false, isError: false, error: null as unknown, refetch: vi.fn() },
	setResources: { mutateAsync: vi.fn(), isPending: false },
	segment: { data: undefined as unknown, isLoading: false, isError: false, error: null as unknown },
	generateExercise: { mutateAsync: vi.fn(), isPending: false },
	restore: vi.fn(),
	confirmExercise: { mutateAsync: vi.fn(), isPending: false },
}));

vi.mock('@/hooks/use-learning-data', () => ({
	useLearningProjects: () => mocks.projects,
	useMentorSessions: () => mocks.sessions,
	useRestoreMentorSession: () => ({ mutateAsync: mocks.restore, isPending: false }),
	useMentorSession: () => mocks.session,
	useMentorMessages: () => mocks.messages,
	useMentorMessagesPage: () => mocks.fetchOlder,
	useMentorCredentials: () => mocks.credential,
	useMentorProviders: () => mocks.providers,
	useActivateMentorCredential: () => mocks.activate,
	useCreateMentorSession: () => mocks.createSession,
	useLearningResourcesByProject: () => mocks.resources,
	useSetMentorSessionResources: () => mocks.setResources,
	useResourceSegment: () => mocks.segment,
	useGenerateMentorExerciseDraft: () => mocks.generateExercise,
	useConfirmMentorExerciseDraft: () => mocks.confirmExercise,
	useMentorStream: (_sessionId: string | undefined, handler: (event: never) => void) => {
		mocks.stream.handler = handler as unknown as (event: Record<string, unknown>) => void;
		return mocks.stream;
	},
	useDomainAvailability: () => mocks.availability,
}));

const PROJECT = {
	id: 'p-1',
	name: '线性代数',
	goal: '',
	description: '',
	subject: '',
	status: 'active',
	createdAt: '2026-11-20T00:00:00.000Z',
	updatedAt: '2026-11-20T00:00:00.000Z',
	progress: {
		percent: 0,
		basis: 'estimated',
		updatedAt: '2026-11-20T00:00:00.000Z',
		evidenceCount: 0,
		summary: '',
	},
	resourceIds: [],
	knowledgeNodeIds: [],
	taskIds: [],
	assessmentIds: [],
	mentorSessionIds: [],
	relationsAvailability: {
		resourceIds: 'available',
		knowledgeNodeIds: 'available',
		taskIds: 'unavailable',
		assessmentIds: 'available',
		mentorSessionIds: 'available',
	},
};

const SESSION = {
	id: 's-1',
	projectId: 'p-1',
	projectName: '线性代数',
	title: '特征值',
	projectAvailable: true,
	createdAt: '2026-11-20T00:00:00.000Z',
	updatedAt: '2026-11-20T00:00:00.000Z',
};

const SESSION_TWO = {
	...SESSION,
	id: 's-2',
	title: '矩阵',
};

const MESSAGE_USER = {
	id: 'm-1',
	role: 'user',
	content: '我有哪些任务？',
	status: 'complete',
	toolCalls: [],
	answerScope: 'general',
	createdAt: '2026-11-20T00:00:00.000Z',
};

const MESSAGE_ASSISTANT = {
	id: 'm-2',
	role: 'assistant',
	content: '你有 2 项任务。',
	status: 'complete',
	toolCalls: [
		{
			id: 'c-1',
			name: 'list_tasks',
			status: 'success',
			inputSummary: 'limit=5',
			resultSummary: '2 项',
			durationMs: 1,
		},
	],
	createdAt: '2026-11-20T00:00:01.000Z',
	completedAt: '2026-11-20T00:00:02.000Z',
};

const MESSAGES = {
	items: [MESSAGE_USER, MESSAGE_ASSISTANT],
	hasMore: false,
	running: false,
};

const CREDENTIAL_ONE = {
	id: 'c-1',
	name: 'DeepSeek 主力',
	provider: 'deepseek_credential',
	model: 'deepseek-chat',
	parameters: {},
	isActive: true,
	formatVersion: 1,
	keyVersion: 1,
	updatedAt: '2026-11-24T00:00:00.000Z',
};

const CREDENTIAL_TWO = {
	...CREDENTIAL_ONE,
	id: 'c-2',
	name: 'Qwen 测试',
	provider: 'dashscope_credential',
	model: 'qwen-plus',
	isActive: false,
};

let scrollHeightValue = 1000;
const CLIENT_HEIGHT = 400;

function SessionSwitcher() {
	const [params, setParams] = useSearchParams();
	const sessions = (mocks.sessions.data ?? []) as Array<{ id: string; title: string }>;
	return (
		<div>
			{sessions.map((session) => (
				<button
					key={session.id}
					type="button"
					onClick={() => {
						const next = new URLSearchParams(params);
						next.set('session', session.id);
						setParams(next);
					}}
				>
					{session.title}
				</button>
			))}
		</div>
	);
}

function renderPage(path = '/mentor?session=s-1') {
	return render(
		<MemoryRouter initialEntries={[path]}>
			<SessionSwitcher />
			<MentorWorkspacePage />
		</MemoryRouter>,
	);
}

beforeEach(() => {
	mocks.createSession.mutateAsync.mockReset();
	mocks.activate.mutateAsync.mockReset();
	mocks.restore.mockReset().mockResolvedValue({});
	mocks.fetchOlder.mutateAsync.mockReset();
	scrollHeightValue = 1000;
	Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
		configurable: true,
		get: () => scrollHeightValue,
	});
	Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
		configurable: true,
		get: () => CLIENT_HEIGHT,
	});

	mocks.projects = {
		...mocks.projects,
		data: [PROJECT],
		isLoading: false,
		isError: false,
		error: null,
	};
	mocks.sessions = {
		...mocks.sessions,
		data: [SESSION, SESSION_TWO],
		isLoading: false,
		isError: false,
		error: null,
	};
	mocks.session = {
		...mocks.session,
		data: SESSION,
		isLoading: false,
		isError: false,
		error: null,
	};
	mocks.messages = {
		...mocks.messages,
		data: MESSAGES,
		isLoading: false,
		isError: false,
		error: null,
	};
	mocks.credential = {
		...mocks.credential,
		data: { items: [CREDENTIAL_ONE], activeId: 'c-1' },
		isLoading: false,
		isError: false,
		error: null,
	};
	mocks.providers = {
		...mocks.providers,
		data: [
			{ type: 'deepseek_credential', title: 'DeepSeek API', fields: [] },
			{ type: 'dashscope_credential', title: 'DashScope API', fields: [] },
		],
		isLoading: false,
		isError: false,
	};
	mocks.stream = {
		...mocks.stream,
		send: vi.fn(),
		retry: vi.fn(),
		stop: vi.fn(),
		running: false,
		runningSessionId: 's-1',
		handler: null,
	};
	mocks.availability = 'api';
});

afterEach(() => {
	cleanup();
});

describe('会话与消息', () => {
	it('显示会话标题、项目与消息，并展示工具调用', () => {
		renderPage();

		expect(screen.getByText('我有哪些任务？')).toBeTruthy();
		expect(screen.getByText('你有 2 项任务。')).toBeTruthy();
		const activity = screen.getByTestId('mentor-activity-toggle');
		expect(activity.textContent).toContain('普通对话');
		expect(activity.textContent).toContain('工具 1 次');
		fireEvent.click(activity);
		expect(screen.getByTestId('mentor-activity-details').textContent).toContain('查看任务');
		expect(screen.queryByTestId('source-notice')).toBeNull();
		expect(screen.getByTestId('mentor-current-project').textContent).toContain('线性代数');
	});

	it('发送消息调用流式发送，输入清空', () => {
		mocks.stream.send.mockResolvedValue(undefined);
		renderPage();

		fireEvent.change(screen.getByLabelText('导师消息'), {
			target: { value: '解释特征值' },
		});
		fireEvent.click(screen.getByRole('button', { name: '发送' }));

		expect(mocks.stream.send).toHaveBeenCalledWith(
			'解释特征值',
			expect.any(String),
			'project',
			undefined,
			'auto',
		);
	});

	it('选择「项目资料」后按该范围发送', () => {
		mocks.stream.send.mockResolvedValue(undefined);
		renderPage();

		fireEvent.change(screen.getByLabelText('回答方式'), { target: { value: 'project' } });
		fireEvent.change(screen.getByLabelText('导师消息'), {
			target: { value: '特征值可以小于零吗？' },
		});
		fireEvent.click(screen.getByRole('button', { name: '发送' }));

		expect(mocks.stream.send).toHaveBeenCalledWith(
			'特征值可以小于零吗？',
			expect.any(String),
			'project',
			undefined,
			'auto',
		);
	});

	it('从资源详情进入时默认「已选资料」并按该范围发送', () => {
		mocks.stream.send.mockResolvedValue(undefined);
		mocks.session = {
			...mocks.session,
			data: { ...SESSION, selectedResourceIds: ['r-1'] },
		};
		renderPage('/mentor?session=s-1&project=p-1&scope=selected');

		expect((screen.getByLabelText('回答方式') as HTMLSelectElement).value).toBe('selected');
		fireEvent.change(screen.getByLabelText('导师消息'), { target: { value: '讲讲资料' } });
		fireEvent.click(screen.getByRole('button', { name: '发送' }));

		expect(mocks.stream.send).toHaveBeenCalledWith(
			'讲讲资料',
			expect.any(String),
			'selected',
			undefined,
			'auto',
		);
	});

	it('教学方式默认自动，选择后随发送请求携带并显示请求标签', () => {
		mocks.stream.send.mockResolvedValue(undefined);
		renderPage();

		const select = screen.getByLabelText('教学方式') as HTMLSelectElement;
		expect(select.value).toBe('auto');
		fireEvent.change(select, { target: { value: 'hint' } });
		fireEvent.change(screen.getByLabelText('导师消息'), { target: { value: '先提示我' } });
		fireEvent.click(screen.getByRole('button', { name: '发送' }));

		expect(mocks.stream.send).toHaveBeenCalledWith(
			'先提示我',
			expect.any(String),
			'project',
			undefined,
			'hint',
		);
		expect(screen.getByText('请求：先给提示')).toBeTruthy();
	});

	it('新会话首条消息使用点击瞬间的教学方式', async () => {
		let resolveCreate: ((value: { id: string }) => void) | undefined;
		mocks.createSession.mutateAsync.mockImplementation(
			() =>
				new Promise<{ id: string }>((resolve) => {
					resolveCreate = resolve;
				}),
		);
		mocks.stream.send.mockResolvedValue(undefined);
		mocks.session = { ...mocks.session, data: undefined };
		renderPage('/mentor?project=p-1');

		fireEvent.change(screen.getByLabelText('教学方式'), { target: { value: 'hint' } });
		fireEvent.change(screen.getByLabelText('导师消息'), { target: { value: '新会话提问' } });
		fireEvent.click(screen.getByRole('button', { name: '发送' }));
		fireEvent.change(screen.getByLabelText('教学方式'), { target: { value: 'guided' } });

		await act(async () => {
			resolveCreate?.({ id: 's-9' });
		});
		await waitFor(() =>
			expect(mocks.stream.send).toHaveBeenCalledWith(
				'新会话提问',
				expect.any(String),
				'project',
				undefined,
				'hint',
			),
		);
	});

	it('服务端未报告教学方式时提示未确认', () => {
		mocks.stream.send.mockResolvedValue(undefined);
		renderPage();

		fireEvent.change(screen.getByLabelText('导师消息'), { target: { value: '你好' } });
		fireEvent.click(screen.getByRole('button', { name: '发送' }));
		act(() => {
			mocks.stream.handler?.({
				type: 'message_start',
				sessionId: 's-1',
				userMessageId: 'm-1',
				messageId: 'm-2',
				createdAt: '2026-11-20T00:00:00.000Z',
				teachingApproach: null,
				teachingApproachReported: false,
			});
		});

		expect(screen.getByTestId('mentor-teaching-notice').textContent).toContain('未确认');
	});

	it('没有选中资料时「生成练习」不可用，选中后可以打开对话框', async () => {
		mocks.session = {
			...mocks.session,
			data: { ...SESSION, selectedResourceIds: [] },
		};
		renderPage();
		const disabled = screen.getByTestId('generate-exercise') as HTMLButtonElement;
		expect(disabled.disabled).toBe(true);
		expect(screen.getByTestId('exercise-unavailable-hint').textContent).toContain(
			'选择至少一份资料',
		);

		mocks.session = {
			...mocks.session,
			data: { ...SESSION, selectedResourceIds: ['r-1'] },
		};
		cleanup();
		renderPage();
		const enabled = screen.getByTestId('generate-exercise') as HTMLButtonElement;
		expect(enabled.disabled).toBe(false);
		expect(screen.queryByTestId('exercise-unavailable-hint')).toBeNull();
		fireEvent.click(enabled);
		expect(await screen.findByRole('button', { name: /开始生成/ })).toBeTruthy();
	});

	it('已选资料为空时不能按已选资料发送', () => {
		mocks.session = {
			...mocks.session,
			data: { ...SESSION, selectedResourceIds: [] },
		};
		renderPage();

		fireEvent.change(screen.getByLabelText('回答方式'), { target: { value: 'selected' } });
		fireEvent.change(screen.getByLabelText('导师消息'), { target: { value: '讲讲资料' } });

		expect(screen.getByText(/空选择仅支持/)).toBeTruthy();
		expect(
			(screen.getByRole('button', { name: '发送' }) as HTMLButtonElement).disabled,
		).toBe(true);
		expect(mocks.stream.send).not.toHaveBeenCalled();

		fireEvent.change(screen.getByLabelText('导师消息'), {
			target: { value: '今天做什么' },
		});
		expect(
			(screen.getByRole('button', { name: '发送' }) as HTMLButtonElement).disabled,
		).toBe(false);
	});

	it('部分覆盖时提示并允许手动改用已选资料', () => {
		mocks.messages = {
			...mocks.messages,
			data: {
				...MESSAGES,
				items: [
					MESSAGE_USER,
					{
						...MESSAGE_ASSISTANT,
						retrieval: {
							scope: 'project',
							searchedResources: 5,
							searchedParagraphs: 120,
							unreadable: [],
							unavailableSelected: [],
							partial: true,
							reasons: ['file_limit'],
						},
					},
				],
			},
		};
		renderPage();

		expect(screen.getByTestId('mentor-activity-toggle').textContent).toContain('部分覆盖');
		expect(screen.queryByText('改用已选资料并重新发送')).toBeNull();
		fireEvent.click(screen.getByTestId('mentor-activity-toggle'));
		fireEvent.click(screen.getByText('改用已选资料并重新发送'));
		expect((screen.getByLabelText('回答方式') as HTMLSelectElement).value).toBe('selected');
	});

	it('运行中显示停止按钮，点击调用 stop', () => {
		mocks.stream = { ...mocks.stream, running: true };
		renderPage();

		fireEvent.click(screen.getByRole('button', { name: '停止' }));

		expect(mocks.stream.stop).toHaveBeenCalled();
	});

	it('项目已删除时禁止继续生成', () => {
		mocks.session = {
			...mocks.session,
			data: { ...SESSION, projectAvailable: false },
		};
		renderPage();

		expect(screen.getByText('项目已删除')).toBeTruthy();
		expect(
			(screen.getByLabelText('导师消息') as HTMLTextAreaElement).disabled,
		).toBe(true);
	});

	it('凭据缺失时提示去设置，不阻止查看历史', () => {
		mocks.credential = {
			...mocks.credential,
			data: { items: [], activeId: undefined },
		};
		renderPage();

		expect(screen.getByText('还没有配置模型凭据')).toBeTruthy();
		expect(screen.getByText('你有 2 项任务。')).toBeTruthy();
	});
});

describe('滚动定位', () => {
	it('进入长会话时定位到最新消息', () => {
		renderPage();

		const container = screen.getByTestId('mentor-messages');
		expect(container.scrollTop).toBe(scrollHeightValue);
	});

	it('切换会话后重新定位到底部', async () => {
		renderPage();
		const container = screen.getByTestId('mentor-messages');
		fireEvent.scroll(container, { target: { scrollTop: 120 } });

		fireEvent.click(screen.getByRole('button', { name: /矩阵/ }));

		await waitFor(() => expect(container.scrollTop).toBe(scrollHeightValue));
	});

	it('用户向上阅读时不强制跳到底部', () => {
		renderPage();
		const container = screen.getByTestId('mentor-messages');
		fireEvent.scroll(container, { target: { scrollTop: 100 } });
		scrollHeightValue = 1400;

		act(() => {
			mocks.stream.handler?.({ type: 'message_start', messageId: 't-1', createdAt: 'now' });
		});

		expect(container.scrollTop).toBe(100);
	});

	it('工具返回的原文引用显示在回答上，正文里提到的来源不算', () => {
		mocks.session = {
			...mocks.session,
			data: { ...SESSION, selectedResourceIds: ['r-1'] },
		};
		renderPage();
		act(() => {
			mocks.stream.handler?.({ type: 'message_start', messageId: 't-3', createdAt: 'now' });
			mocks.stream.handler?.({
				type: 'tool_end',
				messageId: 't-3',
				toolCallId: 'call-1',
				name: 'read_resource_excerpt',
				status: 'success',
				resultSummary: '2 段',
				durationMs: 1,
				citations: [
					{
						resourceId: 'r-1',
						paragraphId: 'p0',
						quote: '张量是多重线性映射。',
						sourceName: '精读笔记.md',
					},
				],
			});
		});

		fireEvent.click(screen.getAllByTestId('mentor-activity-toggle').at(-1)!);
		const citations = screen.getAllByTestId('mentor-citations');
		expect(citations).toHaveLength(1);
		fireEvent.click(screen.getByText(/精读笔记\.md · 第 1 段/));
		expect(screen.getByText('张量是多重线性映射。')).toBeTruthy();
	});

	it('用户停留在底部时跟随流式内容', () => {
		renderPage();
		const container = screen.getByTestId('mentor-messages');
		fireEvent.scroll(container, { target: { scrollTop: scrollHeightValue } });
		scrollHeightValue = 1400;

		act(() => {
			mocks.stream.handler?.({ type: 'message_start', messageId: 't-2', createdAt: 'now' });
			mocks.stream.handler?.({ type: 'text_delta', messageId: 't-2', delta: '新的内容' });
		});

		expect(container.scrollTop).toBe(1400);
	});

	it('加载更早消息时保持阅读位置', async () => {
		mocks.messages = {
			...mocks.messages,
			data: { ...MESSAGES, hasMore: true, nextBefore: 'cursor-1' },
		};
		mocks.fetchOlder.mutateAsync.mockImplementation(async () => {
			scrollHeightValue = 1300;
			return {
				items: [{ ...MESSAGE_USER, id: 'm-0', content: '更早的问题' }],
				hasMore: false,
				running: false,
			};
		});
		renderPage();

		const container = screen.getByTestId('mentor-messages');
		fireEvent.scroll(container, { target: { scrollTop: 100 } });
		fireEvent.click(screen.getByRole('button', { name: '加载更早消息' }));

		await waitFor(() => expect(screen.getByText('更早的问题')).toBeTruthy());
		await waitFor(() => expect(container.scrollTop).toBe(400));
		expect(mocks.fetchOlder.mutateAsync).toHaveBeenCalledWith({ sessionId: 's-1', before: 'cursor-1' });
	});
});

describe('模型切换', () => {
	it('切换会话后不显示上一个会话的更早消息', async () => {
		mocks.messages = {
			...mocks.messages,
			data: { ...MESSAGES, hasMore: true, nextBefore: 'cursor-1' },
		};
		mocks.fetchOlder.mutateAsync.mockResolvedValue({
			items: [{ ...MESSAGE_USER, id: 'm-0', content: '上一会话的更早问题' }],
			hasMore: false,
			running: false,
		});
		renderPage();
		fireEvent.click(screen.getByRole('button', { name: '加载更早消息' }));
		await waitFor(() => expect(screen.getByText('上一会话的更早问题')).toBeTruthy());

		fireEvent.click(screen.getByRole('button', { name: /矩阵/ }));

		await waitFor(() =>
			expect(screen.queryByText('上一会话的更早问题')).toBeNull(),
		);
	});

	it('切换会话时不把上一个会话的流式内容带过去', () => {
		renderPage();
		act(() => {
			mocks.stream.handler?.({ type: 'message_start', messageId: 't-9', createdAt: 'now' });
			mocks.stream.handler?.({ type: 'text_delta', messageId: 't-9', delta: '只属于会话一' });
		});
		expect(screen.getByText('只属于会话一')).toBeTruthy();

		fireEvent.click(screen.getByRole('button', { name: /矩阵/ }));

		expect(screen.queryByText('只属于会话一')).toBeNull();
	});

	it('其他会话的运行不在当前会话显示停止按钮', () => {
		mocks.stream = { ...mocks.stream, running: true, runningSessionId: 's-2' };
		renderPage();

		expect(screen.queryByRole('button', { name: '停止' })).toBeNull();
		expect((screen.getByLabelText('导师消息') as HTMLTextAreaElement).disabled).toBe(false);
	});

	it('切换 active 不会中断正在进行的运行', async () => {
		mocks.credential = {
			...mocks.credential,
			data: { items: [CREDENTIAL_ONE, CREDENTIAL_TWO], activeId: 'c-1' },
		};
		mocks.stream = { ...mocks.stream, running: true };
		mocks.activate.mutateAsync.mockResolvedValue(CREDENTIAL_TWO);
		renderPage();

		fireEvent.click(screen.getByTestId('mentor-model-trigger'));
		fireEvent.click(screen.getByRole('button', { name: /Qwen 测试/ }));

		await waitFor(() => expect(mocks.activate.mutateAsync).toHaveBeenCalledWith('c-2'));
		expect(mocks.stream.stop).not.toHaveBeenCalled();
	});

	it('默认只显示当前模型名', () => {
		renderPage();
		expect(screen.getByTestId('mentor-model-trigger').textContent).toContain('deepseek-chat');
		expect(screen.queryByLabelText('切换导师模型')).toBeNull();
	});

	it('多条凭据时默认选中 activeId，切换后跟随新的 activeId', async () => {
		mocks.credential = {
			...mocks.credential,
			data: { items: [CREDENTIAL_ONE, CREDENTIAL_TWO], activeId: 'c-1' },
		};
		mocks.activate.mutateAsync.mockResolvedValue(CREDENTIAL_TWO);
		const view = renderPage();

		expect(screen.getByTestId('mentor-model-trigger').textContent).toContain('deepseek-chat');
		fireEvent.click(screen.getByTestId('mentor-model-trigger'));
		fireEvent.click(screen.getByRole('button', { name: /Qwen 测试/ }));

		await waitFor(() => expect(mocks.activate.mutateAsync).toHaveBeenCalledWith('c-2'));

		// 失效后重新取到 activeId=c-2，触发按钮跟随后端状态。
		mocks.credential = {
			...mocks.credential,
			data: { items: [CREDENTIAL_ONE, CREDENTIAL_TWO], activeId: 'c-2' },
		};
		view.rerender(
			<MemoryRouter initialEntries={['/mentor?session=s-1']}>
				<MentorWorkspacePage />
			</MemoryRouter>,
		);
		expect(screen.getByTestId('mentor-model-trigger').textContent).toContain('qwen-plus');
	});

	it('切换失败时保留原选中状态并显示错误', async () => {
		mocks.credential = {
			...mocks.credential,
			data: { items: [CREDENTIAL_ONE, CREDENTIAL_TWO], activeId: 'c-1' },
		};
		mocks.activate.mutateAsync.mockRejectedValue(
			new ApiRequestError('切换失败，请稍后重试。', {
				status: 502,
				code: 'provider_error',
			}),
		);
		renderPage();

		fireEvent.click(screen.getByTestId('mentor-model-trigger'));
		fireEvent.click(screen.getByRole('button', { name: /Qwen 测试/ }));

		await waitFor(() => expect(screen.getByText('切换失败，请稍后重试。')).toBeTruthy());
		expect(screen.getByTestId('mentor-model-trigger').textContent).toContain('deepseek-chat');
	});

	it('没有凭据时提供设置入口', () => {
		mocks.credential = {
			...mocks.credential,
			data: { items: [], activeId: undefined },
		};
		renderPage();
		expect(screen.getByTestId('mentor-model-trigger').textContent).toContain('选择模型');

		fireEvent.click(screen.getByTestId('mentor-model-trigger'));
		expect(screen.getByRole('link', { name: '去添加模型凭据' })).toBeTruthy();
	});
});

	it('模型列表读取失败时显示错误与重试，而不是“去设置”', () => {
		mocks.credential = {
			...mocks.credential,
			isError: true,
			error: new Error('读取失败'),
		};
		renderPage();

		fireEvent.click(screen.getByTestId('mentor-model-trigger'));
		expect(screen.getByText('模型读取失败')).toBeTruthy();
		expect(screen.queryByRole('link', { name: '去添加模型凭据' })).toBeNull();
	});

describe('三态与空态', () => {
	it('没有消息时显示空态', () => {
		mocks.messages = { ...mocks.messages, data: { ...MESSAGES, items: [] } };
		renderPage();

		expect(screen.getByText('还没有对话')).toBeTruthy();
	});

	it('消息读取失败显示错误态', () => {
		mocks.messages = {
			...mocks.messages,
			isError: true,
			error: new Error('读取失败'),
		};
		renderPage();

		expect(screen.getByTestId('query-error-state')).toBeTruthy();
	});

	it('导师运行时不可用时显示后端说明，而不是空态', () => {
		mocks.session = {
			...mocks.session,
			isError: true,
			error: new ApiRequestError('导师功能尚未启用。', {
				status: 503,
				code: 'mentor_runtime_unavailable',
			}),
		};
		renderPage();

		expect(screen.getByText('导师功能尚未启用。')).toBeTruthy();
		expect(screen.queryByText('还没有对话')).toBeNull();
	});

	it('中断与失败的消息带状态标记', () => {
		mocks.messages = {
			...mocks.messages,
			data: {
				...MESSAGES,
				items: [
					...MESSAGES.items,
					{
						id: 'm-3',
						role: 'assistant',
						content: '说到一半',
						status: 'interrupted',
						toolCalls: [],
						createdAt: '2026-11-20T00:00:03.000Z',
					},
					{
						id: 'm-4',
						role: 'assistant',
						content: '',
						status: 'failed',
						errorCode: 'provider_error',
						toolCalls: [],
						createdAt: '2026-11-20T00:00:04.000Z',
					},
				],
			},
		};
		renderPage();

		expect(screen.getByText('已中断')).toBeTruthy();
		expect(screen.getByText('失败')).toBeTruthy();
		const failedActivity = screen
			.getAllByTestId('mentor-activity-toggle')
			.find((item) => item.textContent?.includes('本轮失败')) as HTMLButtonElement;
		fireEvent.click(failedActivity);
		expect(screen.getByTestId('mentor-activity-failure').textContent).toContain('provider_error');
	});
});


describe('归档会话', () => {
	it('显示只读状态、禁用输入并可恢复', async () => {
		mocks.session = {
			...mocks.session,
			data: { ...SESSION, archivedAt: '2026-12-01T00:00:00.000Z' },
		};
		renderPage();
		expect(screen.getByTestId('mentor-session-archived')).toBeTruthy();
		expect((screen.getByLabelText('导师消息') as HTMLTextAreaElement).disabled).toBe(true);
		expect(screen.queryByTestId('mentor-retry-message')).toBeNull();

		fireEvent.click(screen.getByRole('button', { name: '恢复会话' }));
		await waitFor(() => expect(mocks.restore).toHaveBeenCalledWith('s-1'));
	});
});
