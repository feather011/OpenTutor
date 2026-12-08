import { RefreshCwIcon } from 'lucide-react';

import { Markdown } from '@/components/markdown';
import { MentorActivity } from '@/components/mentor/MentorActivity';
import { teachingRequestLabel } from '@/components/mentor/teaching-approach';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { MentorCitation, MentorMessage, MentorSuggestionBlock } from '@/domain/learning';

function messageBadge(status: MentorMessage['status']) {
	if (status === 'failed') return <Badge variant="destructive">失败</Badge>;
	if (status === 'interrupted') return <Badge variant="secondary">已中断</Badge>;
	if (status === 'streaming') return <Badge variant="secondary">生成中</Badge>;
	return null;
}

function SuggestionBlock({ block }: { block: MentorSuggestionBlock }) {
	const label = block.dateBasis === 'server' ? '（服务器日期）' : '';
	return (
		<section
			className="rounded-xl border border-border/70 bg-muted/30 p-3"
			data-testid="mentor-suggestions"
		>
			<div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-text-tertiary">
				<span className="font-medium text-foreground">下一步建议</span>
				<span>
					{block.asOf}
					{label}
				</span>
			</div>
			{block.status === 'failed' ? (
				<p className="text-sm text-destructive">
					{block.emptyReason ?? '建议读取失败，请稍后重试。'}
				</p>
			) : block.items.length === 0 ? (
				<p className="text-sm text-muted-foreground">
					{block.emptyReason ?? '当前没有可执行的下一步建议。'}
				</p>
			) : (
				<ol className="space-y-2 text-sm">
					{block.items.map((item) => (
						<li key={`${item.code}-${item.targetId}`}>
							<span className="font-medium">{item.title}</span>
							<span className="text-muted-foreground">：{item.reason}</span>
						</li>
					))}
				</ol>
			)}
			{block.truncated ? (
				<p className="mt-2 text-xs text-muted-foreground">还有更多候选未显示。</p>
			) : null}
		</section>
	);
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
	const requestLabel = message.role === 'user' ? teachingRequestLabel(message.teachingApproach) : null;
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
				{requestLabel ? (
					<Badge variant="outline" data-testid="mentor-teaching-request">
						{requestLabel}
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
			{message.role === 'assistant' && message.suggestions ? (
				<SuggestionBlock block={message.suggestions} />
			) : null}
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
