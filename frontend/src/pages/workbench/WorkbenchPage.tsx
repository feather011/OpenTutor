import {
	ArrowRightIcon,
	CalendarDaysIcon,
	CircleCheckIcon,
	ClipboardListIcon,
	FolderKanbanIcon,
	MessagesSquareIcon,
	TriangleAlertIcon,
} from 'lucide-react';
import { Link } from 'react-router-dom';

import { ActivityList } from '@/components/common/ActivityList';
import { StatTile } from '@/components/common/StatTile';
import { PageContainer } from '@/components/layout/PageContainer';
import { ProjectCard } from '@/components/project/ProjectCard';
import { TaskList } from '@/components/task/TaskList';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Item, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@/components/ui/item';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import {
	useCompleteLearningTask,
	useLearnerProfile,
	useLearningActivities,
	useLearningAssessments,
	useLearningProjects,
	useLearningTasks,
} from '@/hooks/use-learning-data';
import { formatDuration, formatFullDate, greetingFor, timestampDaysAgo } from '@/lib/format';
import { evidenceBasisLabels } from '@/lib/labels';

/**
 * 工作台。
 *
 * 围绕三个问题组织：**正在学习什么**（项目概览）、**进展如何**（进度与统计）、
 * **下一步做什么**（待办任务与快捷入口）。
 *
 * 数据全部来自共享的数据层，因此这里的计数与任务页、项目页看到的始终一致；
 * 所有派生数值都标注为演示数据，不冒充真实测量结果。
 */
