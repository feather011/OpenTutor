import { ArrowLeftIcon, CircleCheckIcon, CircleXIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';

import { describeApiError } from '@/api/domain/learning';
import { QueryErrorState } from '@/components/common/QueryErrorState';
import { SourceNotice } from '@/components/common/SourceNotice';
import { Breadcrumb } from '@/components/layout/Breadcrumb';
import { PageContainer } from '@/components/layout/PageContainer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Item, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@/components/ui/item';
import type { AssessmentQuestion, AssessmentQuestionResult } from '@/domain/learning';
import {
	useAddReviewItem,
	useAssessmentDetail,
	useAssessmentResult,
	useCollectQuestion,
	useLearningKnowledgeNodes,
	useLearningProjects,
	useQuestionBankItems,
	useSubmitAssessment,
} from '@/hooks/use-learning-data';
import { todayKey } from '@/lib/calendar-date';
import { assessmentKindLabels, assessmentStatusLabels } from '@/lib/labels';

/**
 * 评估的作答与结果页。
 *
 * 两个视图由评估状态决定：
 *
 * - **草稿**：逐题作答，提交后由服务端评分；题干与选项来自作答视图，
 *   其中**不含**正确答案；
 * - **已完成**：展示得分与每题对错，正确答案与本人选择同时标出。
 *
 * 提交失败（漏答、选项越界等）按 `describeApiError` 的措辞显示，不吞掉原因。
 */
export function AssessmentPage() {
	const { assessmentId = '' } = useParams();
	const navigate = useNavigate();
	const {
		data: detail,
		isLoading,
		isError,
		error,
		refetch,
	} = useAssessmentDetail(assessmentId);
	const completed = detail?.assessment.status === 'completed';
	const resultQuery = useAssessmentResult(assessmentId, completed);
	const { data: nodes = [] } = useLearningKnowledgeNodes();
	const { data: projects = [] } = useLearningProjects();
	const submitAssessment = useSubmitAssessment();
	const collectQuestion = useCollectQuestion();
	const addReview = useAddReviewItem();
	const bankItems = useQuestionBankItems(detail?.assessment.projectId);
	const [collectedNow, setCollectedNow] = useState<Record<string, string>>({});
	const collectedItems = useMemo(() => {
		const map = new Map<string, string>();
		for (const item of bankItems.data ?? []) {
			if (item.assessmentQuestionId) map.set(item.assessmentQuestionId, item.id);
		}
		for (const [questionId, itemId] of Object.entries(collectedNow)) {
			map.set(questionId, itemId);
		}
		return map;
	}, [bankItems.data, collectedNow]);
	const [answers, setAnswers] = useState<Record<string, number>>({});
	const [submitError, setSubmitError] = useState<string | null>(null);
	const [scheduledNow, setScheduledNow] = useState<Record<string, string>>({});
	const [reviewError, setReviewError] = useState<Record<string, string>>({});
	const [busyQuestion, setBusyQuestion] = useState<string | null>(null);
	const reviewDates = useMemo(() => {
		const map = new Map<string, string>();
		for (const item of bankItems.data ?? []) {
			if (item.assessmentQuestionId && item.review) {
				map.set(item.assessmentQuestionId, item.review.plannedDate);
			}
		}
		for (const [questionId, date] of Object.entries(scheduledNow)) {
			map.set(questionId, date);
		}
		return map;
	}, [bankItems.data, scheduledNow]);

	const nodeTitles = useMemo(() => {
		const map = new Map(nodes.map((node) => [node.id, node.title]));
		return (ids: string[]) =>
			ids.map((id) => map.get(id) ?? '知识点暂不可用').join('、');
	}, [nodes]);

	if (isLoading) {
		return (
			<PageContainer title="正在读取评估…">
				<p className="text-sm text-text-tertiary" data-testid="assessment-loading">
					正在读取评估…
				</p>
			</PageContainer>
		);
	}

	if (isError) {
		return (
			<PageContainer title="无法读取评估">
				<QueryErrorState error={error} onRetry={() => void refetch()} />
			</PageContainer>
		);
	}

	if (!detail) {
		return (
			<PageContainer
				title="未找到该评估"
				description="链接指向的评估不存在，或者不属于当前账号。"
			>
				<Button asChild variant="outline">
					<Link to="/projects">
						<ArrowLeftIcon />
						回到学习项目
					</Link>
				</Button>
			</PageContainer>
		);
	}

	const { assessment, questions } = detail;
	const project = projects.find((item) => item.id === assessment.projectId);
	const result = resultQuery.data;
	const allAnswered =
		questions.length > 0 && questions.every((question) => answers[question.id] !== undefined);

	const selectAnswer = (questionId: string, optionIndex: number) => {
		setAnswers((current) => ({ ...current, [questionId]: optionIndex }));
	};

	const ensureCollected = async (questionId: string): Promise<string> => {
		const existing = collectedItems.get(questionId);
		if (existing) return existing;
		const item = await collectQuestion.mutateAsync({
			assessmentId: assessment.id,
			questionId,
		});
		setCollectedNow((current) => ({ ...current, [questionId]: item.id }));
		return item.id;
	};

	const handleRepractice = async (questionId: string): Promise<void> => {
		setBusyQuestion(questionId);
		setReviewError((current) => {
			const next = { ...current };
			delete next[questionId];
			return next;
		});
		try {
			const itemId = await ensureCollected(questionId);
			navigate(`/question-bank/${itemId}`);
		} catch (cause) {
			setReviewError((current) => ({
				...current,
				[questionId]: describeApiError(cause) ?? '无法打开这道题的复练。',
			}));
		} finally {
			setBusyQuestion(null);
		}
	};

	const handleAddReview = async (questionId: string): Promise<void> => {
		setBusyQuestion(questionId);
		setReviewError((current) => {
			const next = { ...current };
			delete next[questionId];
			return next;
		});
		try {
			const itemId = await ensureCollected(questionId);
			const review = await addReview.mutateAsync({
				bankItemId: itemId,
				plannedDate: todayKey(),
			});
			setScheduledNow((current) => ({ ...current, [questionId]: review.plannedDate }));
			toast.success(`已加入复习：${review.plannedDate}`);
		} catch (cause) {
			setReviewError((current) => ({
				...current,
				[questionId]: describeApiError(cause) ?? '加入复习失败，请重试。',
			}));
		} finally {
			setBusyQuestion(null);
		}
	};

	const handleSubmit = async (): Promise<void> => {
		setSubmitError(null);
		try {
			await submitAssessment.mutateAsync({
				assessmentId: assessment.id,
				answers: questions.map((question) => ({
					questionId: question.id,
					selectedIndex: answers[question.id] as number,
				})),
			});
			toast.success('评估已提交');
		} catch (cause) {
			setSubmitError(describeApiError(cause) ?? '提交失败，请重试。');
		}
	};

	return (
		<PageContainer
			breadcrumb={
				project ? (
					<Breadcrumb
						items={[
							{ label: '学习项目', to: '/projects' },
							{ label: project.name, to: `/projects/${project.id}/assessments` },
							{ label: assessment.title },
						]}
					/>
				) : undefined
			}
			title={assessment.title}
			description={assessment.description || '这次评估覆盖的知识点会形成学习证据。'}
			actions={
				<Button variant="outline" size="sm" asChild>
					<Link
						to={project ? `/projects/${project.id}/assessments` : '/projects'}
					>
						<ArrowLeftIcon />
						返回评估列表
					</Link>
				</Button>
			}
		>
			<div className="flex min-h-0 flex-1 flex-col gap-4">
				<div className="flex flex-wrap items-center gap-2">
					<Badge variant="outline">{assessmentKindLabels[assessment.kind]}</Badge>
					<Badge variant={completed ? 'secondary' : 'outline'}>
						{assessmentStatusLabels[assessment.status]}
					</Badge>
					<span className="text-xs text-text-tertiary">
						{assessment.questionCount} 道题
						{assessment.knowledgeNodeIds.length > 0
							? ` · 覆盖 ${nodeTitles(assessment.knowledgeNodeIds)}`
							: ' · 未覆盖知识点'}
					</span>
					{completed &&
					assessment.score !== undefined &&
					assessment.maxScore !== undefined ? (
						<span className="ml-auto text-sm font-medium tabular-nums">
							{assessment.score} / {assessment.maxScore} 分
						</span>
					) : null}
				</div>

				{completed ? (
					resultQuery.isLoading ? (
						<p className="text-sm text-text-tertiary">正在读取结果…</p>
					) : resultQuery.isError ? (
						<QueryErrorState
							error={resultQuery.error}
							onRetry={() => void resultQuery.refetch()}
						/>
					) : result && result.questions.length > 0 ? (
						<div className="flex flex-col gap-3" data-testid="assessment-result">
							{result.questions.map((question) => (
								<ResultQuestion
									key={question.questionId}
									question={question}
									collectedItemId={collectedItems.get(question.questionId)}
									scheduledDate={reviewDates.get(question.questionId)}
									reviewError={reviewError[question.questionId]}
									busy={busyQuestion === question.questionId}
									onRepractice={handleRepractice}
									onAddReview={handleAddReview}
								/>
							))}
						</div>
					) : (
						<Empty className="py-8" data-testid="assessment-result-empty">
							<EmptyHeader>
								<EmptyTitle>这条评估没有保留逐题记录</EmptyTitle>
								<EmptyDescription>
									它来自演示数据，只有总分，没有逐题作答与正确答案。
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					)
				) : (
					<>
						<div className="flex flex-col gap-3" data-testid="assessment-answering">
							{questions.map((question) => (
								<AnswerQuestion
									key={question.id}
									question={question}
									selected={answers[question.id]}
									onSelect={(optionIndex) =>
										selectAnswer(question.id, optionIndex)
									}
								/>
							))}
						</div>

						{submitError ? (
							<p role="alert" className="text-sm text-destructive">
								{submitError}
							</p>
						) : null}

						<div className="flex items-center gap-3">
							<Button
								onClick={() => void handleSubmit()}
								disabled={!allAnswered || submitAssessment.isPending}
								data-testid="assessment-submit"
							>
								{submitAssessment.isPending ? '正在提交…' : '提交评估'}
							</Button>
							{!allAnswered ? (
								<span className="text-xs text-text-tertiary">
									回答全部题目后才能提交。
								</span>
							) : null}
						</div>
					</>
				)}

				<SourceNotice
					domains={[
						{ domain: 'assessments', name: '评估' },
						// 页头展示项目名与知识点标题，它们的来源同样要标出来。
						{ domain: 'projects', name: '学习项目' },
						{ domain: 'knowledge', name: '知识点' },
					]}
					mockDescription="演示评估的分数、作答、项目与知识点来自演示数据集，不是真实测验成绩。"
				/>
			</div>
		</PageContainer>
	);
}

/** 作答视图里的一道题。 */
function AnswerQuestion({
	question,
	selected,
	onSelect,
}: {
	question: AssessmentQuestion;
	selected: number | undefined;
	onSelect: (optionIndex: number) => void;
}) {
	return (
		<Card data-testid="assessment-answer-question">
			<CardHeader className="border-b">
				<CardTitle className="text-base">
					{question.position}. {question.prompt}
				</CardTitle>
				<CardDescription>{question.points} 分</CardDescription>
			</CardHeader>
			<CardContent className="flex flex-col gap-2">
				{question.options.map((option, index) => (
					<label key={index} className="flex items-center gap-2 text-sm">
						<input
							type="radio"
							name={`answer-${question.id}`}
							checked={selected === index}
							onChange={() => onSelect(index)}
							aria-label={`第 ${question.position} 题选项 ${index + 1}：${option}`}
						/>
						{option}
					</label>
				))}
			</CardContent>
		</Card>
	);
}

/** 结果视图里的一道题：标出本人选择与正确答案。 */
function ResultQuestion({
	question,
	collectedItemId,
	scheduledDate,
	reviewError,
	busy,
	onRepractice,
	onAddReview,
}: {
	question: AssessmentQuestionResult;
	collectedItemId?: string;
	scheduledDate?: string;
	reviewError?: string;
	busy: boolean;
	onRepractice: (questionId: string) => Promise<void>;
	onAddReview: (questionId: string) => Promise<void>;
}) {
	return (
		<Card data-testid="assessment-result-question">
			<CardHeader className="border-b">
				<CardTitle className="text-base">
					{question.position}. {question.prompt}
				</CardTitle>
				<CardDescription>
					{question.pointsAwarded} / {question.points} 分
				</CardDescription>
			</CardHeader>
			<CardContent className="flex flex-col gap-2">
				<ItemGroup data-size="sm">
					{question.options.map((option, index) => {
						const correct = index === question.correctIndex;
						const chosen = index === question.selectedIndex;
						return (
							<Item key={index} variant="outline" size="sm">
								{correct ? (
									<CircleCheckIcon className="size-4 text-emerald-600" aria-hidden />
								) : chosen ? (
									<CircleXIcon className="size-4 text-destructive" aria-hidden />
								) : (
									<span className="size-4" aria-hidden />
								)}
								<ItemContent>
									<ItemTitle className="text-sm font-normal">{option}</ItemTitle>
									<ItemDescription>
										{correct ? '正确答案' : ' '}
										{chosen ? ' · 你的选择' : ''}
									</ItemDescription>
								</ItemContent>
							</Item>
						);
					})}
				</ItemGroup>
				<p className="text-xs text-text-tertiary">
					{question.isCorrect ? '回答正确。' : '回答错误。'}
				</p>
				{question.explanation ? (
					<p className="text-xs text-text-tertiary" data-testid="assessment-result-explanation">
						解析：{question.explanation}
					</p>
				) : null}
				{!question.isCorrect ? (
					<div className="flex flex-col gap-2">
						<div className="flex flex-wrap gap-2">
							<Button
								variant="outline"
								size="sm"
								data-testid={`repractice-question-${question.position}`}
								disabled={busy}
								onClick={() => void onRepractice(question.questionId)}
							>
								再练一次
							</Button>
							{scheduledDate ? (
								<Button variant="secondary" size="sm" asChild>
									<Link to="/question-bank">
										已加入复习 · {scheduledDate}
									</Link>
								</Button>
							) : (
								<Button
									size="sm"
									data-testid={`add-review-question-${question.position}`}
									disabled={busy}
									onClick={() => void onAddReview(question.questionId)}
								>
									加入复习
								</Button>
							)}
						</div>
						{collectedItemId ? (
							<p className="text-xs text-text-tertiary">
								这道题已进入错题记录，复练会保留之前的尝试。
							</p>
						) : null}
						{reviewError ? (
							<p role="alert" className="text-xs text-destructive">
								{reviewError}
							</p>
						) : null}
					</div>
				) : null}
				{question.source?.citations?.length ? (
					<div
						className="flex flex-col gap-1.5 border-t pt-2"
						data-testid="assessment-result-source"
					>
						<p className="text-xs font-medium">原文依据</p>
						{question.source.citations.map((citation) => (
							<blockquote
								key={`${citation.resourceId}:${citation.paragraphId}`}
								className="whitespace-pre-wrap border-l-2 border-border pl-2 text-xs text-muted-foreground"
							>
								{citation.available === false ? (
									<p className="text-destructive">
										来源已失效（已删除或移出项目），原文不再展示。
									</p>
								) : (
									<p>{citation.quote}</p>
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
	);
}
