import { SendIcon, SquareIcon } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { describeApiError } from '@/api/domain/learning';
import { MentorMessageItem } from '@/components/mentor/MentorMessageItem';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type { MentorCitation, MentorMessage, MentorStreamEvent } from '@/domain/learning';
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
	focus,
	onBeforeSend,
	onCitationJump,
	projectQuestionHref,
	disabled = false,
	composerTestId = 'reading-composer',
	sendTestId = 'reading-send',
}: {
	sessionId: string | undefined;
	projectId: string;
	focus?: { resourceId: string; paragraphId: string };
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
	const [localUser, setLocalUser] = useState<MentorMessage | null>(null);
	const [transient, setTransient] = useState<MentorMessage | null>(null);
	const [error, setError] = useState<string | null>(null);

	const handleEvent = useCallback((event: MentorStreamEvent) => {
		setError(null);
		if (event.type === 'message_start') {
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
		if (event.type === 'tool_end') {
			const added = event.citations ?? [];
			setTransient((current) => {
				if (!current || added.length === 0) return current;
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
		if (!content || !sessionId || stream.running || !canChat) return;
		setError(null);
		const now = new Date().toISOString();
		setLocalUser({
			id: `local-${Date.now()}`,
			role: 'user',
			content,
			status: 'complete',
			toolCalls: [],
			citations: [],
			answerScope: focus ? 'selected' : 'general',
			createdAt: now,
			completedAt: now,
		});
		setTransient(null);
		setDraft('');
		let sent = false;
		try {
			if (focus && onBeforeSend) await onBeforeSend();
			const clientMessageId =
				typeof crypto !== 'undefined' && 'randomUUID' in crypto
					? crypto.randomUUID()
					: String(Date.now());
			await stream.send(content, clientMessageId, focus ? 'selected' : 'general', focus);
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
					messages.map((message) => (
						<MentorMessageItem
							key={message.id}
							message={message}
							projectId={projectId}
							onCitationJump={onCitationJump}
							onRetry={message.id === lastFailedId ? retry : undefined}
						/>
					))
				)}
				{stream.running ? <p className="text-xs text-text-tertiary">导师正在回答…</p> : null}
				{error ? (
					<p role="alert" className="text-sm text-destructive">
						{error}
					</p>
				) : null}
			</div>
			{!focus && projectQuestionHref ? (
				<Link className="w-fit text-xs underline" to={projectQuestionHref}>
					没有想选的段落？直接问项目资料
				</Link>
			) : null}
			{focus ? (
				<div className="rounded-md border border-dashed p-2 text-xs">
					已选段落提问：{focus.paragraphId}
				</div>
			) : null}
			<Textarea
				data-testid={composerTestId}
				aria-label="导师消息"
				value={draft}
				onChange={(event) => setDraft(event.target.value)}
				placeholder={disabled ? '这份资料没有可提取的文本' : '问导师一个与所选段落有关的问题…'}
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
