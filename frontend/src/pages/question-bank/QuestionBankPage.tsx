import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { describeApiError } from '@/api/domain/learning';
import { QueryErrorState } from '@/components/common/QueryErrorState';
import { PageContainer } from '@/components/layout/PageContainer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import type {
	KnowledgeNode,
	QuestionBankItem,
	QuestionImportPreview,
	QuestionImportResult,
	QuestionImportRow,
} from '@/domain/learning';
import {
	useAddReviewItem,
	useConfirmQuestionBankImport,
	useLearningKnowledgeNodes,
	useLearningProjects,
	usePreviewQuestionBankImport,
	useQuestionBankItems,
	useRescheduleReviewItem,
	useSetQuestionBankItemNodes,
} from '@/hooks/use-learning-data';
import { todayKey } from '@/lib/calendar-date';
import { reviewCycle } from '@/lib/review-cycle';
import { KnowledgeNodeStatus } from '@/pages/question-bank/KnowledgeNodeStatus';

const IMPORT_STATUS_LABEL: Record<QuestionImportRow['status'], string> = {
	importable: '可导入',
	duplicate: '已有同内容',
	invalid: '无效',
	imported: '已导入',
};

function optionText(item: QuestionBankItem, index: number): string {
	return item.options[index] ?? `选项 ${index + 1}`;
}

function ImportRowTable({ rows }: { rows: QuestionImportRow[] }) {
	return (
		<div className="flex flex-col gap-1.5">
			{rows.map((row) => (
				<div
					key={`${row.line}-${row.status}`}
					data-testid="import-row"
					className="flex flex-wrap items-baseline gap-2 rounded-md border px-2 py-1 text-xs"
				>
					<span className="text-text-tertiary">第 {row.line} 行</span>
					<Badge variant={row.status === 'invalid' ? 'destructive' : 'secondary'}>
						{IMPORT_STATUS_LABEL[row.status]}
					</Badge>
					<span className="font-medium">{row.prompt || '（空题干）'}</span>
					{row.options.length ? (
						<span className="text-text-tertiary">{row.options.join(' / ')}</span>
					) : null}
					{row.message ? <span className="text-destructive">{row.message}</span> : null}
				</div>
			))}
		</div>
	);
}

