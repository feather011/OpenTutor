import { Link } from 'react-router-dom';

import { Badge } from '@/components/ui/badge';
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
	/** 该项目已完成 / 总任务数。 */
	doneTasks: number;
	totalTasks: number;
	/** 最近一次活动；提供时卡片底部会显示它，方便判断该项目的新旧。 */
	lastActivity?: { title: string; occurredAt: string };
};

export function ProjectCard({ project, doneTasks, totalTasks, lastActivity }: ProjectCardProps) {
	return (
		<Card size="sm" data-testid="project-card" className="gap-3">
			<CardHeader>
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
						任务 {doneTasks}/{totalTasks} 已完成
					</span>
					<span>{project.progress.evidenceCount} 条证据</span>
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
