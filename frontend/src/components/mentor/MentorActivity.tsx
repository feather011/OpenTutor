import { ChevronDownIcon } from 'lucide-react';
import { useId, useState } from 'react';

import { MentorCitationList } from '@/components/mentor/MentorCitationList';
import { Badge } from '@/components/ui/badge';
import type {
	MentorAnswerScope,
	MentorCitation,
	MentorMessage,
	MentorRetrieval,
	MentorToolCall,
} from '@/domain/learning';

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
	paragraph_limit: '达到段落上限',
	file_limit: '达到文件数量上限',
	byte_limit: '达到文本大小上限',
	extractor_limit: '提取结果被截断',
};

const TOOL_LABELS: Record<string, string> = {
	list_tasks: '查看任务',
	get_task: '查看任务详情',
	list_knowledge_nodes: '查看知识点',
	get_knowledge_node: '查看知识点详情',
	get_mastery: '查看掌握度',
	list_assessments: '查看评估',
	read_resource_excerpt: '阅读资料原文',
};

const TOOL_STATUS_LABELS: Record<string, string> = {
	running: '运行中',
	success: '成功',
	error: '失败',
	failed: '失败',
	interrupted: '已中断',
	canceled: '已取消',
};

const ERROR_LABELS: Record<string, string> = {
	provider_error: '模型服务暂时不可用',
	run_stale: '本轮运行已失效',
	mentor_runtime_unavailable: '导师运行时暂不可用',
};

const SCOPE_LABELS: Record<MentorAnswerScope, string> = {
	general: '普通对话',
	project: '项目资料',
	selected: '已选资料',
};

const INPUT_LABELS: Record<string, string> = {
	resourceId: '资料',
	startParagraph: '起始段落',
	paragraphCount: '段落数',
	limit: '数量',
	status: '状态',
	taskId: '任务',
	nodeId: '知识点',
	chapterId: '章节',
	assessmentId: '评估',
	query: '查询',
};

const RESULT_STATUS_LABELS: Record<string, string> = {
	success: '成功',
	not_found: '未找到',
	invalid_input: '输入无效',
	unreadable: '资料不可读',
};

function reasonLabel(reason: string): string {
	return RETRIEVAL_REASON_LABELS[reason] ?? '暂时无法读取';
}

function toolLabel(name: string): string {
	return TOOL_LABELS[name] ?? '学习数据工具';
}

function toolStatusLabel(status: string): string {
	return TOOL_STATUS_LABELS[status.toLowerCase()] ?? '已结束';
}

function toolFailed(call: MentorToolCall): boolean {
	return ['error', 'failed'].includes(call.status.toLowerCase());
}

function durationLabel(durationMs: number): string {
	if (!Number.isFinite(durationMs) || durationMs <= 0) return '';
	return durationMs >= 1000 ? `${(durationMs / 1000).toFixed(1)} 秒` : `${durationMs} ms`;
}

function shortId(value: string): string {
	return value.length > 10 ? `${value.slice(0, 8)}…` : value;
}

