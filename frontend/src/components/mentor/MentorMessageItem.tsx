import { RefreshCwIcon } from 'lucide-react';

import { Markdown } from '@/components/markdown';
import { MentorCitationList } from '@/components/mentor/MentorCitationList';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { MentorCitation, MentorMessage } from '@/domain/learning';

const RETRIEVAL_REASON_LABELS: Record<string, string> = {
	no_file: '没有原文件',
	unsupported_format: '格式暂不支持阅读',
	pdf_no_text: '扫描件或没有文本层',
	pdf_encrypted: 'PDF 已加密',
	pdf_invalid: 'PDF 无法解析',
	pdf_extraction_limited: '超出提取上限，部分页未读取',
	not_utf8: '不是 UTF-8 文本',
	binary_content: '不是普通文本',
	empty_text: '没有可阅读的文本',
	unavailable: '暂时无法读取',
};

function retrievalReason(reason: string): string {
	return RETRIEVAL_REASON_LABELS[reason] ?? '暂时无法读取';
}

function messageBadge(status: MentorMessage['status']) {
	if (status === 'failed') return <Badge variant="destructive">失败</Badge>;
	if (status === 'interrupted') return <Badge variant="secondary">已中断</Badge>;
	if (status === 'streaming') return <Badge variant="secondary">生成中</Badge>;
	return null;
}

/** One mentor message, shared by the full workspace and the reading panel. */
export function MentorMessageItem({
	message,
	projectId,
	onCitationJump,
	onUseSelected,
	onRetry,
}: {
	message: MentorMessage;
	projectId: string | undefined;
	onCitationJump?: (citation: MentorCitation) => void;
	onUseSelected?: () => void;
	onRetry?: (messageId: string) => void;
}) {
	return (
		<div
			className={`flex flex-col gap-1 rounded-lg p-3 ${
				message.role === 'user' ? 'bg-muted/60' : 'border'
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
				<Markdown className="text-sm">{message.content}</Markdown>
			) : (
				<p className="whitespace-pre-wrap text-sm">{message.content}</p>
			)}
			{message.role === 'assistant' && message.retrieval ? (
				<div className="flex flex-col gap-1 text-xs text-text-tertiary">
					{message.retrieval.partial ? (
						<p>
							本次只检索了 {message.retrieval.searchedResources} 份资料、
							{message.retrieval.searchedParagraphs} 个段落（覆盖部分）。
						</p>
					) : null}
					{message.retrieval.unreadable.length > 0 ? (
						<p className="text-destructive">
							有 {message.retrieval.unreadable.length} 份资料未能检索：
							{Array.from(
								new Set(message.retrieval.unreadable.map((item) => retrievalReason(item.reason))),
							).join('、')}
							。
						</p>
					) : null}
					{message.retrieval.unavailableSelected.length > 0 ? (
						<p className="text-destructive">
							有 {message.retrieval.unavailableSelected.length} 份已选资料已失效或被移出项目。
						</p>
					) : null}
					{onUseSelected &&
					(message.retrieval.partial || message.retrieval.searchedResources === 0) ? (
						<button type="button" className="self-start underline" onClick={onUseSelected}>
							改用已选资料并重新发送
						</button>
					) : null}
				</div>
			) : null}
			<MentorCitationList
				citations={message.citations ?? []}
				projectId={projectId}
				onJump={onCitationJump}
			/>
			{message.toolCalls.map((call) => (
				<details key={call.id} className="text-xs text-text-tertiary">
					<summary>
						工具：{call.name} · {call.status}
					</summary>
					<p>入参：{call.inputSummary || '—'}</p>
					<p>结果：{call.resultSummary || '—'}</p>
				</details>
			))}
			{message.errorCode ? (
				<p className="text-xs text-destructive">错误：{message.errorCode}</p>
			) : null}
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
