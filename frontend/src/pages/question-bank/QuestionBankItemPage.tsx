import { Loader2Icon } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { describeApiError } from '@/api/domain/learning';
import { QueryErrorState } from '@/components/common/QueryErrorState';
import { PageContainer } from '@/components/layout/PageContainer';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Item, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@/components/ui/item';
import type { QuestionBankItem } from '@/domain/learning';
import {
	useLearningKnowledgeNodesByProject,
	usePracticeAttempt,
	useQuestionBankItem,
} from '@/hooks/use-learning-data';
import { formatDate } from '@/lib/format';
import { KnowledgeNodeStatus } from '@/pages/question-bank/KnowledgeNodeStatus';

function optionLabel(item: { options: string[] }, index: number): string {
	return item.options[index] ?? `选项 ${index + 1}`;
}

/**
 * 单题复练。
 *
 * 首次提交前只显示题干与选项；提交后才出现正确答案、解析、原文和尝试历史。
 * 「原始错答」来自评估时的实际作答，与各次复练分开显示。
 */
function SourceAssessment({
	record,
	revealed,
}: {
	record: QuestionBankItem;
	revealed: boolean;
}) {
	if (record.origin === 'import') {
		return (
			<p className="text-xs text-text-tertiary" data-testid="item-source-assessment">
				CSV 导入题 · 无来源评估
			</p>
		);
	}
	if (!record.assessmentId) {
		return (
			<p className="text-xs text-text-tertiary" data-testid="item-source-assessment">
				来源评估已删除，题目快照仍保留
			</p>
		);
	}
	if (!revealed) {
		return (
			<p className="text-xs text-text-tertiary" data-testid="item-source-assessment">
				来源评估已收藏；首次复练提交后可查看评估结果
			</p>
		);
	}
	return (
		<Link
			className="text-xs text-primary underline underline-offset-2"
			to={`/assessments/${record.assessmentId}`}
			data-testid="item-source-assessment"
		>
			查看来源评估结果
		</Link>
	);
}

