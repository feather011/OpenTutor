import { SendIcon, SquareIcon, XIcon } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { describeApiError } from '@/api/domain/learning';
import { MentorMessageItem } from '@/components/mentor/MentorMessageItem';
import { TEACHING_APPROACH_OPTIONS } from '@/components/mentor/teaching-approach';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type {
	MentorCitation,
	MentorMessage,
	MentorStreamEvent,
	MentorTeachingApproach,
} from '@/domain/learning';
import { useMentorMessages, useMentorSession, useMentorStream } from '@/hooks/use-learning-data';

/**
 * Compact mentor conversation for the reading page.
 *
 * It uses the same message/citation rendering and the same streaming hook as
 * the full mentor workspace; only the surrounding session/source chrome is
 * omitted so the conversation can sit beside the original text.
 */
export function ReadingMentorPanel({
	sessionId,
	projectId,
	resourceTitle,
	focus,
	focusSnippet,
	onClearFocus,
	onBeforeSend,
	onCitationJump,
	projectQuestionHref,
	disabled = false,
	composerTestId = 'reading-composer',
	sendTestId = 'reading-send',
}: {
	sessionId: string | undefined;
	projectId: string;
	resourceTitle: string;
	focus?: { resourceId: string; paragraphId: string };
	focusSnippet?: string;
	onClearFocus?: () => void;
	onBeforeSend?: () => Promise<void>;
	onCitationJump?: (citation: MentorCitation) => void;
	projectQuestionHref?: string;
	disabled?: boolean;
	composerTestId?: string;
	sendTestId?: string;
}) {
	const session = useMentorSession(sessionId);
	const messagesQuery = useMentorMessages(sessionId);
	const [draft, setDraft] = useState('');
	const [teachingApproach, setTeachingApproach] = useState<MentorTeachingApproach>('auto');
	const [teachingNotice, setTeachingNotice] = useState<string | null>(null);
	const [localUser, setLocalUser] = useState<MentorMessage | null>(null);
	const [transient, setTransient] = useState<MentorMessage | null>(null);
	const [error, setError] = useState<string | null>(null);

	const handleEvent = useCallback((event: MentorStreamEvent) => {
		setError(null);
		if (event.type === 'message_start') {
			setTeachingNotice(
				event.teachingApproachReported
					? null
					: '服务端未确认教学方式，可能仍按默认方式回答。',
			);
			setLocalUser((current) =>
				current && current.id.startsWith('local-')
					? { ...current, id: event.userMessageId }
					: current,
			);
			setTransient({
				id: event.messageId,
				role: 'assistant',
				content: '',
				status: 'streaming',
				toolCalls: [],
				citations: [],
				createdAt: event.createdAt,
			});
			return;
		}
		if (event.type === 'text_delta') {
			setTransient((current) =>
				current ? { ...current, content: current.content + event.delta } : current,
			);
			return;
		}
		if (event.type === 'tool_start') {
			setTransient((current) =>
				current
					? {
							...current,
							toolCalls: [
								...current.toolCalls.filter((call) => call.id !== event.toolCallId),
								{
									id: event.toolCallId,
									name: event.name,
									status: 'running',
									inputSummary: event.inputSummary,
									resultSummary: '',
									durationMs: 0,
								},
							],
						}
					: current,
			);
			return;
		}
		if (event.type === 'tool_end') {
			const added = event.citations ?? [];
			setTransient((current) => {
				if (!current) return current;
				const seen = new Set(
					current.citations.map((citation) => `${citation.resourceId}:${citation.paragraphId}`),
				);
				return {
					...current,
					citations: [
						...current.citations,
						...added.filter((citation) => {
							const key = `${citation.resourceId}:${citation.paragraphId}`;
							if (seen.has(key)) return false;
							seen.add(key);
							return true;
						}),
					],
					toolCalls: current.toolCalls.map((call) =>
						call.id === event.toolCallId
							? {
									...call,
									status: event.status,
									resultSummary: event.resultSummary,
									durationMs: event.durationMs,
								}
							: call,
					),
				};
			});
			return;
		}
		if (event.type === 'message_end') {
			setTransient((current) =>
				current ? { ...current, status: event.status, completedAt: event.completedAt } : current,
			);
			return;
		}
		if (event.type === 'error') {
			setError(event.message);
			setTransient((current) => (current ? { ...current, status: 'failed' } : current));
		}
	}, []);

	const stream = useMentorStream(sessionId, handleEvent);

	const messages = useMemo(() => {
		const persisted = messagesQuery.data?.items ?? [];
		const seen = new Set<string>();
		const merged: MentorMessage[] = [];
		for (const message of [
			...persisted,
			...(localUser ? [localUser] : []),
			...(transient ? [transient] : []),
		]) {
			if (seen.has(message.id)) continue;
			seen.add(message.id);
			merged.push(message);
		}
		return merged;
	}, [localUser, messagesQuery.data, transient]);

	const lastMessage = messages.at(-1);
	const lastFailedId =
		lastMessage?.role === 'assistant' && lastMessage.status === 'failed' ? lastMessage.id : undefined;
	const canChat = Boolean(sessionId && session.data?.projectAvailable) && !disabled;

	const send = async () => {
		const content = draft.trim();
		const approach = teachingApproach;
		if (!content || !sessionId || stream.running || !canChat) return;
		setError(null);
		setTeachingNotice(null);
		const now = new Date().toISOString();
		setLocalUser({
			id: `local-${Date.now()}`,
			role: 'user',
			content,
			status: 'complete',
			toolCalls: [],
			citations: [],
			answerScope: focus ? 'selected' : 'general',
			teachingApproach: approach,
			answerFocusResourceId: focus?.resourceId,
			answerFocusParagraphId: focus?.paragraphId,
			createdAt: now,
			completedAt: now,
		});
		setTransient(null);
		setDraft('');
		let sent = false;
		try {
			// 阅读页的当前资料要在本轮读取前加入会话选择；选段和普通提问都适用。
			if (onBeforeSend) await onBeforeSend();
			const clientMessageId =
				typeof crypto !== 'undefined' && 'randomUUID' in crypto
					? crypto.randomUUID()
					: String(Date.now());
			await stream.send(
				content,
				clientMessageId,
				focus ? 'selected' : 'general',
				focus,
				approach,
			);
			sent = true;
		} catch (cause) {
			setError(describeApiError(cause) ?? '发送失败，请重试。');
		} finally {
			if (!sent) {
				setTransient(null);
				setLocalUser(null);
				setDraft(content);
			}
		}
	};

	const retry = async (messageId: string) => {
		setError(null);
		try {
			await stream.retry(messageId);
		} catch (cause) {
			setError(describeApiError(cause) ?? '重试失败，请重试。');
		}
	};

	return (
		<div className="flex h-full min-h-0 flex-col gap-3" data-testid="reading-mentor-panel">
			<div
				className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1"
				role="log"
				aria-live="polite"
			>
				{messagesQuery.isLoading ? (
					<p className="text-sm text-text-tertiary">正在加载导师消息…</p>
				) : messages.length === 0 ? (
					<p className="text-sm text-text-tertiary">选中原文中的一段，然后向导师提问。</p>
				) : (
					messages.map((message, index) => {
						const previous = messages[index - 1];
						const prompt =
							message.role === 'assistant' && previous?.role === 'user' ? previous : undefined;
						return (
							<MentorMessageItem
								key={message.id}
								message={message}
								prompt={prompt}
								projectId={projectId}
								focusResourceName={
									prompt?.answerFocusResourceId ? resourceTitle : undefined
								}
								onCitationJump={onCitationJump}
								onRetry={message.id === lastFailedId ? retry : undefined}
							/>
						);
					})
				)}
				{stream.running ? <p className="text-xs text-text-tertiary">导师正在回答…</p> : null}
				{error ? (
					<p role="alert" className="text-sm text-destructive">
						{error}
					</p>
				) : null}
			</div>
			<p className="truncate text-xs text-text-tertiary" title={resourceTitle}>
				当前阅读资料：{resourceTitle}（提问时加入本轮可读资料）
			</p>
			{!focus && projectQuestionHref ? (
				<Link className="w-fit text-xs underline" to={projectQuestionHref}>
					没有想选的段落？直接问项目资料
				</Link>
			) : null}
			{focus ? (
				<div
					className="rounded-md border border-dashed bg-muted/30 p-2 text-xs"
					data-testid="reading-focus-context"
				>
					<div className="flex items-center justify-between gap-2">
						<span className="font-medium">引用选文 · {focus.paragraphId}</span>
						{onClearFocus ? (
							<button
								type="button"
								aria-label="移除选文上下文"
								className="rounded p-1 hover:bg-background"
								onClick={onClearFocus}
							>
								<XIcon className="size-3" />
							</button>
						) : null}
					</div>
					{focusSnippet ? (
						<blockquote
							className="mt-1 max-h-16 overflow-hidden whitespace-pre-wrap break-words text-text-secondary"
							title={focusSnippet}
						>
							{focusSnippet}
						</blockquote>
					) : null}
				</div>
			) : null}
			<div className="flex flex-wrap items-center gap-2">
				<span className="text-xs font-medium text-text-secondary">教学方式</span>
				<select
					aria-label="教学方式"
					data-testid="reading-teaching-approach"
					title="影响之后发送的消息"
					className="h-8 rounded-md border bg-background px-2 text-xs"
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
			{teachingNotice ? (
				<p
					role="status"
					data-testid="reading-teaching-notice"
					className="text-xs text-amber-700 dark:text-amber-400"
				>
					{teachingNotice}
				</p>
			) : null}
			<Textarea
				data-testid={composerTestId}
				aria-label="导师消息"
				value={draft}
				onChange={(event) => setDraft(event.target.value)}
				placeholder={
					disabled
						? '这份资料没有可提取的文本'
						: focus
							? '问导师一个关于这段选文的问题…'
							: '问导师一个与当前阅读资料有关的问题…'
				}
				disabled={!canChat || stream.running}
				rows={3}
			/>
			<div className="flex items-center justify-between gap-2">
				<div className="flex gap-2">
					{stream.running ? (
						<Button variant="outline" size="sm" onClick={() => void stream.stop()}>
							<SquareIcon /> 停止
						</Button>
					) : null}
					<Button
						data-testid={sendTestId}
						size="sm"
						onClick={() => void send()}
						disabled={!canChat || stream.running || !draft.trim()}
					>
						<SendIcon /> 发送
					</Button>
				</div>
			</div>
		</div>
	);
}