export function WorkbenchPage() {
	const { data: profile } = useLearnerProfile();
	const { data: projects = [], isLoading: projectsLoading } = useLearningProjects();
	const { data: tasks = [], isLoading: tasksLoading } = useLearningTasks();
	const { data: activities = [], isLoading: activitiesLoading } = useLearningActivities();
	const { data: assessments = [] } = useLearningAssessments();
	const completeTask = useCompleteLearningTask();

	// 最近更新的项目排在前面：新建的项目会立刻出现在工作台上。
	const activeProjects = projects
		.filter((project) => project.status === 'active')
		.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
	const pendingTasks = tasks.filter((task) => task.status !== 'done');
	const doneTasks = tasks.filter((task) => task.status === 'done');
	const pendingMinutes = pendingTasks.reduce((sum, task) => sum + task.estimatedMinutes, 0);

	const weekAgo = timestampDaysAgo(7);
	const doneThisWeek = doneTasks.filter(
		(task) => task.completedAt && new Date(task.completedAt).getTime() >= weekAgo,
	);
	const evidenceCount = assessments.length + doneTasks.length;

	const taskStatsFor = (projectId: string) => {
		const scoped = tasks.filter((task) => task.projectId === projectId);
		return {
			done: scoped.filter((task) => task.status === 'done').length,
			total: scoped.length,
		};
	};

	const focusProject = activeProjects[0] ?? projects[0];
	const displayName = profile?.displayName ?? '学习者';

	return (
		<PageContainer
			title="工作台"
			description="正在学习什么 · 进展如何 · 下一步做什么"
		>
			<div className="flex min-h-0 flex-1 flex-col gap-5">
				<Alert>
					<TriangleAlertIcon />
					<AlertTitle>当前为演示数据集</AlertTitle>
					<AlertDescription>
						页面上的进度、掌握度与学习时长都是模拟值，用于展示信息结构，**不是**真实测量结果。
					</AlertDescription>
				</Alert>

				{/* 欢迎区 */}
				<Card>
					<CardHeader>
						<CardDescription>{formatFullDate()}</CardDescription>
						<CardTitle className="text-xl">
							{greetingFor()}，{displayName}
						</CardTitle>
					</CardHeader>
					<CardContent className="flex flex-col gap-4">
						<p className="text-sm text-muted-foreground">
							今天有 <span className="font-medium text-foreground">{pendingTasks.length}</span> 项待办，
							预计需要{' '}
							<span className="font-medium text-foreground">
								{formatDuration(pendingMinutes)}
							</span>
							；每日目标是 {profile ? formatDuration(profile.dailyGoalMinutes) : '—'}。
							{activeProjects.length > 0 && (
								<>
									{' '}
									当前进行中的项目是{' '}
									<span className="font-medium text-foreground">
										{activeProjects.length} 个
									</span>
									。
								</>
							)}
						</p>
						<div className="flex flex-wrap items-center gap-2">
							{focusProject && (
								<Button size="sm" asChild>
									<Link to={`/projects/${focusProject.id}`}>
										继续学习「{focusProject.name}」
										<ArrowRightIcon />
									</Link>
								</Button>
							)}
							<Button size="sm" variant="outline" asChild>
								<Link to="/plan">
									<CalendarDaysIcon />
									查看学习计划
								</Link>
							</Button>
							<Button size="sm" variant="outline" asChild>
								<Link to="/mentor">
									<MessagesSquareIcon />
									打开 AI 导师
								</Link>
							</Button>
						</div>
					</CardContent>
				</Card>

				{/* 统计块 */}
				<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
					<StatTile
						label="进行中的项目"
						value={projectsLoading ? '—' : activeProjects.length}
						hint={`共 ${projects.length} 个项目 · 演示数据`}
						icon={FolderKanbanIcon}
						to="/projects"
					/>
					<StatTile
						label="待办任务"
						value={tasksLoading ? '—' : pendingTasks.length}
						hint={`预计 ${formatDuration(pendingMinutes)} · 演示数据`}
						icon={ClipboardListIcon}
						to="/tasks"
					/>
					<StatTile
						label="本周已完成"
						value={tasksLoading ? '—' : doneThisWeek.length}
						hint={`累计完成 ${doneTasks.length} 项 · 演示数据`}
						icon={CircleCheckIcon}
						to="/tasks"
					/>
					<StatTile
						label="学习证据"
						value={evidenceCount}
						hint={`${assessments.length} 条评估 + ${doneTasks.length} 项已完成任务 · 演示数据`}
						icon={CircleCheckIcon}
					/>
				</div>

				{/* 学习项目概览 */}
				<Card>
					<CardHeader className="border-b">
						<CardTitle>正在学习什么</CardTitle>
						<CardDescription>进行中的学习项目及其证据说明。</CardDescription>
						<div className="col-start-2 row-span-2 row-start-1 self-start justify-self-end">
							<Button variant="ghost" size="sm" asChild>
								<Link to="/projects">
									查看全部
									<ArrowRightIcon />
								</Link>
							</Button>
						</div>
					</CardHeader>
					<CardContent>
						{projectsLoading ? (
							<div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
								{[0, 1, 2].map((index) => (
									<Skeleton key={index} className="h-44 w-full rounded-xl" />
								))}
							</div>
						) : (
							<div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
								{activeProjects.slice(0, 3).map((project) => {
									const stats = taskStatsFor(project.id);
									return (
										<ProjectCard
											key={project.id}
											project={project}
											doneTasks={stats.done}
											totalTasks={stats.total}
										/>
									);
								})}
							</div>
						)}
					</CardContent>
				</Card>

				{/* 待办任务 + 学习进度 */}
				<div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
					<Card>
						<CardHeader className="border-b">
							<CardTitle>下一步做什么</CardTitle>
							<CardDescription>跨项目的待办任务，勾选即可标记完成。</CardDescription>
							<div className="col-start-2 row-span-2 row-start-1 self-start justify-self-end">
								<Button variant="ghost" size="sm" asChild>
									<Link to="/tasks">
										查看全部
										<ArrowRightIcon />
									</Link>
								</Button>
							</div>
						</CardHeader>
						<CardContent>
							<TaskList
								tasks={pendingTasks.slice(0, 6)}
								projects={projects}
								onComplete={(taskId) => completeTask.mutate(taskId)}
								pendingTaskId={completeTask.isPending ? completeTask.variables : undefined}
								emptyTitle="没有待办任务"
								emptyDescription="当前项目下所有任务都已完成。"
							/>
						</CardContent>
					</Card>

					<Card>
						<CardHeader className="border-b">
							<CardTitle>进展如何</CardTitle>
							<CardDescription>每个项目的进度与支撑它的证据。</CardDescription>
							<div className="col-start-2 row-span-2 row-start-1 self-start justify-self-end">
								<Button variant="ghost" size="sm" asChild>
									<Link to="/projects">
										查看全部
										<ArrowRightIcon />
									</Link>
								</Button>
							</div>
						</CardHeader>
						<CardContent>
							<ItemGroup data-size="sm">
								{activeProjects.slice(0, 4).map((project) => {
									const stats = taskStatsFor(project.id);
									return (
										<Item key={project.id} variant="outline" size="sm" asChild>
											<Link to={`/projects/${project.id}`}>
												<ItemContent>
													<ItemTitle>{project.name}</ItemTitle>
													<ItemDescription className="line-clamp-2">
														{project.progress.summary}
													</ItemDescription>
													<div className="mt-1 flex items-center gap-2">
														<Progress value={project.progress.percent} className="flex-1" />
														<span className="text-xs font-medium tabular-nums">
															{project.progress.percent}%
														</span>
														<Badge variant="outline">
															{evidenceBasisLabels[project.progress.basis]}
														</Badge>
													</div>
													<span className="text-xs text-text-tertiary">
														任务 {stats.done}/{stats.total} 已完成 · {project.progress.evidenceCount}{' '}
														条证据
													</span>
												</ItemContent>
											</Link>
										</Item>
									);
								})}
							</ItemGroup>
						</CardContent>
					</Card>
				</div>

				{/* 最近学习活动 */}
				<Card>
					<CardHeader className="border-b">
						<CardTitle>最近发生了什么</CardTitle>
						<CardDescription>按时间倒序排列的学习活动，点击可回到对应项目。</CardDescription>
					</CardHeader>
					<CardContent>
						{activitiesLoading ? (
							<div className="flex flex-col gap-2">
								{[0, 1, 2, 3].map((index) => (
									<Skeleton key={index} className="h-12 w-full rounded-lg" />
								))}
							</div>
						) : (
							<ActivityList
								activities={activities.slice(0, 6)}
								projects={projects}
								emptyTitle="还没有学习活动"
							/>
						)}
					</CardContent>
				</Card>
			</div>
		</PageContainer>
	);
}
