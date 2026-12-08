import { Loader2Icon, SendIcon, SparklesIcon, SquareIcon } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { toast } from 'sonner';

import { describeApiError } from '@/api/domain/learning';
import { QueryErrorState } from '@/components/common/QueryErrorState';
import { PageContainer } from '@/components/layout/PageContainer';
import { MentorExerciseDialog } from '@/components/mentor/MentorExerciseDialog';
import { MentorMessageItem } from '@/components/mentor/MentorMessageItem';
import { MentorSourcesPanel } from '@/components/mentor/MentorSourcesPanel';
import { TEACHING_APPROACH_OPTIONS } from '@/components/mentor/teaching-approach';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import type {
	MentorAnswerScope,
	MentorMessage,
	MentorStreamEvent,
	MentorTeachingApproach,
} from '@/domain/learning';
import {
	useActivateMentorCredential,
	useCreateMentorSession,
	useLearningProjects,
	useMentorCredentials,
	useMentorMessages,
	useMentorMessagesPage,
	useMentorProviders,
	useMentorSession,
	useMentorStream,
	useRestoreMentorSession,
} from '@/hooks/use-learning-data';

/** 资源详情显式选择 selected；新建项目会话默认搜索项目资料。 */
function readScope(value: string | null): MentorAnswerScope {
	if (value === 'project' || value === 'selected') return value;
	return value === null ? 'project' : 'general';
}

/** 距底部多少像素内仍视为"跟随最新消息"。 */
const STICK_THRESHOLD_PX = 64;

function messageOf(cause: unknown, fallback: string): string {
	return describeApiError(cause) ?? fallback;
}

let localMessageCounter = 0;

function nextLocalMessageId(): string {
	localMessageCounter += 1;
	return `local-${localMessageCounter}`;
}

function newClientMessageId(): string {
	return typeof crypto !== 'undefined' && 'randomUUID' in crypto
		? crypto.randomUUID()
		: `client-${nextLocalMessageId()}`;
}

const STUDY_SUGGESTION_ACTIONS = [
	'学什么',
	'学习什么',
	'该学',
	'复习什么',
	'复习哪',
	'学习安排',
	'学习计划',
	'今天做什么',
	'今天干什么',
	'今天学什么',
	'接下来学什么',
	'下一步学什么',
];
const PROOF_MARKERS = ['证明', '推导', '下一行', '上式', '这一步', '这段证明', '下一项'];
const COMPOSITE_MARKERS = ['解释', '什么是', '为什么', '怎么', '如何', '区别', '举例', '总结', '原文', '这段', '第'];

function isPureStudySuggestion(content: string): boolean {
	const text = content.toLocaleLowerCase();
	if (!STUDY_SUGGESTION_ACTIONS.some((action) => text.includes(action))) return false;
	if (PROOF_MARKERS.some((marker) => text.includes(marker))) return false;
	if (COMPOSITE_MARKERS.some((marker) => text.includes(marker))) return false;
	const clauses = text
		.replaceAll('然后', '，')
		.replaceAll('再', '，')
		.replaceAll('并且', '，')
		.split('，')
		.map((part) => part.trim())
		.filter(Boolean);
	if (clauses.length > 1) {
		const suggestionClauses = clauses.filter((part) =>
			STUDY_SUGGESTION_ACTIONS.some((action) => part.includes(action)),
		);
		if (clauses.some((part) => !suggestionClauses.includes(part))) return false;
	}
	return true;
}