function ImportPanel({ projectId }: { projectId: string }) {
	const preview = usePreviewQuestionBankImport();
	const confirm = useConfirmQuestionBankImport();
	const [file, setFile] = useState<File | null>(null);
	const [previewResult, setPreviewResult] = useState<QuestionImportPreview | null>(null);
	const [confirmResult, setConfirmResult] = useState<QuestionImportResult | null>(null);
	const [error, setError] = useState<string | null>(null);
	const previewRequest = useRef(0);

	const runPreview = async (selected: File) => {
		const requestId = previewRequest.current + 1;
		previewRequest.current = requestId;
		setError(null);
		setPreviewResult(null);
		setConfirmResult(null);
		try {
			const result = await preview.mutateAsync({ projectId, file: selected });
			if (requestId !== previewRequest.current) return;
			setPreviewResult(result);
		} catch (cause) {
			if (requestId !== previewRequest.current) return;
			setError(describeApiError(cause) ?? '无法读取这个 CSV 文件。');
		}
	};

	const runConfirm = async () => {
		if (!file) return;
		setError(null);
		try {
			const result = await confirm.mutateAsync({ projectId, file });
			setConfirmResult(result);
			setPreviewResult(null);
		} catch (cause) {
			setError(describeApiError(cause) ?? '导入失败，请重试。');
		}
	};

	return (
		<Card id="question-import-panel">
			<CardHeader>
				<CardTitle className="text-base">批量导入题目</CardTitle>
				<CardDescription>
					上传 UTF-8 CSV，表头为 prompt,options,correct_index,explanation； 选项用 | 分隔。CSV
					导入会跳过已有同内容题目。
				</CardDescription>
			</CardHeader>
			<CardContent className="flex flex-col gap-3">
				<div className="flex flex-wrap items-center gap-2">
					<Input
						data-testid="import-file"
						type="file"
						accept=".csv,text/csv"
						className="max-w-xs"
						onChange={(event) => {
							const selected = event.target.files?.[0];
							if (!selected) return;
							// Clear the picker so choosing the same file again fires a fresh preview.
							event.target.value = '';
							setFile(selected);
							void runPreview(selected);
						}}
					/>
					<span className="text-xs text-text-tertiary">{file?.name || '尚未选择文件'}</span>
				</div>
				{preview.isPending ? <p className="text-sm text-text-tertiary">正在检查 CSV…</p> : null}
				{previewResult ? (
					<>
						<p data-testid="import-preview-summary" className="text-sm">
							共 {previewResult.total} 行：可导入 {previewResult.importable} 行， 重复{' '}
							{previewResult.duplicate} 行，无效 {previewResult.invalid} 行。
						</p>
						<ImportRowTable rows={previewResult.rows} />
						<Button
							data-testid="import-confirm"
							className="w-fit"
							disabled={previewResult.importable === 0 || confirm.isPending}
							onClick={() => void runConfirm()}
						>
							{confirm.isPending ? '导入中…' : '确认导入'}
						</Button>
					</>
				) : null}
				{confirmResult ? (
					<p data-testid="import-result" className="text-sm">
						已导入 {confirmResult.imported} 题，跳过 {confirmResult.duplicate} 道重复、
						{confirmResult.invalid} 道无效。
					</p>
				) : null}
				{error ? (
					<p role="alert" className="text-sm text-destructive">
						{error}
					</p>
				) : null}
			</CardContent>
		</Card>
	);
}

