import {
	BookOpenIcon,
	ClipboardCheckIcon,
	ListChecksIcon,
	MessagesSquareIcon,
	NetworkIcon,
	PlusIcon,
	TargetIcon,
	TriangleAlertIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { ActivityList } from '@/components/common/ActivityList';
import { StatTile } from '@/components/common/StatTile';
import { KnowledgeNodeDetail } from '@/components/knowledge/KnowledgeNodeDetail';
import { KnowledgeTree } from '@/components/knowledge/KnowledgeTree';
import { ResourceList } from '@/components/resource/ResourceList';
import { TaskList } from '@/components/task/TaskList';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import { Progress } from '@/components/ui/progress';
import { Separator } from '@/components/ui/separator';
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from '@/components/ui/table';
import type { LearningProject } from '@/domain/learning';
import {
	useCompleteLearningTask,
	useLearningActivitiesByProject,
	useLearningAssessmentsByProject,
	useLearningChapters,
	useLearningKnowledgeNodesByProject,
	useLearningProjects,
	useLearningResources,
	useLearningResourcesByProject,
	useLearningTasksByProject,
	useSetLearningTaskStatus,
} from '@/hooks/use-learning-data';
import { formatDate, formatDuration } from '@/lib/format';
import {
	assessmentKindLabels,
	evidenceBasisLabels,
	evidenceBasisVariants,
	resourceTypeLabels,
} from '@/lib/labels';

/* -------------------------------------------------------------------------- */
/* 概览                                                                        */
/* -------------------------------------------------------------------------- */

/**
 * 项目概览。
 *
 * 回答四个问题：这个项目要达成什么、现在到什么程度、最近发生了什么、
 * 下一步该做什么。进度必须与它的证据说明一起出现，否则一个百分比会被
 * 误读成真实掌握度。
 */
export function ProjectOverviewSection({ project }: { project: LearningProject }) {
	const { data: tasks = [] } = useLearningTasksByProject(project.id);
	const { data: activities = [] } = useLearningActivitiesByProject(project.id);
	const { data: assessments = [] } = useLearningAssessmentsByProject(project.id);
	const { data: resources = [] } = useLearningResourcesByProject(project.id);
	const { data: nodes = [] } = useLearningKnowledgeNodesByProject(project.id);
	const { data: projects = [] } = useLearningProjects();

	const doneTasks = tasks.filter((task) => task.status === 'done').length;
	const pendingTasks = tasks.filter((task) => task.status !== 'done').length;
	const evidence = assessments.flatMap((assessment) => assessment.evidence);

	const nextActions = [
		{
			title: '推进待办任务',
			description:
				pendingTasks > 0
					? `还有 ${pendingTasks} 项任务没有完成，预计投入 ${formatDuration(
							tasks
								.filter((task) => task.status !== 'done')
								.reduce((sum, task) => sum + task.estimatedMinutes, 0),
						)}。`
					: '本项目的任务都已完成，可以复盘评估记录。',
			count: pendingTasks,
			to: `/projects/${project.id}/tasks`,
			icon: ListChecksIcon,
		},
		{
			title: '补齐项目资源',
			description:
				resources.length > 0
					? `项目已挂载 ${resources.length} 个资源，可核对来源是否齐全。`
					: '项目还没有关联资源，添加后知识点才能追溯到出处。',
			count: resources.length,
			to: `/projects/${project.id}/resources`,
			icon: BookOpenIcon,
		},
		{
			title: '梳理知识结构',
			description:
				nodes.length > 0
					? `${nodes.length} 个知识点已覆盖，可查看前置关系与掌握情况。`
					: '项目还没有知识点，无法判断学习顺序与掌握程度。',
			count: nodes.length,
			to: `/projects/${project.id}/knowledge`,
			icon: NetworkIcon,
		},
		{
			title: '复盘评估记录',
			description:
				assessments.length > 0
					? `${assessments.length} 次评估记录，每条都能追溯到具体证据。`
					: '还没有评估记录，项目进度缺少可验证的证据支撑。',
			count: assessments.length,
			to: `/projects/${project.id}/assessments`,
			icon: ClipboardCheckIcon,
		},
	];

	return (
		<div className="flex flex-col gap-5">
			<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
				<StatTile
					label="项目进度"
					value={`${project.progress.percent}%`}
					hint={`${project.progress.evidenceCount} 条证据 · ${evidenceBasisLabels[project.progress.basis]}`}
					icon={TargetIcon}
				/>
				<StatTile
					label="任务完成"
					value={`${doneTasks}/${tasks.length}`}
					hint={pendingTasks > 0 ? `还有 ${pendingTasks} 项待办` : '任务已全部完成'}
					icon={ListChecksIcon}
					to={`/projects/${project.id}/tasks`}
				/>
				<StatTile
					label="关联资源"
					value={resources.length}
					hint="保留原始来源与页码"
					icon={BookOpenIcon}
					to={`/projects/${project.id}/resources`}
				/>
				<StatTile
					label="评估记录"
					value={assessments.length}
					hint="每条记录附带证据来源"
					icon={ClipboardCheckIcon}
					to={`/projects/${project.id}/assessments`}
				/>
			</div>

			<div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
				<Card>
					<CardHeader className="border-b">
						<CardTitle>学习目标</CardTitle>
						<CardDescription>这个项目要达成什么。</CardDescription>
					</CardHeader>
					<CardContent className="flex flex-col gap-3">
						<p className="text-sm leading-relaxed">
							{project.goal || '尚未填写学习目标，可以在「编辑项目」里补充。'}
						</p>
						{project.description && (
							<p className="text-sm leading-relaxed text-muted-foreground">
								{project.description}
							</p>
						)}
						<Separator />
						<ItemGroup data-size="sm">
							<Item variant="outline" size="sm">
								<ItemContent>
									<ItemTitle className="text-xs font-normal text-text-tertiary">
										学科领域
									</ItemTitle>
									<ItemDescription className="text-sm font-medium text-foreground">
										{project.subject}
									</ItemDescription>
								</ItemContent>
							</Item>
							<Item variant="outline" size="sm">
								<ItemContent>
									<ItemTitle className="text-xs font-normal text-text-tertiary">
										创建时间
									</ItemTitle>
									<ItemDescription className="text-sm font-medium text-foreground">
										{formatDate(project.createdAt)}
									</ItemDescription>
								</ItemContent>
							</Item>
						</ItemGroup>
					</CardContent>
				</Card>

				<Card>
					<CardHeader className="border-b">
						<CardTitle>学习进展</CardTitle>
						<CardDescription>进度数值与支撑它的证据一起展示。</CardDescription>
					</CardHeader>
					<CardContent className="flex flex-col gap-3">
						<div className="flex items-center gap-3">
							<Progress value={project.progress.percent} className="flex-1" />
							<span className="font-medium tabular-nums">{project.progress.percent}%</span>
							<Badge variant={evidenceBasisVariants[project.progress.basis]}>
								{evidenceBasisLabels[project.progress.basis]}
							</Badge>
						</div>
						<p className="text-sm leading-relaxed text-muted-foreground">
							{project.progress.summary}
						</p>
						<Separator />
						<div className="flex flex-col gap-2">
							<span className="text-xs font-medium text-text-tertiary">支撑证据</span>
							{evidence.length === 0 ? (
								<p className="text-sm text-text-tertiary">
									还没有评估证据。进度数值目前没有可追溯的记录支撑。
								</p>
							) : (
								<ItemGroup data-size="sm">
									{evidence.map((item, index) => (
										<Item key={`${item.source}-${index}`} variant="outline" size="sm">
											<ItemContent>
												<ItemTitle className="text-sm font-normal">
													{item.source}
												</ItemTitle>
												{item.note && (
													<ItemDescription>{item.note}</ItemDescription>
												)}
											</ItemContent>
											<ItemActions className="shrink-0">
												<Badge variant={evidenceBasisVariants[item.basis]}>
													{evidenceBasisLabels[item.basis]}
												</Badge>
											</ItemActions>
										</Item>
									))}
								</ItemGroup>
							)}
						</div>
					</CardContent>
				</Card>
			</div>

			<div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
				<Card>
					<CardHeader className="border-b">
						<CardTitle>下一步做什么</CardTitle>
						<CardDescription>每条建议都会把你带到真正执行它的地方。</CardDescription>
					</CardHeader>
					<CardContent>
						<ItemGroup data-size="sm">
							{nextActions.map((action) => {
								const Icon = action.icon;
								return (
									<Item key={action.title} variant="outline" size="sm" asChild>
										<Link to={action.to}>
											<ItemMedia variant="icon">
												<Icon className="size-4 text-text-tertiary" />
											</ItemMedia>
											<ItemContent>
												<ItemTitle>{action.title}</ItemTitle>
												<ItemDescription>{action.description}</ItemDescription>
											</ItemContent>
											<ItemActions className="shrink-0">
												<Badge variant="outline">{action.count}</Badge>
											</ItemActions>
										</Link>
									</Item>
								);
							})}
							<Item variant="outline" size="sm" asChild>
								<Link to="/mentor">
									<ItemMedia variant="icon">
										<MessagesSquareIcon className="size-4 text-text-tertiary" />
									</ItemMedia>
									<ItemContent>
										<ItemTitle>和 AI 导师讨论</ItemTitle>
										<ItemDescription>
											{project.mentorSessionIds.length > 0
												? `本项目已有 ${project.mentorSessionIds.length} 次导师会话，可以接着聊。`
												: '还没有导师会话，导师是这个项目的协作者而不是独立聊天。'}
										</ItemDescription>
									</ItemContent>
									<ItemActions className="shrink-0">
										<Badge variant="outline">{project.mentorSessionIds.length}</Badge>
									</ItemActions>
								</Link>
							</Item>
						</ItemGroup>
					</CardContent>
				</Card>

				<Card>
					<CardHeader className="border-b">
						<CardTitle>最近发生了什么</CardTitle>
						<CardDescription>本项目的活动记录，按时间倒序。</CardDescription>
					</CardHeader>
					<CardContent>
						<ActivityList
							activities={activities.slice(0, 6)}
							projects={projects}
							emptyTitle="这个项目还没有活动记录"
							emptyDescription="完成一项任务或一次评估后，这里会出现记录。"
						/>
					</CardContent>
				</Card>
			</div>
		</div>
	);
}

/* -------------------------------------------------------------------------- */
/* 资源                                                                        */
/* -------------------------------------------------------------------------- */

/**
 * 项目资源页签。
 *
 * 资源必须保留原始来源：页码只在资料确实提供时显示，模型生成的摘要与
 * 来源信息分开标注。
 */
export function ProjectResourcesSection({ project }: { project: LearningProject }) {
	const { data: resources = [] } = useLearningResourcesByProject(project.id);
	const { data: allResources = [] } = useLearningResources();
	const [addOpen, setAddOpen] = useState(false);

	const candidates = allResources.filter(
		(resource) => !resource.projectIds.includes(project.id),
	);

	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<p className="text-sm text-muted-foreground">
					本项目关联 {resources.length} 个资源，全部保留原始来源信息。
				</p>
				<Button variant="outline" size="sm" onClick={() => setAddOpen(true)}>
					<PlusIcon />
					添加入口
				</Button>
			</div>

			<ResourceList
				resources={resources}
				emptyTitle="这个项目还没有资源"
				emptyDescription="资源会按项目的知识点挂载进来，并保留章节与页码等来源信息。"
			/>

			<Dialog open={addOpen} onOpenChange={setAddOpen}>
				<DialogContent className="sm:max-w-lg">
					<DialogHeader>
						<DialogTitle>添加资源</DialogTitle>
						<DialogDescription>
							资源归属由资源解析流程确定：先在资源库中解析资料，再挂到覆盖该知识点的项目上。
						</DialogDescription>
					</DialogHeader>
					{candidates.length === 0 ? (
						<Empty className="py-6">
							<EmptyHeader>
								<EmptyTitle>资源库里的资源都已挂载</EmptyTitle>
								<EmptyDescription>
									新增资料需要在资源库中解析完成之后才会出现在这里。
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					) : (
						<ItemGroup data-size="sm">
							{candidates.map((resource) => (
								<Item key={resource.id} variant="outline" size="sm">
									<ItemContent>
										<ItemTitle>{resource.title}</ItemTitle>
										<ItemDescription>
											{resource.category} · {resource.sourceName} ·{' '}
											{resourceTypeLabels[resource.type]}
										</ItemDescription>
									</ItemContent>
									<ItemActions className="shrink-0">
										<Badge variant="outline">本轮为展示</Badge>
									</ItemActions>
								</Item>
							))}
						</ItemGroup>
					)}
				</DialogContent>
			</Dialog>
		</div>
	);
}