function truncate(value: string, max = 80): string {
	const text = value.trim().replace(/\s+/g, ' ');
	return text.length > max ? `${text.slice(0, max)}…` : text;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function scalar(value: unknown): string | undefined {
	if (typeof value === 'string') return value.trim() || undefined;
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	return undefined;
}

function parseJsonSummary(summary: string): unknown {
	const text = summary.trim();
	if (!(text.startsWith('{') || text.startsWith('['))) return undefined;
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

/** Turn a persisted tool input summary into a short, non-JSON description. */
function describeToolInput(summary: string): string {
	const text = summary.trim();
	if (!text) return '';
	const parsed = parseJsonSummary(text);
	if (isRecord(parsed)) {
		const parts: string[] = [];
		for (const [key, value] of Object.entries(parsed)) {
			const label = INPUT_LABELS[key];
			const shown = scalar(value);
			if (!label || !shown) continue;
			parts.push(`${label} ${truncate(shown, 40)}`);
		}
		return parts.length > 0 ? parts.join(' · ') : '已记录参数';
	}
	if (parsed !== undefined) return '已记录参数';
	const pairs = text
		.split(/[,;]\s*/)
		.map((part) => part.trim())
		.filter(Boolean)
		.map((part) => {
			const match = /^([A-Za-z][\w]*)=(.*)$/.exec(part);
			if (!match) return undefined;
			const label = INPUT_LABELS[match[1]];
			return label && match[2].trim() ? `${label} ${truncate(match[2], 40)}` : undefined;
		})
		.filter((part): part is string => Boolean(part));
	if (pairs.length > 0) return pairs.join(' · ');
	return '已记录参数';
}

/** Turn a persisted tool result summary into counts and stable outcomes, never raw JSON. */
function describeToolResult(summary: string): string {
	const text = summary.trim();
	if (!text) return '';
	const parsed = parseJsonSummary(text);
	if (!isRecord(parsed)) return '已返回结果';

	const parts: string[] = [];
	const status = scalar(parsed.status);
	if (status) parts.push(RESULT_STATUS_LABELS[status] ?? '已返回结果');
	if (Array.isArray(parsed.items)) parts.push(`${parsed.items.length} 项`);
	if (Array.isArray(parsed.citations)) parts.push(`${parsed.citations.length} 段原文`);
	if (Array.isArray(parsed.unreadable)) parts.push(`${parsed.unreadable.length} 份不可读`);
	if (Array.isArray(parsed.unavailableSelected)) {
		parts.push(`${parsed.unavailableSelected.length} 份已失效`);
	}
	if (parsed.truncated === true) parts.push('结果已截断');
	return parts.length > 0 ? parts.join(' · ') : '已返回结果';
}

function hasToolFailure(toolCalls: MentorToolCall[]): boolean {
	return toolCalls.some(toolFailed);
}

function candidateLabel(
	scope: MentorAnswerScope | undefined,
	focus: { resourceId?: string; paragraphId?: string } | undefined,
	selectedCount: number | undefined,
	focusResourceName: string | undefined,
	focusPage: number | undefined,
): string {
	if (focus?.resourceId && focus.paragraphId) {
		const name = focusResourceName || `资料 ${shortId(focus.resourceId)}`;
		const page = focusPage === undefined ? '' : ` · 第 ${focusPage} 页`;
		return `${name} · ${focus.paragraphId}${page}`;
	}
	if (!scope) return '这条消息没有记录回答范围';
	if (scope === 'general') return '普通对话（未限定资料）';
	if (scope === 'selected') {
		return selectedCount === undefined
			? '已选资料（发送时的选择未记录）'
			: `已选资料 · 发送时选择 ${selectedCount} 份`;
	}
	return '项目资料（当前学习项目范围）';
}

function retrievalSummary(retrieval: MentorRetrieval): string {
	return `检索 ${retrieval.searchedResources} 份资料 / ${retrieval.searchedParagraphs} 个段落`;
}

function CollapsedSummary({
	scope,
	focus,
	selectedCount,
	retrieval,
	toolCalls,
	citationCount,
	failed,
}: {
	scope: MentorAnswerScope | undefined;
	focus: { resourceId?: string; paragraphId?: string } | undefined;
	selectedCount: number | undefined;
	retrieval: MentorRetrieval | undefined;
	toolCalls: MentorToolCall[];
	citationCount: number;
	failed: boolean;
}) {
	const scopeText = focus?.resourceId
		? '选段'
		: scope
			? scope === 'selected' && selectedCount !== undefined
				? `已选资料（${selectedCount} 份）`
				: SCOPE_LABELS[scope]
			: '范围未记录';
	const parts = [scopeText];
	if (retrieval) {
		parts.push(focus?.resourceId ? '选段证据 1 段' : retrievalSummary(retrieval));
		if (retrieval.partial) parts.push('部分覆盖');
		if (retrieval.unreadable.length > 0) parts.push(`${retrieval.unreadable.length} 份不可读`);
		if (retrieval.unavailableSelected.length > 0) {
			parts.push(`${retrieval.unavailableSelected.length} 份已失效`);
		}
	}
	if (toolCalls.length > 0) {
		parts.push(`工具 ${toolCalls.length} 次`);
		if (hasToolFailure(toolCalls)) parts.push('工具失败');
	}
	if (citationCount > 0) parts.push(`引用 ${citationCount} 段`);
	if (failed) parts.push('本轮失败');
	return (
		<span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5 [overflow-wrap:anywhere]">
			<span className="font-medium text-text-secondary">本轮依据</span>
			{parts.map((part, index) => (
				<span key={`${part}-${index}`} className={part.includes('失败') ? 'text-destructive' : ''}>
					{index === 0 ? '' : '· '}
					{part}
				</span>
			))}
		</span>
	);
}

function ToolActivity({ call }: { call: MentorToolCall }) {
	const status = toolStatusLabel(call.status);
	const failed = toolFailed(call);
	const input = describeToolInput(call.inputSummary);
	const result = describeToolResult(call.resultSummary);
	const duration = durationLabel(call.durationMs);
	return (
		<li
			className="flex min-w-0 flex-col gap-1 rounded-md border border-border/70 bg-background/60 p-2"
			data-testid="mentor-activity-tool"
		>
			<div className="flex min-w-0 flex-wrap items-center gap-2">
				<span className="font-medium text-foreground">{toolLabel(call.name)}</span>
				<Badge variant={failed ? 'destructive' : 'secondary'}>{status}</Badge>
				{duration ? <span>耗时 {duration}</span> : null}
			</div>
			{input ? <p className="min-w-0 break-words">输入：{input}</p> : null}
			{result ? <p className="min-w-0 break-words">结果：{result}</p> : null}
		</li>
	);
}

/**
 * One answer's collapsed activity summary.
 *
 * It only reports facts persisted on the turn: the answer scope, retrieval
 * coverage, tool calls and verified citations. It never guesses a search that
 * was not recorded, and it never prints raw tool JSON or provider errors.
 */
export function MentorActivity({
	message,
	prompt,
	focusResourceName,
	onUseSelected,
	projectId,
	onCitationJump,
}: {
	message: MentorMessage;
	prompt?: MentorMessage;
	/** The reading page already knows the focused resource title. */
	focusResourceName?: string;
	onUseSelected?: () => void;
	projectId: string | undefined;
	onCitationJump?: (citation: MentorCitation) => void;
}) {
	const [open, setOpen] = useState(false);
	const panelId = useId();

	if (message.role !== 'assistant') return null;

	const retrieval = message.retrieval;
	const toolCalls = message.toolCalls ?? [];
	const citations = message.citations ?? [];
	const scope = retrieval?.scope ?? prompt?.answerScope;
	const focusResourceId = prompt?.answerFocusResourceId;
	const focusParagraphId = prompt?.answerFocusParagraphId;
	const focus =
		focusResourceId && focusParagraphId
			? { resourceId: focusResourceId, paragraphId: focusParagraphId }
			: undefined;
	const focusCitation = focus
		? citations.find(
				(citation) =>
					citation.resourceId === focus.resourceId &&
					citation.paragraphId === focus.paragraphId,
			)
		: undefined;
	const selectedCount = prompt?.answerResourceIds?.length;
	const failed = message.status === 'failed' || Boolean(message.errorCode);
	const toolFailure = hasToolFailure(toolCalls);

	if (
		!retrieval &&
		toolCalls.length === 0 &&
		citations.length === 0 &&
		!failed &&
		!toolFailure
	) {
		return null;
	}

	const showUseSelected =
		onUseSelected &&
		Boolean(retrieval) &&
		(Boolean(retrieval?.partial) || retrieval?.searchedResources === 0);

	return (
		<div className="flex min-w-0 flex-col gap-1.5" data-testid="mentor-activity">
			<button
				type="button"
				aria-expanded={open}
				aria-controls={panelId}
				className="flex w-full min-w-0 items-center gap-2 rounded-xl border border-border/70 bg-muted/25 px-3 py-3 text-left text-xs text-text-tertiary transition-colors hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				data-testid="mentor-activity-toggle"
				onClick={() => setOpen((value) => !value)}
			>
				<ChevronDownIcon
					className={`size-3 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
				/>
				<CollapsedSummary
					scope={scope}
					focus={focus}
					selectedCount={selectedCount}
					retrieval={retrieval}
					toolCalls={toolCalls}
					citationCount={citations.length}
					failed={failed || toolFailure}
				/>
				<span className="ml-auto shrink-0">{open ? '收起' : '展开'}</span>
			</button>
			{open ? (
				<div
					id={panelId}
					className="flex min-w-0 flex-col gap-4 rounded-xl border border-border/70 bg-background p-4 text-xs"
					data-testid="mentor-activity-details"
				>
					<section className="flex min-w-0 flex-col gap-1">
						<h3 className="font-medium text-foreground">回答范围</h3>
						<p className="min-w-0 break-words text-text-secondary">
							候选范围：
							{candidateLabel(
								scope,
								focus,
								selectedCount,
								focusResourceName ?? focusCitation?.sourceName,
								focusCitation?.page,
							)}
						</p>
					</section>

					<section className="flex min-w-0 flex-col gap-1">
						<h3 className="font-medium text-foreground">检索与证据</h3>
						<p className="min-w-0 break-words">
							实际检索：
							{focus?.resourceId
								? '选段原文 1 段；没有检索其他资料'
								: retrieval
									? retrievalSummary(retrieval)
									: scope === 'general'
										? '没有预检索；资料读取情况见工具调用和引用'
										: '这条消息没有保存检索覆盖数据'}
						</p>
						<p className="min-w-0 break-words">
							预先传入模型的证据：
							{retrieval
								? retrieval.evidenceParagraphs === undefined
									? '未记录'
									: `${retrieval.evidenceParagraphs} 段`
								: scope === 'general'
									? '无（普通对话不预先传入资料）'
									: '未记录'}
						</p>
						<p className="min-w-0 break-words">
							回答引用：{citations.length > 0 ? `${citations.length} 段原文` : '没有引用原文'}
						</p>
						{toolCalls.length > 0 || (scope === 'general' && citations.length > 0) ? (
							<p className="min-w-0 break-words text-text-tertiary">
								资料读取：
								{scope === 'general' ? '普通对话不预检索；' : ''}
								工具实际返回的原文计入「回答引用」，与预先传入的证据分开记录。
							</p>
						) : null}
						{retrieval?.partial ? (
							<span className="w-fit rounded border border-amber-300 px-1.5 py-0.5 text-amber-700 dark:border-amber-800 dark:text-amber-300">
								覆盖不完整
							</span>
						) : null}
						{retrieval && retrieval.reasons.length > 0 ? (
							<ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-text-tertiary">
								{retrieval.reasons.map((reason) => (
									<li key={reason} className="min-w-0 break-words">
										部分覆盖原因：{reasonLabel(reason)}
									</li>
								))}
							</ul>
						) : null}
						{retrieval && retrieval.unreadable.length > 0 ? (
							<ul
								className="m-0 flex list-none flex-col gap-0.5 p-0 text-destructive"
								data-testid="mentor-activity-unreadable"
							>
								{retrieval.unreadable.map((item, index) => (
									<li key={`${item.resourceId}-${index}`} className="min-w-0 break-words">
										资料 {shortId(item.resourceId)} 不可读：{reasonLabel(item.reason)}
									</li>
								))}
							</ul>
						) : null}
						{retrieval && retrieval.unavailableSelected.length > 0 ? (
							<p className="min-w-0 break-words text-destructive">
								有 {retrieval.unavailableSelected.length} 份已选资料已失效或被移出项目。
							</p>
						) : null}
						{showUseSelected && onUseSelected ? (
							<button
								type="button"
								className="w-fit px-1 text-xs underline"
								onClick={onUseSelected}
							>
								改用已选资料并重新发送
							</button>
						) : null}
					</section>

					{toolCalls.length > 0 ? (
						<section className="flex min-w-0 flex-col gap-1">
							<h3 className="font-medium text-foreground">工具调用</h3>
							{toolFailure ? (
								<p className="text-destructive">
									有工具调用失败，请结合下方引用核对回答。
								</p>
							) : null}
							<ul className="m-0 flex list-none flex-col gap-1 p-0 text-text-secondary">
								{toolCalls.map((call) => (
									<ToolActivity key={call.id} call={call} />
								))}
							</ul>
						</section>
					) : null}

					{citations.length > 0 ? (
						<section className="flex min-w-0 flex-col gap-2">
							<h3 className="font-medium text-foreground">核对引用原文</h3>
							<MentorCitationList
								citations={citations}
								projectId={projectId}
								onJump={onCitationJump}
								showDisclosure={false}
							/>
						</section>
					) : null}

					{failed ? (
						<section
							className="flex min-w-0 flex-col gap-0.5 text-destructive"
							data-testid="mentor-activity-failure"
						>
							<p className="font-medium">
								本轮生成失败
								{message.errorCode
									? `：${ERROR_LABELS[message.errorCode] ?? '本轮运行未完成'}`
									: ''}
							</p>
							{message.errorCode ? (
								<p className="text-text-tertiary">错误码：{message.errorCode}</p>
							) : null}
						</section>
					) : null}
				</div>
			) : null}
		</div>
	);
}