function BankItemCard({
	item,
	nodes,
	nodesLoading,
	nodesError,
	onRetryNodes,
}: {
	item: QuestionBankItem;
	nodes: KnowledgeNode[] | undefined;
	nodesLoading: boolean;
	nodesError: boolean;
	onRetryNodes: () => void;
}) {
	const addReview = useAddReviewItem();
	const reschedule = useRescheduleReviewItem();
	const setNodes = useSetQuestionBankItemNodes(item.id);
	const [date, setDate] = useState(item.review?.plannedDate ?? todayKey());
	// A default date must be recomputed at submit time: the page may stay open
	// across local midnight. An explicitly chosen date is never replaced.
	const [dateTouched, setDateTouched] = useState(false);
	const [selectedNodes, setSelectedNodes] = useState<string[]>(item.knowledgeNodeIds);
	const [error, setError] = useState<string | null>(null);

	const run = async (action: () => Promise<unknown>) => {
		setError(null);
		try {
			await action();
		} catch (cause) {
			setError(describeApiError(cause) ?? '操作失败，请重试。');
		}
	};

	// Resolve the default when the learner submits, not when the card rendered:
	// the page may stay open across local midnight.
	const addDate = () => (item.review ? date : dateTouched && date ? date : todayKey());

	const projectNodes = (nodes ?? []).filter((node) => node.projectId === item.projectId);

	return (
		<Card data-testid="question-bank-item">
			<CardHeader>
				<CardTitle className="flex flex-wrap items-center gap-2 text-base">
					{item.prompt}
					{item.origin === 'import' ? (
						<Badge variant="outline" data-testid="imported-badge">
							导入题
						</Badge>
					) : null}
				</CardTitle>
				<CardDescription>
					{item.origin === 'import' ? (
						<>CSV 导入 · 无原始错答</>
					) : (
						<>原始错答：{optionText(item, item.originalSelectedIndex ?? 0)}</>
					)}
					{item.review ? ` · 待复习 ${item.review.plannedDate}` : ' · 未加入待复习'}
				</CardDescription>
				<KnowledgeNodeStatus
					nodeIds={item.knowledgeNodeIds}
					nodes={nodes}
					isLoading={nodesLoading}
					isError={nodesError}
					onRetry={onRetryNodes}
					testId={`node-chips-${item.id}`}
				/>
			</CardHeader>
			<CardContent className="flex flex-col gap-3">
				{item.revealed ? (
					<p className="text-xs text-text-tertiary">已收藏并复练过 {item.attempts.length} 次</p>
				) : (
					<p className="text-xs text-text-tertiary">还没有复练，答案会在首次提交后显示。</p>
				)}
				<div className="flex flex-wrap items-end gap-2">
					<label className="flex flex-col gap-1 text-xs">
						<span className="text-text-tertiary">关联知识点</span>
						<select
							multiple
							data-testid="node-picker"
							aria-label="关联知识点"
							className="min-h-16 min-w-40 rounded-md border bg-background px-2 py-1 text-sm"
							value={selectedNodes}
							onChange={(event) =>
								setSelectedNodes(Array.from(event.target.selectedOptions, (option) => option.value))
							}
						>
							{projectNodes.map((node) => (
								<option key={node.id} value={node.id}>
									{node.title}
								</option>
							))}
						</select>
					</label>
					<Button
						size="sm"
						variant="outline"
						data-testid="node-save"
						disabled={setNodes.isPending || projectNodes.length === 0}
						onClick={() => void run(() => setNodes.mutateAsync(selectedNodes))}
					>
						保存关联
					</Button>
					<label className="flex flex-col gap-1 text-xs">
						<span className="text-text-tertiary">复习日期</span>
						<Input
							type="date"
							aria-label="复习日期"
							value={date}
							onChange={(event) => {
								setDate(event.target.value);
								setDateTouched(true);
							}}
						/>
					</label>
					<Button
						size="sm"
						data-testid="review-add"
						disabled={Boolean(item.review) || addReview.isPending}
						onClick={() =>
							void run(async () => {
								const review = await addReview.mutateAsync({
									bankItemId: item.id,
									plannedDate: addDate(),
								});
								setDate(review.plannedDate);
								setDateTouched(false);
							})
						}
					>
						{item.review ? '已在待复习' : '加入待复习'}
					</Button>
					<Button
						size="sm"
						variant="outline"
						data-testid="review-date-save"
						disabled={!item.review || !date || reschedule.isPending}
						onClick={() =>
							item.review
								? void run(async () => {
										const review = await reschedule.mutateAsync({
											reviewId: item.review!.id,
											plannedDate: date,
										});
										setDate(review.plannedDate);
										setDateTouched(false);
									})
								: undefined
						}
					>
						保存日期
					</Button>
					<Button size="sm" variant="secondary" asChild>
						<Link to={`/question-bank/${item.id}`}>去复练</Link>
					</Button>
					<Button size="sm" variant="ghost" asChild>
						<Link to={`/projects/${item.projectId}/resources`}>查看资料</Link>
					</Button>
				</div>
				{error ? (
					<p role="alert" className="text-xs text-destructive">
						{error}
					</p>
				) : null}
			</CardContent>
		</Card>
	);
}

/** 复习条目：计划日期、上次结果与直接复练入口。 */
function ReviewItemCard({
	item,
	projectName,
}: {
	item: QuestionBankItem & { review: NonNullable<QuestionBankItem['review']> };
	projectName: string;
}) {
	const last = item.attempts.at(-1);
	const lastLabel = last ? (last.isCorrect ? '上次答对' : '上次答错') : '尚未复练';
	return (
		<Card data-testid="review-item">
			<CardHeader>
				<CardTitle className="text-base">{item.prompt}</CardTitle>
				<CardDescription>
					{projectName} · 计划 {item.review.plannedDate} · {lastLabel}
				</CardDescription>
			</CardHeader>
			<CardContent className="flex flex-wrap items-center gap-2">
				<Button size="sm" asChild>
					<Link to={`/question-bank/${item.id}`}>开始复练</Link>
				</Button>
				<Button size="sm" variant="ghost" asChild>
					<Link to={`/projects/${item.projectId}/resources`}>查看资料</Link>
				</Button>
			</CardContent>
		</Card>
	);
}

