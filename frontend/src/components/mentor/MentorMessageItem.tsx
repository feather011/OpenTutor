import { RefreshCwIcon } from 'lucide-react';

import { Markdown } from '@/components/markdown';
import { MentorActivity } from '@/components/mentor/MentorActivity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { MentorCitation, MentorMessage } from '@/domain/learning';

function messageBadge(status: MentorMessage['status']) {
	if (status === 'failed') return <Badge variant="destructive">失败</Badge>;
	if (status === 'interrupted') return <Badge variant="secondary">已中断</Badge>;
	if (status === 'streaming') return <Badge variant="secondary">生成中</Badge>;
	return null;
}

/** One mentor message, shared by the full workspace and the reading panel. */
export function MentorMessageItem({
	message,
	prompt,
	focusResourceName,
	projectId,
	onCitationJump,
	onUseSelected,
	onRetry,
}: {
	message: MentorMessage;
	/** The user turn this answer belongs to, when it is available in the list. */
	prompt?: MentorMessage;
	/** The reading page already knows the focused resource title. */
	focusResourceName?: string;
	projectId: string | undefined;
	onCitationJump?: (citation: MentorCitation) => void;
	onUseSelected?: () => void;
	onRetry?: (messageId: string) => void;
}) {
	return (
		<div
			className={`flex min-w-0 flex-col gap-3 rounded-2xl border px-4 py-4 md:px-6 md:py-5 ${
				message.role === 'user'
					? 'ml-auto w-fit max-w-[min(88%,48rem)] border-[#dbe7dd] bg-[#eaf2ec] dark:border-emerald-900/70 dark:bg-emerald-950/35'
					: 'mr-auto w-full max-w-5xl border-border/70 bg-background shadow-sm'
			}`}
			data-testid="mentor-message"
		>
			<div className="flex items-center gap-2 text-xs text-text-tertiary">
				<span>{message.role === 'user' ? '你' : '导师'}</span>
				{message.answerScope && message.answerScope !== 'general' ? (
					<Badge variant="outline">
						{message.answerScope === 'project' ? '项目资料' : '已选资料'}
					</Badge>
				) : null}
				{messageBadge(message.status)}
			</div>
			{message.role === 'assistant' ? (
				<Markdown className="min-w-0 text-sm [overflow-wrap:anywhere]">
					{message.content}
				</Markdown>
			) : (
				<p className="min-w-0 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">
					{message.content}
				</p>
			)}
			<MentorActivity
				message={message}
				prompt={prompt}
				focusResourceName={focusResourceName}
				onUseSelected={onUseSelected}
				projectId={projectId}
				onCitationJump={onCitationJump}
			/>
			{message.role === 'assistant' && message.status === 'failed' && onRetry ? (
				<Button
					variant="outline"
					size="sm"
					className="w-fit"
					data-testid="mentor-retry-message"
					onClick={() => onRetry(message.id)}
				>
					<RefreshCwIcon /> 重试这条回答
				</Button>
			) : null}
		</div>
	);
}