export function QuestionBankItemPage() {
	const { itemId = '' } = useParams();
	const item = useQuestionBankItem(itemId);
	const practice = usePracticeAttempt(itemId);
	const nodes = useLearningKnowledgeNodesByProject(item.data?.projectId);
	const [selected, setSelected] = useState<number | null>(null);
	const [error, setError] = useState<string | null>(null);

	const submit = async () => {
		if (selected === null) return;
		setError(null);
		try {
			await practice.mutateAsync(selected);
			setSelected(null);
		} catch (cause) {
			setError(describeApiError(cause) ?? '提交失败，请重试。');
		}
	};

	if (item.isLoading) {
		return (
			<PageContainer title="复练" description="正在读取题目。">
				<p className="flex items-center gap-2 text-sm text-text-tertiary">
					<Loader2Icon className="size-4 animate-spin" /> 正在加载…
				</p>
			</PageContainer>
		);
	}

	if (item.isError) {
		return (
			<PageContainer title="复练" description="题目读取失败。">
				<QueryErrorState error={item.error} onRetry={() => void item.refetch()} />
			</PageContainer>
		);
	}

	if (!item.data) {
		return (
			<PageContainer title="未找到题目" description="这条题库记录可能已经被删除。">
				<Button asChild>
					<Link to="/question-bank">回到题库</Link>
				</Button>
			</PageContainer>
		);
	}

	const record = item.data;
	const revealed = record.revealed;
	const correctIndex = record.correctIndex;

	return (
		<PageContainer
			title="复练"
			description="每次提交都会保存一条独立记录，不影响原来的评估。"
			actions={
				<Button variant="outline" size="sm" asChild>
					<Link to="/question-bank">回到题库</Link>
				</Button>
			}
		>
			<div className="flex flex-col gap-4">
				<Card>
					<CardHeader>
						<CardTitle className="text-base">{record.prompt}</CardTitle>
						<CardDescription>
							{record.origin === 'import' ? (
								<>导入于 {formatDate(record.createdAt)} · 无原始错答</>
							) : (
								<>
									收藏于 {formatDate(record.createdAt)} · 原始错答{' '}
									{optionLabel(record, record.originalSelectedIndex ?? 0)}（
									{formatDate(record.originalAnsweredAt ?? record.createdAt)}）
								</>
							)}
						</CardDescription>
					</CardHeader>
					<CardContent className="flex flex-col gap-3">
						<KnowledgeNodeStatus
							nodeIds={record.knowledgeNodeIds}
							nodes={nodes.data}
							isLoading={nodes.isLoading}
							isError={nodes.isError}
							onRetry={() => void nodes.refetch()}
							testId="item-knowledge-status"
						/>
						<SourceAssessment record={record} revealed={revealed} />
						{record.origin === 'import' ? (
							<p
								className="rounded-md border border-dashed p-2 text-sm text-text-tertiary"
								data-testid="imported-origin"
							>
								导入题 · 无原始错答
							</p>
						) : null}
						<ItemGroup data-size="sm">
							{record.options.map((option, index) => (
								<Item key={index} variant="outline" size="sm">
									<label className="flex w-full items-center gap-2">
										<input
											type="radio"
											name={`practice-${record.id}`}
											checked={selected === index}
											onChange={() => setSelected(index)}
											aria-label={`选项 ${index + 1}：${option}`}
										/>
										<ItemContent>
											<ItemTitle className="text-sm font-normal">{option}</ItemTitle>
											<ItemDescription>
												{revealed && index === correctIndex
													? '正确答案'
													: revealed && record.origin === 'assessment' && index === record.originalSelectedIndex
														? '原始错答'
														: ' '}
											</ItemDescription>
										</ItemContent>
									</label>
								</Item>
							))}
						</ItemGroup>
						<Button
							data-testid="practice-submit"
							disabled={selected === null || practice.isPending}
							onClick={() => void submit()}
						>
							{practice.isPending ? '提交中…' : '提交复练'}
						</Button>
						{error ? (
							<Alert variant="destructive">
								<AlertTitle>没有提交成功</AlertTitle>
								<AlertDescription>{error}</AlertDescription>
							</Alert>
						) : null}
					</CardContent>
				</Card>

				{revealed ? (
					<Card>
						<CardHeader className="border-b">
							<CardTitle className="text-base">结果与原文</CardTitle>
							<CardDescription>
								{record.origin === 'import'
									? '导入题没有原始错答；每一次复练都保留。'
									: '原始错答与每一次复练都保留。'}
							</CardDescription>
						</CardHeader>
						<CardContent className="flex flex-col gap-3">
							{record.origin === 'assessment' ? (
								<div
									className="rounded-md border border-dashed p-2 text-sm"
									data-testid="practice-original"
								>
									<p className="font-medium">原始错答</p>
									<p className="text-text-tertiary">
										选了「{optionLabel(record, record.originalSelectedIndex ?? 0)}」 ·{' '}
										{formatDate(record.originalAnsweredAt ?? record.createdAt)}
									</p>
								</div>
							) : null}
							{record.explanation ? (
								<p className="text-sm" data-testid="practice-explanation">
									解析：{record.explanation}
								</p>
							) : null}
							<div className="flex flex-col gap-2">
								<p className="text-xs font-medium text-text-tertiary">复练记录</p>
								{record.attempts.map((attempt, index) => (
									<div
										key={attempt.id}
										className="flex items-center gap-2 text-sm"
										data-testid="practice-attempt"
									>
										<Badge variant={attempt.isCorrect ? 'default' : 'destructive'}>
											第 {index + 1} 次
										</Badge>
										<span>
											{attempt.isCorrect ? '正确' : '错误'} · 选了「
											{optionLabel(record, attempt.selectedIndex)}」
										</span>
										<span className="text-xs text-text-tertiary">
											{formatDate(attempt.answeredAt)}
										</span>
									</div>
								))}
							</div>
							{record.source?.citations.length ? (
								<div className="flex flex-col gap-1.5 border-t pt-2">
									<p className="text-xs font-medium">原文依据</p>
									{record.source.citations.map((citation) => (
										<blockquote
											key={`${citation.resourceId}:${citation.paragraphId}`}
											className="border-l-2 border-border pl-2 text-xs"
											data-testid="practice-source"
										>
											{citation.available === false ? (
												<p className="text-destructive">
													来源已失效（已删除或移出项目），原文不再展示。
												</p>
											) : (
												<p className="whitespace-pre-wrap">{citation.quote}</p>
											)}
											<p className="text-text-tertiary">
												{citation.available === false
													? '失效来源'
													: citation.sourceName || '原文资料'}{' '}
												· {citation.paragraphId}
											</p>
										</blockquote>
									))}
								</div>
							) : null}
						</CardContent>
					</Card>
				) : null}
			</div>
		</PageContainer>
	);
}