function ReviewSection({
	title,
	testId,
	items,
	empty,
	projects,
}: {
	title: string;
	testId: string;
	items: Array<QuestionBankItem & { review: NonNullable<QuestionBankItem['review']> }>;
	empty: string;
	projects: Array<{ id: string; name: string }>;
}) {
	return (
		<section className="flex flex-col gap-2" data-testid={testId}>
			<div className="flex items-baseline gap-2">
				<h2 className="font-heading text-base font-medium">{title}</h2>
				<Badge variant="secondary">{items.length}</Badge>
			</div>
			{items.length === 0 ? (
				<p className="text-sm text-text-tertiary">{empty}</p>
			) : (
				items.map((item) => (
					<ReviewItemCard
						key={item.id}
						item={item}
						projectName={projects.find((project) => project.id === item.projectId)?.name ?? '项目'}
					/>
				))
			)}
		</section>
	);
}

/** 默认复习视图：按本地今天把复习分成「现在可做」与「稍后复习」。 */
function QuestionBankReview({ onManage }: { onManage: () => void }) {
	const [searchParams] = useSearchParams();
	const projectId = searchParams.get('projectId') ?? '';
	const projects = useLearningProjects();
	const items = useQuestionBankItems(projectId || undefined);
	const today = todayKey();

	const reviewed = (items.data ?? []).filter(
		(item): item is QuestionBankItem & { review: NonNullable<QuestionBankItem['review']> } =>
			Boolean(item.review),
	);
	const due = reviewed.filter(
		(item) => reviewCycle(item.review.plannedDate, item.attempts, today) === 'due',
	);
	const later = reviewed.filter(
		(item) => reviewCycle(item.review.plannedDate, item.attempts, today) === 'scheduled',
	);

	return (
		<PageContainer
			title="复习"
			description="今天到期的先做；做完的题不会在第二天自动回来。"
			actions={
				<Button variant="outline" size="sm" onClick={onManage}>
					管理题库
				</Button>
			}
		>
			{items.isLoading ? (
				<p className="text-sm text-text-tertiary">正在加载复习…</p>
			) : items.isError ? (
				<QueryErrorState error={items.error} onRetry={() => void items.refetch()} />
			) : reviewed.length === 0 ? (
				<Empty className="py-10">
					<EmptyHeader>
						<EmptyTitle>还没有待复习的题</EmptyTitle>
						<EmptyDescription>
							在错题或题库里加入复习后，这里会按日期列出。
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : (
				<div className="flex flex-col gap-6">
					<ReviewSection
						title="现在可做"
						testId="review-due"
						items={due}
						empty="现在没有到期的复习。"
						projects={projects.data ?? []}
					/>
					<ReviewSection
						title="稍后复习"
						testId="review-later"
						items={later}
						empty="还没有稍后复习的题。"
						projects={projects.data ?? []}
					/>
				</div>
			)}
		</PageContainer>
	);
}

/** 项目题库管理：收藏的错题、导入题、复习安排与复练入口。 */
function QuestionBankManagement({ onReview }: { onReview: () => void }) {
	const [searchParams, setSearchParams] = useSearchParams();
	const projectId = searchParams.get('projectId') ?? '';
	const nodeId = searchParams.get('nodeId') ?? '';
	const projects = useLearningProjects();
	const nodes = useLearningKnowledgeNodes({ projectId: projectId || undefined });
	const items = useQuestionBankItems(projectId || undefined, nodeId || undefined);

	const setParam = (key: string, value: string) => {
		const params = new URLSearchParams(searchParams);
		if (value) params.set(key, value);
		else params.delete(key);
		setSearchParams(params);
	};

	return (
		<PageContainer
			title="管理题库"
			description="导入题目、关联知识点、调整复习日期；日常复习请回到复习视图。"
			actions={
				<Button variant="outline" size="sm" onClick={onReview}>
					返回复习
				</Button>
			}
		>
			<div className="flex flex-col gap-4">
				<div className="flex flex-wrap items-end gap-2">
					<label className="flex flex-col gap-1 text-xs">
						<span className="text-text-tertiary">项目</span>
						<select
							aria-label="按项目筛选"
							className="h-9 w-full max-w-xs rounded-md border bg-background px-2 text-sm"
							value={projectId}
							onChange={(event) => {
								const params = new URLSearchParams(searchParams);
								if (event.target.value) params.set('projectId', event.target.value);
								else params.delete('projectId');
								params.delete('nodeId');
								setSearchParams(params);
							}}
						>
							<option value="">全部项目</option>
							{(projects.data ?? []).map((project) => (
								<option key={project.id} value={project.id}>
									{project.name}
								</option>
							))}
						</select>
					</label>
					<label className="flex flex-col gap-1 text-xs">
						<span className="text-text-tertiary">按知识点筛选</span>
						<select
							data-testid="node-filter"
							aria-label="按知识点筛选"
							className="h-9 w-full max-w-xs rounded-md border bg-background px-2 text-sm"
							value={nodeId}
							disabled={!projectId}
							onChange={(event) => setParam('nodeId', event.target.value)}
						>
							<option value="">全部知识点</option>
							{(nodes.data ?? []).map((node) => (
								<option key={node.id} value={node.id}>
									{node.title}
								</option>
							))}
						</select>
					</label>
					<Button
						data-testid="import-open"
						disabled={!projectId}
						title={projectId ? undefined : '先选择一个项目'}
						onClick={() => {
							const panel = document.getElementById('question-import-panel');
							panel?.scrollIntoView({ behavior: 'smooth', block: 'center' });
							panel?.querySelector<HTMLInputElement>('input[type="file"]')?.click();
						}}
					>
						导入题目
					</Button>
				</div>

				{projectId ? <ImportPanel key={projectId} projectId={projectId} /> : null}

				{items.isLoading ? (
					<p className="text-sm text-text-tertiary">正在加载题库…</p>
				) : items.isError ? (
					<QueryErrorState error={items.error} onRetry={() => void items.refetch()} />
				) : (items.data ?? []).length === 0 ? (
					<Empty className="py-10">
						<EmptyHeader>
							<EmptyTitle>题库还是空的</EmptyTitle>
							<EmptyDescription>
								在评估结果里收藏一道错题，或按项目导入 CSV，题目会出现在这里。
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				) : (
					<div className="flex flex-col gap-3">
						<Badge variant="secondary" className="w-fit">
							共 {items.data?.length ?? 0} 条
						</Badge>
						{(items.data ?? []).map((item) => (
							<BankItemCard
								key={item.id}
								item={item}
								nodes={nodes.data}
								nodesLoading={nodes.isLoading}
								nodesError={nodes.isError}
								onRetryNodes={() => void nodes.refetch()}
							/>
						))}
					</div>
				)}
			</div>
		</PageContainer>
	);
}

/**
 * `/question-bank` defaults to the review view. The management view keeps the
 * old list/import/node tools behind `?view=manage`, so existing deep links can
 * still reach them.
 */
export function QuestionBankPage() {
	const [searchParams, setSearchParams] = useSearchParams();
	const view = searchParams.get('view') === 'manage' ? 'manage' : 'review';

	const setView = (next: 'review' | 'manage') => {
		const params = new URLSearchParams(searchParams);
		if (next === 'manage') params.set('view', 'manage');
		else params.delete('view');
		setSearchParams(params);
	};

	return view === 'manage' ? (
		<QuestionBankManagement onReview={() => setView('review')} />
	) : (
		<QuestionBankReview onManage={() => setView('manage')} />
	);
}
