import { Link } from 'react-router-dom';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type {
	LearningPathExecution,
	LearningPathExecutionEvidence,
	LearningPathExecutionStep,
} from '@/domain/guided-learning-path';

function taskLabel(step: LearningPathExecutionStep): string {
	if (!step.task) return '任务不可用';
	if (step.task.state === 'deleted') return '任务已删除';
	switch (step.task.status) {
		case 'done':
			return '任务已完成';
		case 'in-progress':
			return '任务进行中';
		default:
			return '任务待开始';
	}
}

function EvidenceBlock({
	step,
	projectId,
}: {
	step: LearningPathExecutionStep;
	projectId: string;
}) {
	const evidence: LearningPathExecutionEvidence = step.evidence;
	if (evidence.state === 'node-missing') {
		return <p className="text-sm text-destructive">知识点已删除，证据不可用。</p>;
	}
	const nodeAvailable = step.node?.state !== 'deleted' && step.node !== null;
	return (
		<div className="space-y-2 text-sm">
			{evidence.state === 'not-assessed' ? (
				<div>
					<p className="font-medium">未评估</p>
					<p className="text-xs text-muted-foreground">
						只有关联本知识点的评估和练习会显示在这里。
					</p>
				</div>
			) : null}
			{evidence.mastery ? (
				<div>
					<p className="font-medium">
						{evidence.mastery.display === 'aggregate-with-shared'
							? '关联评估汇总'
							: '本知识点掌握'}{' '}
						{evidence.mastery.percent}%
					</p>
					{evidence.mastery.display === 'aggregate-with-shared' ? (
						<p className="text-xs text-muted-foreground">
							包含覆盖多个知识点的整份评估成绩，不是本步骤的独立得分。
						</p>
					) : null}
				</div>
			) : null}
			{evidence.assessments.length > 0 ? (
				<ul className="space-y-1">
					{evidence.assessments.map((assessment) => (
						<li key={assessment.id} className="flex flex-wrap items-center gap-2">
							<Link className="underline" to={`/assessments/${assessment.id}`}>
								{assessment.title}
							</Link>
							<span>
								{assessment.score}/{assessment.maxScore}（{assessment.percent}%）
							</span>
							<span className="text-xs text-muted-foreground">
								完成于 {assessment.completedAt.slice(0, 16).replace('T', ' ')}
							</span>
							{assessment.shared ? (
								<Badge variant="outline">
									共同覆盖 {assessment.coveredNodeCount} 个知识点
								</Badge>
							) : null}
						</li>
					))}
				</ul>
			) : null}
			{evidence.practice.attemptCount > 0 ? (
				<div className="space-y-1">
					<p className="text-xs text-muted-foreground">
						练习记录（{evidence.practice.itemCount} 题 · 作答{' '}
						{evidence.practice.attemptCount} 次 · 答对{' '}
						{evidence.practice.correctAttemptCount} 次）；练习记录不计入掌握度。
					</p>
					<ul className="space-y-1 text-xs">
						{evidence.practice.items.map((item) => (
							<li key={item.id} className="flex flex-wrap items-center gap-2">
								<Link className="underline" to={`/question-bank/${item.id}`}>
									{item.prompt}
								</Link>
								<span>
									作答 {item.attemptCount} 次 · 答对 {item.correctAttemptCount} 次
								</span>
								<span className="text-muted-foreground">
									最近{item.lastCorrect ? '答对' : '答错'}于{' '}
									{item.lastAnsweredAt.slice(0, 16).replace('T', ' ')}
								</span>
							</li>
						))}
					</ul>
				</div>
			) : null}
			{nodeAvailable && step.node ? (
				<div className="flex flex-wrap gap-3 pt-1 text-xs">
					<Link
						className="underline"
						to={`/projects/${projectId}/assessments?nodeId=${encodeURIComponent(step.node.id)}&create=1`}
					>
						针对本步骤做评估
					</Link>
					<Link
						className="underline"
						to={`/question-bank?projectId=${projectId}&nodeId=${encodeURIComponent(step.node.id)}&view=manage`}
					>
						管理本步骤练习
					</Link>
				</div>
			) : null}
		</div>
	);
}

export function LearningPathExecutionView({
	execution,
	projectId,
}: {
	execution: LearningPathExecution;
	projectId: string;
}) {	const titles = new Map(execution.steps.map((step) => [step.stepId, step.title]));
	return (
		<Card data-testid="learning-path-execution">
			<CardHeader>
				<CardTitle>执行进度与证据</CardTitle>
				<CardDescription>
					任务状态、评估证据和练习记录分别读取；任务完成不等于掌握。
				</CardDescription>
			</CardHeader>
			<CardContent className="space-y-4">
				{execution.suggestions.length > 0 ? (
					<div className="space-y-2" data-testid="learning-path-suggestions">
						<p className="text-sm font-medium">下一步建议</p>
						<ul className="space-y-1 text-sm">
							{execution.suggestions.map((suggestion) => (
								<li key={`${suggestion.stepId}-${suggestion.code}`}>
									<span className="font-medium">
										{titles.get(suggestion.stepId) ?? suggestion.stepId}
									</span>
									：{suggestion.reason}
								</li>
							))}
						</ul>
						<p className="text-xs text-muted-foreground">
							建议只依据现有记录生成，不会自动修改任务或计划。
						</p>
					</div>
				) : null}
				<div className="space-y-4">
					{execution.steps.map((step) => (
						<div
							key={step.stepId}
							className="space-y-2 rounded-lg border p-3"
							data-testid={`learning-path-execution-${step.stepId}`}
						>
							<div className="flex flex-wrap items-center gap-2">
								<span className="text-sm font-medium">
									{step.position + 1}. {step.title}
								</span>
								<Badge variant="outline">{taskLabel(step)}</Badge>
								{step.currentPlannedDate ? (
									<span className="text-xs text-muted-foreground">
										当前计划 {step.currentPlannedDate}
										{step.originalPlannedDate &&
										step.originalPlannedDate !== step.currentPlannedDate
											? ` · 原计划 ${step.originalPlannedDate}`
											: ''}
									</span>
								) : step.originalPlannedDate ? (
									<span className="text-xs text-muted-foreground">
										原计划 {step.originalPlannedDate} · 当前安排已移除
									</span>
								) : null}
							</div>
							<p className="text-sm text-muted-foreground">{step.objective}</p>
							{step.node && step.node.state !== 'deleted' ? (
								<p className="text-xs text-muted-foreground">
									知识点：{step.node.title}
									{step.node.chapterTitle ? ` · ${step.node.chapterTitle}` : ''}
								</p>
							) : null}
							{step.resources.length > 0 ? (
								<div className="flex flex-wrap gap-3 text-sm">
									{step.resources.map((resource) => (
										<span key={resource.id}>
											{resource.state === 'available' ? (
												<Link
													className="underline"
													to={`/read/${resource.id}?projectId=${projectId}`}
												>
													阅读：{resource.title}
												</Link>
											) : (
												<span className="text-destructive">
													{resource.title || '资料'}
													{resource.state === 'out-of-project'
														? '（已移出项目）'
														: '（已删除）'}
												</span>
											)}
										</span>
									))}
								</div>
							) : null}
							<EvidenceBlock step={step} projectId={projectId} />
						</div>
					))}
				</div>
			</CardContent>
		</Card>
	);
}