export function MentorWorkspacePage() {
	const [searchParams, setSearchParams] = useSearchParams();
	const sessionId = searchParams.get('session') ?? undefined;
	const projectFilter = searchParams.get('project') ?? undefined;

	const projects = useLearningProjects();
	const session = useMentorSession(sessionId);
	const messagesQuery = useMentorMessages(sessionId);
	const credentials = useMentorCredentials();
	const providers = useMentorProviders();
	const fetchOlderPage = useMentorMessagesPage();
	const activateCredential = useActivateMentorCredential();
	const hasCredential = (credentials.data?.items.length ?? 0) > 0;
	const createSession = useCreateMentorSession();
	const restoreSession = useRestoreMentorSession();
	const archived = Boolean(session.data?.archivedAt);

	const [draft, setDraft] = useState('');
	const [newProjectId, setNewProjectId] = useState(projectFilter ?? '');
	const scopeParam = searchParams.get('scope');
	const [answerScope, setAnswerScope] = useState<MentorAnswerScope>(() => readScope(scopeParam));
	const [teachingApproach, setTeachingApproach] = useState<MentorTeachingApproach>('auto');
	const [teachingNotice, setTeachingNotice] = useState<string | null>(null);
	const [exerciseOpen, setExerciseOpen] = useState(false);
	const [transient, setTransient] = useState<{
		sessionId: string;
		message: MentorMessage;
	} | null>(null);
	const [localUser, setLocalUser] = useState<{
		sessionId: string;
		message: MentorMessage;
	} | null>(null);
	const [streamError, setStreamError] = useState<string | null>(null);
	const [switchError, setSwitchError] = useState<string | null>(null);
	const [olderPage, setOlderPage] = useState<{
		sessionId: string;
		items: MentorMessage[];
		cursor?: string;
	} | null>(null);
	const [loadingOlder, setLoadingOlder] = useState(false);
	const [initialScrollPending, setInitialScrollPending] = useState(true);
	const [scrollRestore, setScrollRestore] = useState<{
		sessionId: string;
		height: number;
		top: number;
	} | null>(null);
	const scrollRef = useRef<HTMLDivElement>(null);
	const contentRef = useRef<HTMLDivElement>(null);
	const stickToBottomRef = useRef(true);

	const handleEvent = useCallback(
		(event: MentorStreamEvent) => {
			if (!sessionId) return;
			setStreamError(null);
			if (event.type === 'message_start') {
				setTeachingNotice(
					event.teachingApproachReported
						? null
						: '服务端未确认教学方式，可能仍按默认方式回答。',
				);
				// 后端已落库用户消息：把本地乐观行改用真实 id，避免随后出现重复气泡。
				if (event.userMessageId) {
					setLocalUser((current) =>
						current && current.sessionId === sessionId
							? {
									...current,
									message: { ...current.message, id: event.userMessageId },
								}
							: current,
					);
				}
				setTransient({
					sessionId,
					message: {
						id: event.messageId,
						role: 'assistant',
						content: '',
						status: 'streaming',
						toolCalls: [],
						citations: [],
						createdAt: event.createdAt,
					},
				});
				return;
			}
			if (event.type === 'suggestions') {
				setTransient((current) =>
					current && current.sessionId === sessionId
						? {
								...current,
								message: {
									...current.message,
									suggestions: event.suggestions,
								},
							}
						: current,
				);
				return;
			}
			if (event.type === 'text_delta') {
				setTransient((current) =>
					current && current.sessionId === sessionId
						? {
								...current,
								message: {
									...current.message,
									content: current.message.content + event.delta,
								},
							}
						: current,
				);
				return;
			}
			if (event.type === 'tool_start') {
				setTransient((current) =>
					current && current.sessionId === sessionId
						? {
								...current,
								message: {
									...current.message,
									toolCalls: [
										...current.message.toolCalls.filter((call) => call.id !== event.toolCallId),
										{
											id: event.toolCallId,
											name: event.name,
											status: 'running',
											inputSummary: event.inputSummary,
											resultSummary: '',
											durationMs: 0,
										},
									],
								},
							}
						: current,
				);
				return;
			}
			if (event.type === 'tool_end') {
				setTransient((current) => {
					if (!current || current.sessionId !== sessionId) return current;
					// 引用只来自工具返回：模型正文里提到的来源不会进入这个列表。
					const existing = new Set(
						current.message.citations.map(
							(citation) => `${citation.resourceId}:${citation.paragraphId}`,
						),
					);
					const added = (event.citations ?? []).filter((citation) => {
						const key = `${citation.resourceId}:${citation.paragraphId}`;
						if (existing.has(key)) return false;
						existing.add(key);
						return true;
					});
					return {
						...current,
						message: {
							...current.message,
							citations: [...current.message.citations, ...added],
							toolCalls: current.message.toolCalls.map((call) =>
								call.id === event.toolCallId
									? {
											...call,
											status: event.status,
											resultSummary: event.resultSummary,
											durationMs: event.durationMs,
										}
									: call,
							),
						},
					};
				});
				return;
			}
			if (event.type === 'message_end') {
				setTransient((current) =>
					current && current.sessionId === sessionId
						? {
								...current,
								message: {
									...current.message,
									status: event.status,
									completedAt: event.completedAt,
								},
							}
						: current,
				);
				return;
			}
			if (event.type === 'error') {
				setStreamError(event.message);
				setTransient((current) =>
					current && current.sessionId === sessionId
						? { ...current, message: { ...current.message, status: 'failed' } }
						: current,
				);
			}
		},
		[sessionId],
	);

	const stream = useMentorStream(sessionId, handleEvent);
	// 运行属于启动它的会话：切换会话后不在新会话显示“正在回答”或停止按钮。
	const runHere = stream.running && stream.runningSessionId === sessionId;

	const messages = useMemo(() => {
		const persisted = messagesQuery.data?.items ?? [];
		const seen = new Set<string>();
		const merged: MentorMessage[] = [];
		const olderItems = olderPage && olderPage.sessionId === sessionId ? olderPage.items : [];
		for (const message of [
			...olderItems,
			...persisted,
			...(localUser && localUser.sessionId === sessionId ? [localUser.message] : []),
			...(transient && transient.sessionId === sessionId ? [transient.message] : []),
		]) {
			if (seen.has(message.id)) continue;
			seen.add(message.id);
			merged.push(message);
		}
		return merged;
	}, [localUser, messagesQuery.data, olderPage, sessionId, transient]);

	const lastMessage = messages.at(-1);
	const lastFailedId =
		lastMessage?.role === 'assistant' && lastMessage.status === 'failed' ? lastMessage.id : undefined;

	const scrollToBottom = useCallback(() => {
		const element = scrollRef.current;
		if (element) element.scrollTop = element.scrollHeight;
	}, []);

	// Content can grow after the first layout frame (fonts/wrapping). Keep the
	// bottom pinned for a couple of frames while the learner is following it.
	const settleBottom = useCallback(() => {
		if (!stickToBottomRef.current) return;
		scrollToBottom();
		window.requestAnimationFrame(() => {
			if (!stickToBottomRef.current) return;
			scrollToBottom();
			window.requestAnimationFrame(() => {
				if (stickToBottomRef.current) scrollToBottom();
			});
		});
	}, [scrollToBottom]);

	const handleScroll = useCallback(() => {
		const element = scrollRef.current;
		if (!element) return;
		stickToBottomRef.current =
			element.scrollHeight - element.scrollTop - element.clientHeight <= STICK_THRESHOLD_PX;
	}, []);

	// 从资源详情进入时 URL 带 scope=selected，首条消息即按该范围发送。
	useEffect(() => {
		setAnswerScope(readScope(scopeParam));
	}, [scopeParam]);

	// 切换会话：清空更早的分页、重新从底部开始。
	const lastSessionRef = useRef(sessionId);
	useEffect(() => {
		if (lastSessionRef.current === sessionId) return;
		lastSessionRef.current = sessionId;
		stickToBottomRef.current = true;
		setInitialScrollPending(true);
		setStreamError(null);
	}, [sessionId]);

	// 首次加载/切换会话：等消息渲染完成后再定位到底部。
	useLayoutEffect(() => {
		if (messagesQuery.isLoading) return;
		if (initialScrollPending && messages.length > 0) {
			stickToBottomRef.current = true;
			settleBottom();
			setInitialScrollPending(false);
		}
	}, [
		initialScrollPending,
		messages.length,
		messagesQuery.isLoading,
		scrollToBottom,
		settleBottom,
	]);

	// 流式追加或新消息：只有用户停留在底部时才跟随。
	useLayoutEffect(() => {
		if (initialScrollPending) return;
		if (stickToBottomRef.current) settleBottom();
	}, [messages, initialScrollPending, scrollToBottom, settleBottom]);

	useEffect(() => {
		const content = contentRef.current;
		const scroll = scrollRef.current;
		if (!content || !scroll || typeof ResizeObserver === 'undefined') return;
		const keepBottom = () => {
			if (!initialScrollPending && stickToBottomRef.current) settleBottom();
		};
		// Observe the viewport as well as the content: the sources panel and
		// header can mount after the first message render, shrinking the scroll
		// area without changing the content height.
		const resize = new ResizeObserver(keepBottom);
		resize.observe(content);
		resize.observe(scroll);
		const mutations =
			typeof MutationObserver === 'undefined' ? null : new MutationObserver(keepBottom);
		mutations?.observe(content, { subtree: true, childList: true, characterData: true });
		return () => {
			resize.disconnect();
			mutations?.disconnect();
		};
	}, [initialScrollPending, settleBottom]);

	const currentOlder = olderPage?.sessionId === sessionId ? olderPage : null;
	const nextOlderCursor = currentOlder ? currentOlder.cursor : messagesQuery.data?.nextBefore;

	const loadOlder = async () => {
		if (!sessionId || !nextOlderCursor || loadingOlder) return;
		const cursor = nextOlderCursor;
		const element = scrollRef.current;
		const previousHeight = element?.scrollHeight ?? 0;
		const previousTop = element?.scrollTop ?? 0;
		setLoadingOlder(true);
		try {
			const page = await fetchOlderPage.mutateAsync({ sessionId, before: cursor });
			setOlderPage({
				sessionId,
				items: [...page.items, ...(currentOlder?.items ?? [])],
				cursor: page.nextBefore,
			});
			// 渲染完成后按新增高度修正 scrollTop，保持原来的阅读位置。
			setScrollRestore({ sessionId, height: previousHeight, top: previousTop });
		} catch (cause) {
			setStreamError(messageOf(cause, '加载更早消息失败。'));
		} finally {
			setLoadingOlder(false);
		}
	};

	useLayoutEffect(() => {
		if (!scrollRestore || scrollRestore.sessionId !== sessionId) return;
		if (!olderPage || olderPage.sessionId !== sessionId) return;
		const target = scrollRef.current;
		if (target) {
			target.scrollTop = scrollRestore.top + (target.scrollHeight - scrollRestore.height);
		}
		setScrollRestore(null);
	}, [olderPage, scrollRestore, sessionId]);

	const canLoadOlder = Boolean(nextOlderCursor);

	const activeCredential =
		credentials.data?.items.find((item) => item.id === credentials.data?.activeId) ??
		credentials.data?.items.find((item) => item.isActive);
	const providerTitle = (type: string) =>
		providers.data?.find((provider) => provider.type === type)?.title ?? type;

	const switchCredential = async (credentialId: string) => {
		if (!credentialId || credentialId === activeCredential?.id) return;
		setSwitchError(null);
		try {
			await activateCredential.mutateAsync(credentialId);
		} catch (cause) {
			setSwitchError(messageOf(cause, '切换模型失败，请重试。'));
		}
	};

	const selectedProject = session.data?.projectId ?? projectFilter ?? newProjectId;
	const canChat = Boolean(sessionId ? session.data?.projectAvailable : selectedProject) && !archived;

	useEffect(() => {
		if (projectFilter) setNewProjectId(projectFilter);
	}, [projectFilter]);

	const selectedResourceIds = session.data?.selectedResourceIds ?? [];
	const scopeReady =
		answerScope !== 'selected' ||
		selectedResourceIds.length > 0 ||
		isPureStudySuggestion(draft);

	const pendingFirstMessage = useRef<{
		sessionId: string;
		content: string;
		answerScope: MentorAnswerScope;
		teachingApproach: MentorTeachingApproach;
		clientMessageId: string;
	} | null>(null);

	useEffect(() => {
		const pending = pendingFirstMessage.current;
		if (!pending || pending.sessionId !== sessionId) return;
		pendingFirstMessage.current = null;
		const now = new Date().toISOString();
		setLocalUser({
			sessionId,
			message: {
				id: nextLocalMessageId(),
				role: 'user',
				content: pending.content,
				status: 'complete',
				toolCalls: [],
				citations: [],
				answerScope: pending.answerScope,
				teachingApproach: pending.teachingApproach,
				createdAt: now,
				completedAt: now,
			},
		});
		void stream
			.send(
				pending.content,
				pending.clientMessageId,
				pending.answerScope,
				undefined,
				pending.teachingApproach,
			)
			.catch((cause) => {
				setStreamError(messageOf(cause, '发送失败，请重试。'));
				setLocalUser(null);
				setTransient(null);
				setDraft(pending.content);
			});
	}, [sessionId, stream]);

	const send = async () => {
		const content = draft.trim();
		const approach = teachingApproach;
		if (!content || stream.running) return;
		if (!scopeReady) {
			setStreamError('还没有选择资料：请先在「本轮资料」中选择，或改用「项目资料」。');
			return;
		}
		if (!sessionId) {
			if (!selectedProject) {
				setStreamError('请先选择一个学习项目。');
				return;
			}
			setStreamError(null);
			setTeachingNotice(null);
			setDraft('');
			try {
				const created = await createSession.mutateAsync({ projectId: selectedProject });
				const clientMessageId = newClientMessageId();
				pendingFirstMessage.current = {
					sessionId: created.id,
					content,
					answerScope,
					teachingApproach: approach,
					clientMessageId,
				};
				chooseSession(created.id);
			} catch (cause) {
				setDraft(content);
				setStreamError(messageOf(cause, '创建会话失败，请重试。'));
			}
			return;
		}
		setStreamError(null);
		setTeachingNotice(null);
		stickToBottomRef.current = true;
		const now = new Date().toISOString();
		setLocalUser({
			sessionId,
			message: {
				id: nextLocalMessageId(),
				role: 'user',
				content,
				status: 'complete',
				toolCalls: [],
				citations: [],
				answerScope,
				teachingApproach: approach,
				createdAt: now,
				completedAt: now,
			},
		});
		setTransient(null);
		setDraft('');
		let sent = false;
		try {
			const clientMessageId = newClientMessageId();
			await stream.send(content, clientMessageId, answerScope, undefined, approach);
			sent = true;
		} catch (cause) {
			setStreamError(messageOf(cause, '发送失败，请重试。'));
		} finally {
			// 成功后保留乐观行/流式卡片，等消息查询刷新后由 id 去重接替；
			// 失败且未落库时才清理。
			if (!sent) {
				setTransient(null);
				setLocalUser(null);
				setDraft(content);
			}
		}
	};

	const retryMessage = async (messageId: string) => {
		if (!sessionId) return;
		setStreamError(null);
		try {
			await stream.retry(messageId);
			setStreamError(null);
		} catch (cause) {
			setStreamError(messageOf(cause, '重试失败，请重试。'));
			setTransient(null);
		}
	};

	const chooseSession = (id: string) => {
		const params = new URLSearchParams(searchParams);
		params.set('session', id);
		setSearchParams(params);
	};

	if (sessionId && session.isError) {
		return (
			<PageContainer title="学习导师" description="项目导师会话">
				<QueryErrorState error={session.error} onRetry={() => void session.refetch()} />
			</PageContainer>
		);
	}

	return (
		<PageContainer className="bg-[#f5f6f4] dark:bg-background">
			<div className="flex min-h-0 flex-1 flex-col">
				<Card className="flex h-[calc(100svh-2.5rem)] min-h-[360px] flex-col overflow-hidden rounded-2xl border-border/70 bg-[#f5f6f4] shadow-sm dark:bg-background">
					<CardContent className="flex min-h-0 flex-1 flex-col gap-0 p-0">
						<header className="flex flex-wrap items-center justify-between gap-3 border-b bg-background px-5 py-3 md:px-7">
							<div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
								{session.data ? (
									<>
										<span
											className="max-w-[min(42vw,20rem)] truncate text-sm font-semibold text-foreground"
											title={session.data.projectName}
											data-testid="mentor-current-project"
										>
											{session.data.projectName}
										</span>
										<span className="text-text-tertiary">/</span>
										<span className="max-w-[min(42vw,28rem)] truncate text-sm text-text-secondary" title={session.data.title}>
											{session.data.title}
										</span>
									</>
								) : (
									<div data-testid="mentor-new-session" className="flex min-w-0 flex-wrap items-center gap-2">
										<label className="flex items-center gap-2">
											<span className="text-xs text-text-tertiary">项目</span>
											<select
												aria-label="选择项目"
												className="h-9 max-w-[min(70vw,24rem)] rounded-lg border bg-background px-3 text-sm"
												value={newProjectId}
												disabled={createSession.isPending}
												onChange={(event) => setNewProjectId(event.target.value)}
											>
												<option value="">选择学习项目</option>
												{(projects.data ?? []).map((project) => (
													<option key={project.id} value={project.id}>{project.name}</option>
												))}
											</select>
										</label>
										<span className="text-xs text-text-tertiary">发送第一条消息后创建会话</span>
									</div>
								)}
							</div>
							<div className="flex items-center gap-2">
								{sessionId ? (
									<Button
										variant="outline"
										size="sm"
										onClick={() => {
											const params = new URLSearchParams(searchParams);
											params.delete('session');
											if (selectedProject) params.set('project', selectedProject);
											setAnswerScope(readScope(params.get('scope')));
											setSearchParams(params);
										}}
									>
										新会话
									</Button>
								) : null}
							</div>
						</header>
						{archived ? (
							<Alert data-testid="mentor-session-archived">
								<AlertTitle>会话已归档</AlertTitle>
								<AlertDescription className="flex flex-wrap items-center gap-2">
									归档会话只读；恢复后才能继续发送、重试或修改资料。
									<Button
										size="sm"
										disabled={restoreSession.isPending}
										onClick={() => {
											if (!sessionId) return;
											void restoreSession
												.mutateAsync(sessionId)
												.then(() => toast.success('会话已恢复'))
												.catch((cause) =>
													toast.error(
														describeApiError(cause) ?? '恢复会话失败，请重试。',
													),
												);
										}}
									>
										恢复会话
									</Button>
								</AlertDescription>
							</Alert>
						) : null}
						{credentials.data && !hasCredential ? (
							<Alert>
								<AlertTitle>还没有配置模型凭据</AlertTitle>
								<AlertDescription>
									请先在 <Link to="/settings/mentor">导师模型设置</Link> 中配置凭据。
								</AlertDescription>
							</Alert>
						) : null}
						{session.data && !session.data.projectAvailable ? (
							<Alert variant="destructive">
								<AlertTitle>项目已删除</AlertTitle>
								<AlertDescription>历史消息仍可查看，但不能继续生成。</AlertDescription>
							</Alert>
						) : null}
						<div
							ref={scrollRef}
							onScroll={handleScroll}
							className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-[#f5f6f4] px-4 py-5 pr-3 dark:bg-background md:px-8"
							data-testid="mentor-messages"
							role="log"
							aria-live="polite"
						>
							<div ref={contentRef} className="mx-auto flex w-full max-w-5xl flex-col gap-5">
								{canLoadOlder ? (
									<Button
										variant="ghost"
										size="sm"
										className="self-center"
										onClick={() => void loadOlder()}
										disabled={loadingOlder}
									>
										{loadingOlder ? '加载中…' : '加载更早消息'}
									</Button>
								) : null}
								{messagesQuery.isLoading ? (
									<p className="text-sm text-text-tertiary">正在加载消息…</p>
								) : messagesQuery.isError ? (
									<QueryErrorState
										error={messagesQuery.error}
										onRetry={() => void messagesQuery.refetch()}
									/>
								) : messages.length === 0 ? (
									<Empty>
										<EmptyHeader>
											<EmptyTitle>还没有对话</EmptyTitle>
											<EmptyDescription>
												{sessionId
													? '问一个与当前项目有关的问题。'
													: '选择项目并发送第一条消息，开始新对话。'}
											</EmptyDescription>
										</EmptyHeader>
									</Empty>
								) : (
									messages.map((message, index) => {
										const previous = messages[index - 1];
										const prompt =
											message.role === 'assistant' && previous?.role === 'user'
												? previous
												: undefined;
										return (
											<MentorMessageItem
												key={message.id}
												message={message}
												prompt={prompt}
												projectId={session.data?.projectId}
												onUseSelected={() => setAnswerScope('selected')}
												onRetry={
													!archived && message.id === lastFailedId ? retryMessage : undefined
												}
											/>
										);
									})
								)}
								{runHere ? (
									<p className="flex items-center gap-2 text-xs text-text-tertiary">
										<Loader2Icon className="size-3 animate-spin" /> 导师正在回答…
									</p>
								) : null}
								{streamError ? <p className="text-sm text-destructive">{streamError}</p> : null}
							</div>
						</div>

						<div className="flex flex-col gap-3 border-t bg-background px-4 py-4 md:px-8">
							<div className="flex flex-wrap items-center justify-between gap-2">
								<div className="flex min-w-0 flex-wrap items-center gap-2">
									<span className="text-xs font-medium text-text-secondary">回答方式</span>
									<select
										aria-label="回答方式"
										data-testid="mentor-answer-scope"
										className="h-9 rounded-lg border bg-background px-3 text-sm"
										value={answerScope}
										onChange={(event) => setAnswerScope(event.target.value as MentorAnswerScope)}
									>
										<option value="general">不主动搜索</option>
										<option value="project">搜索项目资料</option>
										<option value="selected">只搜索已选资料</option>
									</select>
								</div>
								<div className="flex min-w-0 flex-wrap items-center gap-2">
									<span className="text-xs font-medium text-text-secondary">教学方式</span>
									<select
										aria-label="教学方式"
										data-testid="mentor-teaching-approach"
										title="影响之后发送的消息"
										className="h-9 rounded-lg border bg-background px-3 text-sm"
										value={teachingApproach}
										onChange={(event) =>
											setTeachingApproach(event.target.value as MentorTeachingApproach)
										}
									>
										{TEACHING_APPROACH_OPTIONS.map((option) => (
											<option key={option.value} value={option.value}>
												{option.label}
											</option>
										))}
									</select>
								</div>
								<div className="flex items-center gap-2">
									<Popover>
										<PopoverTrigger asChild>
											<Button
												variant="outline"
												size="sm"
												data-testid="mentor-model-trigger"
												disabled={credentials.isLoading}
											>
												{activeCredential?.model ?? '选择模型'}
											</Button>
										</PopoverTrigger>
										<PopoverContent align="end" className="w-80">
											<div className="flex flex-col gap-2">
												<p className="text-xs text-text-tertiary">
													账号级模型，影响之后发送的消息
												</p>
												{credentials.isError ? (
													<p className="text-xs text-destructive">模型读取失败</p>
												) : (credentials.data?.items ?? []).length === 0 ? (
													<Link className="text-sm underline" to="/settings/mentor">
														去添加模型凭据
													</Link>
												) : (
													(credentials.data?.items ?? []).map((item) => (
														<button
															key={item.id}
															type="button"
															className={`flex flex-col rounded-md p-2 text-left text-sm hover:bg-muted ${
																item.id === activeCredential?.id ? 'bg-muted' : ''
															}`}
															disabled={activateCredential.isPending}
															onClick={() => void switchCredential(item.id)}
														>
															<span className="font-medium">{item.name}</span>
															<span className="text-xs text-text-tertiary">
																{providerTitle(item.provider)} · {item.model}
															</span>
														</button>
													))
												)}
												<Link className="text-xs underline" to="/settings/mentor">
													管理模型配置
												</Link>
												{switchError ? (
													<p role="alert" className="text-xs text-destructive">
														{switchError}
													</p>
												) : null}
											</div>
										</PopoverContent>
									</Popover>
								</div>
							</div>
							<div className="flex flex-wrap items-center gap-2 text-xs">
								{answerScope === 'selected' && selectedResourceIds.length === 0 ? (
									<span className="text-destructive">
										还没有选择资料；空选择仅支持「今天做什么/接下来学什么」等学习建议。
									</span>
								) : null}
								{answerScope === 'general' ? (
									<span className="min-w-0 text-text-tertiary">不预先搜索正文；导师仍可按需读取项目学习数据和本轮已选原文。</span>
								) : null}
								{answerScope === 'project' ? (
									<span className="min-w-0 text-text-tertiary">每次发送前搜索当前项目中可读的资料正文。</span>
								) : null}
								{answerScope === 'selected' ? (
									<span className="min-w-0 text-text-tertiary">只搜索「本轮资料」中仍属于本项目的可读内容。</span>
								) : null}
							</div>
							{teachingNotice ? (
								<p
									role="status"
									data-testid="mentor-teaching-notice"
									className="text-xs text-amber-700 dark:text-amber-400"
								>
									{teachingNotice}
								</p>
							) : null}
							{session.data && !archived ? (
								<MentorSourcesPanel
									sessionId={session.data.id}
									projectId={session.data.projectId}
									selectedResourceIds={session.data.selectedResourceIds ?? []}
								/>
							) : null}
							<Textarea
								value={draft}
								onChange={(event) => setDraft(event.target.value)}
								placeholder={
									archived
										? '会话已归档，恢复后才能继续提问。'
										: canChat
											? '问导师一个关于当前项目的问题…'
											: '请先选择可用的项目会话'
								}
								disabled={!canChat || runHere}
								rows={3}
								aria-label="导师消息"
								className="min-h-20 rounded-xl border-border/80 bg-background px-4 py-3 text-sm shadow-none focus-visible:ring-1"
							/>
							<div className="flex items-center justify-between gap-2">
								<div className="flex flex-col gap-1">
									<div className="flex gap-2">
										<Button
											variant="outline"
											size="sm"
											data-testid="generate-exercise"
											title={
												selectedResourceIds.length === 0
													? '先在「本轮资料」中选择资料'
													: '根据选中的资料生成练习'
											}
											disabled={
												!canChat || stream.running || selectedResourceIds.length === 0
											}
											onClick={() => setExerciseOpen(true)}
										>
											<SparklesIcon /> 生成练习
										</Button>
									</div>
									{selectedResourceIds.length === 0 ? (
										<p
											data-testid="exercise-unavailable-hint"
											className="max-w-xs text-xs text-text-tertiary"
										>
											检查理解需要先在本轮资料中选择至少一份资料；选择后即可生成练习。
										</p>
									) : null}
								</div>
								<div className="flex gap-2">
									{runHere ? (
										<Button variant="outline" onClick={() => void stream.stop()}>
											<SquareIcon /> 停止
										</Button>
									) : null}
									<Button
										onClick={() => void send()}
										disabled={!canChat || stream.running || !draft.trim() || !scopeReady}
									>
										<SendIcon /> 发送
									</Button>
								</div>
							</div>
						</div>
					</CardContent>
				</Card>
			</div>
			{session.data ? (
				<MentorExerciseDialog
					open={exerciseOpen}
					onOpenChange={setExerciseOpen}
					sessionId={session.data.id}
					projectId={session.data.projectId}
				/>
			) : null}
		</PageContainer>
	);
}
