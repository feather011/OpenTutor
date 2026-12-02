import { Loader2Icon, Trash2Icon } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import type { LearningProject } from '@/domain/learning';
import { formatRelativeTime } from '@/lib/format';
import { evidenceBasisLabels, projectStatusLabels, projectStatusVariants } from '@/lib/labels';

/**
 * 学习项目卡片：工作台与项目列表共用。
 *
 * 进度条下方必须显示证据说明——否则一个百分比会被误读成真实掌握度。
 */
export type ProjectCardProps = {
	project: LearningProject;
	/**
	 * 该项目已完成 / 总任务数。
	 *
	 * 传 `null` 表示**取数失败**：这时渲染「—」，而不是 0——「没查到」与
	 * 「实测为 0」是两回事。
	 */
	doneTasks: number | null;
	totalTasks: number | null;
	/**
	 * 该项目的证据条数。
	 *
	 * 缺省（`undefined`）时用项目记录自带的 `progress.evidenceCount`；传 `null`
	 * 表示该数字不可得，同样渲染「—」。
	 */
	evidenceCount?: number | null;
	/** 最近一次活动；提供时卡片底部会显示它，方便判断该项目的新旧。 */
	lastActivity?: { title: string; occurredAt: string };
	/**
	 * 提供时卡片右上角显示删除入口。
	 *
	 * 卡片只负责"发起删除请求"，二次确认由调用方用 Dialog 完成——
	 * 这里不弹 `window.confirm`。
	 */
	onDelete?: (project: LearningProject) => void;
	/** 该卡片正在删除：禁用入口并显示加载态，防止重复提交。 */
	deleting?: boolean;
};

/** 派生统计不可得时的占位符：显示「—」，绝不显示 0。 */
const UNKNOWN_VALUE = '—';

export function ProjectCard({
	project,
	doneTasks,
	totalTasks,
	evidenceCount,
	lastActivity,
	onDelete,
	deleting = false,
}: ProjectCardProps) {
	const taskValue =
		doneTasks === null || totalTasks === null
			? UNKNOWN_VALUE
			: `${doneTasks}/${totalTasks}`;

	const resolvedEvidenceCount =
		evidenceCount === undefined ? project.progress.evidenceCount : evidenceCount;

	const evidenceValue =
		resolvedEvidenceCount === null ? UNKNOWN_VALUE : `${resolvedEvidenceCount} 条证据`;
	return (
		<Card size="sm" data-testid="project-card" className="gap-3">
			<CardHeader className="flex flex-row items-start justify-between gap-2">
				<div className="min-w-0 flex-1">
					<CardTitle>
						<Link to={`/projects/${project.id}`} className="hover:underline">
							{project.name}
						</Link>
					</CardTitle>
					<CardDescription className="line-clamp-2">{project.goal}</CardDescription>
					<div className="flex flex-wrap items-center gap-1.5 pt-1.5">
						<Badge variant={projectStatusVariants[project.status]}>
							{projectStatusLabels[project.status]}
						</Badge>
						<Badge variant="outline">{project.subject}</Badge>
						<Badge variant="outline">{evidenceBasisLabels[project.progress.basis]}</Badge>
					</div>
				</div>
				{onDelete ? (
					<Button
						type="button"
						variant="ghost"
						size="icon-xs"
						className="shrink-0 text-text-tertiary hover:text-destructive"
						aria-label={`删除项目 ${project.name}`}
						disabled={deleting}
						onClick={() => onDelete(project)}
						data-testid="project-delete-button"
					>
						{deleting ? (
							<Loader2Icon className="size-3.5 animate-spin" aria-hidden />
						) : (
							<Trash2Icon className="size-3.5" aria-hidden />
						)}
					</Button>
				) : null}
			</CardHeader>

			<CardContent className="flex flex-col gap-2">
				<div className="flex items-center justify-between text-xs">
					<span className="text-text-tertiary">项目进度</span>
					<span className="font-medium tabular-nums">{project.progress.percent}%</span>
				</div>
				<Progress value={project.progress.percent} />
				<p className="text-xs leading-relaxed text-text-tertiary">{project.progress.summary}</p>
			</CardContent>

			<CardFooter className="flex-col items-start gap-1 text-xs text-text-tertiary">
				<div className="flex w-full items-center justify-between gap-2">
					<span>
						任务 {taskValue} 已完成
					</span>
					<span>{evidenceValue}</span>
				</div>
				{lastActivity && (
					<span className="line-clamp-1" data-testid="project-card-last-activity">
						最近活动：{lastActivity.title} · {formatRelativeTime(lastActivity.occurredAt)}
					</span>
				)}
			</CardFooter>
		</Card>
	);
}