/* -------------------------------------------------------------------------- */
/* 知识结构                                                                    */
/* -------------------------------------------------------------------------- */

/** 项目知识结构页签：左侧知识树，右侧节点详情。 */
export function ProjectKnowledgeSection({ project }: { project: LearningProject }) {
	const { data: nodes = [] } = useLearningKnowledgeNodesByProject(project.id);
	const { data: chapters = [] } = useLearningChapters();
	const { data: resources = [] } = useLearningResources();

	const [selectedNodeId, setSelectedNodeId] = useState<string | undefined>(undefined);
	const selectedNode = nodes.find((node) => node.id === selectedNodeId) ?? nodes[0];

	const projectChapters = useMemo(
		() =>
			chapters.filter((chapter) =>
				nodes.some((node) => node.chapterId === chapter.id),
			),
		[chapters, nodes],
	);

	if (nodes.length === 0) {
		return (
			<Empty className="py-10">
				<EmptyHeader>
					<EmptyTitle>这个项目还没有知识点</EmptyTitle>
					<EmptyDescription>
						知识结构由项目覆盖的知识点组成。知识点是评估与掌握度的最小单位，
						没有它就无法判断学习顺序。
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}

	return (
		<div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
			<Card>
				<CardHeader className="border-b">
					<CardTitle>知识结构</CardTitle>
					<CardDescription>
						{projectChapters.length} 个章节 · {nodes.length} 个知识点
					</CardDescription>
				</CardHeader>
				<CardContent>
					<KnowledgeTree
						chapters={projectChapters}
						nodes={nodes}
						selectedNodeId={selectedNode?.id}
						onSelectNode={setSelectedNodeId}
					/>
				</CardContent>
			</Card>

			{selectedNode && (
				<KnowledgeNodeDetail
					node={selectedNode}
					nodes={nodes}
					resources={resources}
					onSelectNode={setSelectedNodeId}
				/>
			)}
		</div>
	);
}

/* -------------------------------------------------------------------------- */
/* 任务                                                                        */
/* -------------------------------------------------------------------------- */

/** 项目任务页签：项目内任务列表，可直接切换状态。 */
export function ProjectTasksSection({ project }: { project: LearningProject }) {
	const { data: tasks = [] } = useLearningTasksByProject(project.id);
	const { data: projects = [] } = useLearningProjects();
	const completeTask = useCompleteLearningTask();
	const setStatus = useSetLearningTaskStatus();

	const todo = tasks.filter((task) => task.status === 'todo').length;
	const inProgress = tasks.filter((task) => task.status === 'in-progress').length;
	const done = tasks.filter((task) => task.status === 'done').length;
	const pendingMinutes = tasks
		.filter((task) => task.status !== 'done')
		.reduce((sum, task) => sum + task.estimatedMinutes, 0);

	return (
		<div className="flex flex-col gap-4">
			<p className="text-sm text-muted-foreground">
				「{project.name}」的 {tasks.length} 项任务，状态变更会同步到工作台与学习任务页。
			</p>

			<div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
				<StatTile label="待开始" value={todo} hint="还没有进入的任务" icon={ListChecksIcon} />
				<StatTile
					label="进行中"
					value={inProgress}
					hint="正在推进的任务"
					icon={TargetIcon}
				/>
				<StatTile label="已完成" value={done} hint="本项目累计完成" icon={ClipboardCheckIcon} />
				<StatTile
					label="剩余投入"
					value={formatDuration(pendingMinutes)}
					hint="未完成任务的预计时长"
					icon={TargetIcon}
				/>
			</div>

			<TaskList
				tasks={tasks}
				projects={projects}
				onComplete={(taskId) => completeTask.mutate(taskId)}
				onStatusChange={(taskId, status) => setStatus.mutate({ taskId, status })}
				pendingTaskId={completeTask.isPending ? completeTask.variables : undefined}
				emptyTitle="这个项目还没有任务"
				emptyDescription="任务是把知识结构变成具体行动的地方。"
			/>
		</div>
	);
}

/* -------------------------------------------------------------------------- */
/* 评估                                                                        */
/* -------------------------------------------------------------------------- */

/**
 * 项目评估页签。
 *
 * 只展示已有的评估记录，不负责出题与评分。每条记录都要能追溯到具体证据，
 * 并把「演示记录」与「真实成绩」区分开。
 */
export function ProjectAssessmentsSection({ project }: { project: LearningProject }) {
	const { data: assessments = [] } = useLearningAssessmentsByProject(project.id);
	const { data: nodes = [] } = useLearningKnowledgeNodesByProject(project.id);

	const nodeTitle = (nodeId: string) =>
		nodes.find((node) => node.id === nodeId)?.title ?? nodeId;

	if (assessments.length === 0) {
		return (
			<Empty className="py-10">
				<EmptyHeader>
					<EmptyTitle>还没有评估记录</EmptyTitle>
					<EmptyDescription>
						评估记录是学习证据的来源。没有它，项目进度只能是估算值。
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}

	return (
		<div className="flex flex-col gap-4">
			<Alert>
				<TriangleAlertIcon />
				<AlertTitle>这些是演示记录</AlertTitle>
				<AlertDescription>
					「{project.name}」的 {assessments.length} 条得分来自演示题库，不是真实测验成绩；
					每条记录都标注了证据来源。
				</AlertDescription>
			</Alert>

			<div className="overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>评估</TableHead>
							<TableHead>知识点</TableHead>
							<TableHead className="text-right">得分</TableHead>
							<TableHead>完成时间</TableHead>
							<TableHead>证据来源</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{assessments.map((assessment) => (
							<TableRow key={assessment.id}>
								<TableCell>
									<div className="flex items-center gap-2">
										<span className="font-medium">{assessment.title}</span>
										<Badge variant="outline">
											{assessmentKindLabels[assessment.kind]}
										</Badge>
									</div>
								</TableCell>
								<TableCell className="text-muted-foreground">
									{assessment.knowledgeNodeIds.length === 0
										? '—'
										: assessment.knowledgeNodeIds.map(nodeTitle).join('、')}
								</TableCell>
								<TableCell className="text-right tabular-nums">
									{assessment.score} / {assessment.maxScore}
								</TableCell>
								<TableCell className="text-muted-foreground">
									{formatDate(assessment.completedAt)}
								</TableCell>
								<TableCell>
									<div className="flex flex-col gap-1">
										{assessment.evidence.map((item, index) => (
											<div key={`${item.source}-${index}`} className="flex items-center gap-2">
												<Badge variant={evidenceBasisVariants[item.basis]}>
													{evidenceBasisLabels[item.basis]}
												</Badge>
												<span className="text-xs text-muted-foreground">
													{item.source}
												</span>
											</div>
										))}
									</div>
								</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
			</div>
		</div>
	);
}
