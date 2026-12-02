import { FileTextIcon, QuoteIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import type { MentorCitation } from '@/domain/learning';
import { useResourceSegment } from '@/hooks/use-learning-data';

/** `p12` → 第 13 段（对学习者来说从 1 开始数更自然）。 */
function paragraphNumber(paragraphId: string): string {
	const match = /^p(\d+)$/.exec(paragraphId);
	return match ? String(Number(match[1]) + 1) : paragraphId;
}

/** PDF citations show the physical page; TXT/Markdown and old citations stay by paragraph. */
function locationLabel(paragraphId: string, page?: number): string {
	return typeof page === 'number' ? `第 ${page} 页` : `第 ${paragraphNumber(paragraphId)} 段`;
}

function CitationSource({
	citation,
	projectId,
	onJump,
}: {
	citation: MentorCitation;
	projectId: string | undefined;
	onJump?: (citation: MentorCitation) => void;
}) {
	const [opened, setOpened] = useState(false);
	const segment = useResourceSegment(citation.resourceId, citation.paragraphId, projectId, {
		enabled: opened,
	});

	const changed = segment.data !== undefined && segment.data.text !== citation.quote;

	return (
		<div
			className="rounded-md border border-border/70 bg-background/60 p-2"
			data-testid="mentor-citation"
		>
			<button
				type="button"
				aria-expanded={opened}
				className="flex w-full items-center gap-2 text-left text-xs"
				onClick={() => setOpened((value) => !value)}
			>
				<QuoteIcon className="size-3" />
				<span className="truncate font-medium">
					{citation.sourceName || '原文资料'} · {locationLabel(citation.paragraphId, citation.page)}
				</span>
				<span className="ml-auto text-text-tertiary">{opened ? '收起' : '展开'}</span>
			</button>
			{opened ? (
				<div className="mt-2 flex flex-col gap-2 text-xs">
					<p className="text-text-tertiary">引用到的原文：</p>
					<blockquote className="whitespace-pre-wrap border-l-2 border-border pl-2 text-foreground">
						{citation.quote}
					</blockquote>
					{segment.isLoading ? (
						<p className="text-text-tertiary">正在核对原文…</p>
					) : segment.isError ? (
						<div className="flex flex-col gap-1">
							<p className="text-destructive">
								原文暂不可读：{segment.error instanceof Error ? segment.error.message : '未知原因'}
							</p>
							<Link to={`/library/${citation.resourceId}`} className="underline">
								打开资料页 / 下载原文件
							</Link>
						</div>
					) : segment.data ? (
						<div className="flex flex-col gap-1">
							<p className="text-text-tertiary">
								当前文件中的
								{locationLabel(segment.data.paragraphId, segment.data.page)}：
							</p>
							<p className="whitespace-pre-wrap rounded bg-muted/50 p-2">{segment.data.text}</p>
							{changed ? (
								<p className="text-destructive">
									引用与当前文件不再一致：资料可能被重新导入或修改。
								</p>
							) : null}
						</div>
					) : null}
					{onJump ? (
						<Button
							type="button"
							size="sm"
							variant="ghost"
							className="h-7 w-fit text-xs"
							data-testid="citation-jump"
							onClick={() => onJump(citation)}
						>
							跳转到引用
						</Button>
					) : null}
				</div>
			) : null}
		</div>
	);
}

/**
 * 一条回答「用到的来源」。
 *
 * 默认只显示资料名与页码/段号；展开时才向服务端读取该段原文并核对引用是否仍然一致。
 * 这里只展示资源工具真正返回过的段落——模型在正文里提到的书名或页码不会出现。
 */
export function MentorCitationList({
	citations,
	projectId,
	onJump,
}: {
	citations: MentorCitation[];
	/** 引用只在这个项目里可核验；资料移出项目后不再展示原文。 */
	projectId: string | undefined;
	onJump?: (citation: MentorCitation) => void;
}) {
	if (citations.length === 0) return null;
	return (
		<div className="flex flex-col gap-1.5" data-testid="mentor-citations">
			<p className="flex items-center gap-1 text-xs text-text-tertiary">
				<FileTextIcon className="size-3" /> 本轮用到的原文（可展开核对）
			</p>
			{citations.map((citation) => (
				<CitationSource
					key={`${citation.resourceId}:${citation.paragraphId}`}
					citation={citation}
					projectId={projectId}
					onJump={onJump}
				/>
			))}
		</div>
	);
}
