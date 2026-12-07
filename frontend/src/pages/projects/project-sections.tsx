import {
	BookOpenIcon,
	ClipboardCheckIcon,
	ListChecksIcon,
	MessagesSquareIcon,
	NetworkIcon,
	PencilIcon,
	PlusIcon,
	TargetIcon,
	Trash2Icon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

import { AssessmentFormDialog } from '@/components/assessment/AssessmentFormDialog';
import { ActivityList } from '@/components/common/ActivityList';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { QueryErrorState } from '@/components/common/QueryErrorState';
import { SourceNotice } from '@/components/common/SourceNotice';
import { StatTile } from '@/components/common/StatTile';
import { unavailableText } from '@/components/common/unavailable-text';
import { KnowledgeWorkspace } from '@/components/knowledge/KnowledgeWorkspace';
import { ResourceImportButton } from '@/components/resource/ResourceImportButton';
import { ResourceList } from '@/components/resource/ResourceList';
import { WebResourceImportButton } from '@/components/resource/WebResourceImportButton';
import { TaskFormDialog } from '@/components/task/TaskFormDialog';
import { TaskList } from '@/components/task/TaskList';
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
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from '@/components/ui/empty';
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
import type {
	Assessment,
	EvidenceRef,
	LearningProject,
	LearningTask,
} from '@/domain/learning';
import {
	useCompleteLearningTask,
	useDeleteAssessment,
	useDomainAvailability,
	useDeleteTask,
	useLearningActivitiesByProject,
	useLearningAssessmentsByProject,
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
	assessmentStatusLabels,
	evidenceBasisLabels,
	evidenceBasisVariants,
	resourceTypeLabels,
} from '@/lib/labels';

/* -------------------------------------------------------------------------- */
/* 共用工具                                                                    */
/* -------------------------------------------------------------------------- */

/** 查询的可得性：只有这一层判断「有没有取到数」。 */
type QueryAvailability = {
	isLoading: boolean;
	isError: boolean;
	/**
	 * 这一次的取数错误。
	 *
	 * 用来区分两种不同的失败：「该领域还没有后端接口」和「这次请求没成功」。
	 */
	error?: unknown;
};

/**
 * 派生数字的可得性。
 *
 * 取数失败时这个数字是「**没查到**」，不是「实测为 0」；加载中同理。
 * 两种情况都渲染「—」，绝不渲染 0。
 */
function derivedValue<T>(value: T, query: QueryAvailability): T | string {
	if (query.isError || query.isLoading) {
		return '—';
	}
	return value;
}

/** 加载中的措辞。 */
const LOADING_TEXT = '正在加载…';

/* -------------------------------------------------------------------------- */
/* 概览                                                                        */
/* -------------------------------------------------------------------------- */

/**
 * 项目概览。
 *
 * 回答四个问题：这个项目要达成什么、现在到什么程度、最近发生了什么、
 * 下一步该做什么。进度必须与它的证据说明一起出现，否则一个百分比会被
 * 误读成真实掌握度。
 *
 * 概览聚合了任务、活动、评估、资源与知识点五个领域，每个领域各自取数：
 * 任何一个领域取数失败，都只影响它自己那一块——那一块显示「—」或错误态，
 * 其余部分照常展示，绝不把「没查到」写成「0」或「都已完成」。
 */
export function ProjectOverviewSection({ project }: { project: LearningProject }) {
	const tasksQuery = useLearningTasksByProject(project.id);
	const activitiesQuery = useLearningActivitiesByProject(project.id);
	const assessmentsQuery = useLearningAssessmentsByProject(project.id);
	const resourcesQuery = useLearningResourcesByProject(project.id);
	const nodesQuery = useLearningKnowledgeNodesByProject(project.id);
	const projectsQuery = useLearningProjects();

	const { data: tasks = [] } = tasksQuery;
	const { data: activities = [] } = activitiesQuery;
	const { data: assessments = [] } = assessmentsQuery;
	const { data: resources = [] } = resourcesQuery;
	const { data: nodes = [] } = nodesQuery;
	const { data: projects = [] } = projectsQuery;

	const doneTasks = tasks.filter((task) => task.status === 'done').length;
	const pendingTasks = tasks.filter((task) => task.status !== 'done').length;
	// 证据的 basis 跟随**数据源**：演示评估不能标成「实测记录」。
	const assessmentsSource = useDomainAvailability('assessments');
	const evidenceBasis: EvidenceRef['basis'] =
		assessmentsSource === 'mock' ? 'mock' : 'recorded';
	const completedAssessments = assessments.filter(
		(assessment) => assessment.status === 'completed',
	);
	// 证据由已完成评估派生：来源与得分都是真实作答算出来的，不是模型总结。
	const evidence: EvidenceRef[] = completedAssessments
		.filter(
			(assessment) =>
				assessment.score !== undefined && assessment.maxScore !== undefined,
		)
		.map((assessment) => ({
			basis: evidenceBasis,
			source: `评估「${assessment.title}」`,
			note: `答对 ${assessment.score} / ${assessment.maxScore} 分`,
		}));

	const nextActions = [
		{
			title: '推进待办任务',
			description: tasksQuery.isError
				? unavailableText(tasksQuery.error)
				: tasksQuery.isLoading
					? LOADING_TEXT
					: pendingTasks > 0
						? `还有 ${pendingTasks} 项任务没有完成，预计投入 ${formatDuration(
								tasks
									.filter((task) => task.status !== 'done')
									.reduce((sum, task) => sum + task.estimatedMinutes, 0),
							)}。`
						: '本项目的任务都已完成，可以复盘评估记录。',
			count: derivedValue(pendingTasks, tasksQuery),
			to: `/projects/${project.id}/tasks`,
			icon: ListChecksIcon,
		},
		{
			title: '补齐项目资源',
			description: resourcesQuery.isError
				? unavailableText(resourcesQuery.error)
				: resourcesQuery.isLoading
					? LOADING_TEXT
					: resources.length > 0
						? `项目已挂载 ${resources.length} 个资源，可核对来源是否齐全。`
						: '项目还没有关联资源，添加后知识点才能追溯到出处。',
			count: derivedValue(resources.length, resourcesQuery),
			to: `/projects/${project.id}/resources`,
			icon: BookOpenIcon,
		},
		{
			title: '梳理知识结构',
			description: nodesQuery.isError
				? unavailableText(nodesQuery.error)
				: nodesQuery.isLoading
					? LOADING_TEXT
					: nodes.length > 0
						? `${nodes.length} 个知识点已覆盖，可查看前置关系与掌握情况。`
						: '项目还没有知识点，无法判断学习顺序与掌握程度。',
			count: derivedValue(nodes.length, nodesQuery),
			to: `/projects/${project.id}/knowledge`,
			icon: NetworkIcon,
		},
		{
			title: '复盘评估记录',
			description: assessmentsQuery.isError
				? unavailableText(assessmentsQuery.error)
				: assessmentsQuery.isLoading
					? LOADING_TEXT
					: assessments.length > 0
						? `${assessments.length} 次评估记录，每条都能追溯到具体证据。`
						: '还没有评估记录，项目进度缺少可验证的证据支撑。',
			count: derivedValue(assessments.length, assessmentsQuery),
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
					value={derivedValue(`${doneTasks}/${tasks.length}`, tasksQuery)}
					hint={
						tasksQuery.isError
							? unavailableText(tasksQuery.error)
							: tasksQuery.isLoading
								? LOADING_TEXT
								: pendingTasks > 0
									? `还有 ${pendingTasks} 项待办`
									: '任务已全部完成'
					}
					icon={ListChecksIcon}
					to={`/projects/${project.id}/tasks`}
				/>
				<StatTile
					label="关联资源"
					value={derivedValue(resources.length, resourcesQuery)}
					hint="保留原始来源与页码"
					icon={BookOpenIcon}
					to={`/projects/${project.id}/resources`}
				/>
				<StatTile
					label="评估记录"
					value={derivedValue(assessments.length, assessmentsQuery)}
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
							{assessmentsQuery.isError ? (
								<QueryErrorState
									error={assessmentsQuery.error}
									onRetry={() => void assessmentsQuery.refetch()}
								/>
							) : assessmentsQuery.isLoading ? (
								<p className="text-sm text-text-tertiary">{LOADING_TEXT}</p>
							) : evidence.length === 0 ? (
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
								<Link to={`/mentor?project=${encodeURIComponent(project.id)}`}>
									<ItemMedia variant="icon">
										<MessagesSquareIcon className="size-4 text-text-tertiary" />
									</ItemMedia>
									<ItemContent>
										<ItemTitle>和 AI 导师讨论</ItemTitle>
										<ItemDescription>
											{project.relationsAvailability.mentorSessionIds !== 'available'
												? '导师会话关系暂不可用。'
												: project.mentorSessionIds.length > 0
													? `本项目已有 ${project.mentorSessionIds.length} 次导师会话，可以接着聊。`
													: '还没有导师会话，导师是这个项目的协作者而不是独立聊天。'}
										</ItemDescription>
									</ItemContent>
									<ItemActions className="shrink-0">
										<Badge variant="outline">
											{project.relationsAvailability.mentorSessionIds === 'available'
												? project.mentorSessionIds.length
												: '—'}
										</Badge>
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
						{activitiesQuery.isLoading ? (
							<p className="text-sm text-text-tertiary" data-testid="overview-activities-loading">
								{LOADING_TEXT}
							</p>
						) : activitiesQuery.isError ? (
							<QueryErrorState
								error={activitiesQuery.error}
								onRetry={() => void activitiesQuery.refetch()}
							/>
						) : (
							<ActivityList
								activities={activities.slice(0, 6)}
								projects={projects}
								emptyTitle="这个项目还没有活动记录"
								emptyDescription="完成一项任务或一次评估后，这里会出现记录。"
							/>
						)}
					</CardContent>
				</Card>
			</div>

			{/* 概览同时消费五个领域，来源必须逐领域标注。 */}
			<SourceNotice
				domains={[
					{ domain: 'projects', name: '项目', error: projectsQuery.error },
					{ domain: 'tasks', name: '任务', error: tasksQuery.error },
					{ domain: 'assessments', name: '评估', error: assessmentsQuery.error },
					{ domain: 'resources', name: '资源', error: resourcesQuery.error },
					{ domain: 'knowledge', name: '知识结构', error: nodesQuery.error },
					{ domain: 'activities', name: '活动', error: activitiesQuery.error },
				]}
				mockDescription="本页的项目、任务、评估、资源、知识点与活动都来自演示数据集。"
			/>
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
	const resourcesQuery = useLearningResourcesByProject(project.id);
	const allResourcesQuery = useLearningResources();
	const { data: resources = [] } = resourcesQuery;
	const { data: allResources = [] } = allResourcesQuery;
	const [addOpen, setAddOpen] = useState(false);

	const candidates = allResources.filter(
		(resource) => !resource.projectIds.includes(project.id),
	);

	if (resourcesQuery.isError) {
		return (
			<QueryErrorState
				error={resourcesQuery.error}
				onRetry={() => void resourcesQuery.refetch()}
			/>
		);
	}

	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<p className="text-sm text-muted-foreground">
					{resourcesQuery.isLoading
						? LOADING_TEXT
						: `本项目关联 ${resources.length} 个资源，全部保留原始来源信息。`}
				</p>
				<div className="flex flex-wrap items-center gap-2">
					<ResourceImportButton projectId={project.id} />
					<WebResourceImportButton projectId={project.id} />
					<Button variant="outline" size="sm" onClick={() => setAddOpen(true)}>
						<PlusIcon />
						添加入口
					</Button>
				</div>
			</div>

			{resourcesQuery.isLoading ? (
				<p className="text-sm text-text-tertiary">{LOADING_TEXT}</p>
			) : (
				<ResourceList
					resources={resources}
					emptyTitle="这个项目还没有资源"
					emptyDescription="资源会按项目的知识点挂载进来，并保留章节与页码等来源信息。"
				/>
			)}

			<Dialog open={addOpen} onOpenChange={setAddOpen}>
				<DialogContent className="sm:max-w-lg">
					<DialogHeader>
						<DialogTitle>添加资源</DialogTitle>
						<DialogDescription>
							可以在资源库编辑已有资源的项目关联，也可以在本页导入本地文件。
						</DialogDescription>
					</DialogHeader>
					{allResourcesQuery.isError ? (
						<QueryErrorState
							error={allResourcesQuery.error}
							onRetry={() => void allResourcesQuery.refetch()}
						/>
					) : allResourcesQuery.isLoading ? (
						<p className="text-sm text-text-tertiary">{LOADING_TEXT}</p>
					) : candidates.length === 0 ? (
						<Empty className="py-6">
							<EmptyHeader>
								<EmptyTitle>资源库里的资源都已挂载</EmptyTitle>
								<EmptyDescription>
									你可以在项目页直接导入新的资料。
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

/**
 * 项目知识结构页签。
 *
 * 与全局知识结构页共用同一个工作区组件（`KnowledgeWorkspace`），只是固定了
 * 项目：章节与节点由服务端按项目过滤，新建默认落到本项目。任何一次取数失败
 * 都走错误态，不把「没查到」说成「这个项目还没有知识点」。
 */
export function ProjectKnowledgeSection({ project }: { project: LearningProject }) {
	return <KnowledgeWorkspace project={project} />;
}

/* -------------------------------------------------------------------------- */
/* 任务                                                                        */
/* -------------------------------------------------------------------------- */

/**
 * 项目任务页签：项目内任务列表，可直接新建、切换状态、编辑与删除。
 *
 * 任务查询失败时整页签走错误态：不能显示「0 项任务」或「这个项目还没有
 * 任务」——那是把「没查到」说成了「实测为 0」。
 */
export function ProjectTasksSection({ project }: { project: LearningProject }) {
	const tasksQuery = useLearningTasksByProject(project.id);
	const projectsQuery = useLearningProjects();
	const { data: tasks = [] } = tasksQuery;
	const { data: projects = [] } = projectsQuery;
	const completeTask = useCompleteLearningTask();
	const setStatus = useSetLearningTaskStatus();
	const deleteTask = useDeleteTask();

	const [formOpen, setFormOpen] = useState(false);
	const [editingTask, setEditingTask] = useState<LearningTask | null>(null);
	const [pendingDelete, setPendingDelete] = useState<LearningTask | null>(null);

	const todo = tasks.filter((task) => task.status === 'todo').length;
	const inProgress = tasks.filter((task) => task.status === 'in-progress').length;
	const done = tasks.filter((task) => task.status === 'done').length;
	const pendingMinutes = tasks
		.filter((task) => task.status !== 'done')
		.reduce((sum, task) => sum + task.estimatedMinutes, 0);

	const openCreate = () => {
		setEditingTask(null);
		setFormOpen(true);
	};

	const openEdit = (task: LearningTask) => {
		setEditingTask(task);
		setFormOpen(true);
	};

	const confirmDelete = async (): Promise<void> => {
		if (!pendingDelete) {
			return;
		}
		try {
			await deleteTask.mutateAsync(pendingDelete.id);
			toast.success('任务已删除');
			setPendingDelete(null);
		} catch {
			toast.error('删除失败，请稍后重试。');
		}
	};

	if (tasksQuery.isError) {
		return (
			<QueryErrorState
				error={tasksQuery.error}
				onRetry={() => void tasksQuery.refetch()}
			/>
		);
	}

	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<p className="text-sm text-muted-foreground">
					{tasksQuery.isLoading
						? LOADING_TEXT
						: `「${project.name}」的 ${tasks.length} 项任务，状态变更会同步到工作台与学习任务页。`}
				</p>
				<Button variant="outline" size="sm" onClick={openCreate}>
					<PlusIcon />
					新建任务
				</Button>
			</div>

			<div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
				<StatTile
					label="待开始"
					value={derivedValue(todo, tasksQuery)}
					hint="还没有进入的任务"
					icon={ListChecksIcon}
				/>
				<StatTile
					label="进行中"
					value={derivedValue(inProgress, tasksQuery)}
					hint="正在推进的任务"
					icon={TargetIcon}
				/>
				<StatTile
					label="已完成"
					value={derivedValue(done, tasksQuery)}
					hint="本项目累计完成"
					icon={ClipboardCheckIcon}
				/>
				<StatTile
					label="剩余投入"
					value={derivedValue(formatDuration(pendingMinutes), tasksQuery)}
					hint="未完成任务的预计时长"
					icon={TargetIcon}
				/>
			</div>

			{tasksQuery.isLoading ? (
				<p className="text-sm text-text-tertiary">{LOADING_TEXT}</p>
			) : (
				<TaskList
					tasks={tasks}
					projects={projects}
					onComplete={(taskId) => completeTask.mutate(taskId)}
					onStatusChange={(taskId, status) => setStatus.mutate({ taskId, status })}
					onEdit={openEdit}
					onDelete={(task) => setPendingDelete(task)}
					pendingTaskId={completeTask.isPending ? completeTask.variables : undefined}
					emptyTitle="这个项目还没有任务"
					emptyDescription="任务是把知识结构变成具体行动的地方。"
				/>
			)}

			<SourceNotice
				domains={[{ domain: 'tasks', name: '任务', error: tasksQuery.error }]}
				mockDescription={`「${project.name}」的任务来自演示数据集，修改不会写到后端。`}
			/>

			<TaskFormDialog
				open={formOpen}
				onOpenChange={setFormOpen}
				task={editingTask}
				defaultProjectId={project.id}
			/>

			<ConfirmDialog
				open={pendingDelete !== null}
				onOpenChange={(open) => {
					if (!open) {
						setPendingDelete(null);
					}
				}}
				title="删除任务"
				description={
					pendingDelete ? `确定删除「${pendingDelete.title}」吗？此操作不可撤销。` : ''
				}
				onConfirm={confirmDelete}
				pending={deleteTask.isPending}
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
 * 评估从创建到结果是一个真实流程：草稿可以编辑与作答，提交后冻结并形成学习
 * 证据；覆盖的知识点会按证据更新掌握度。这里只做「列表 + 入口」，作答与结果在
 * `/assessments/:id`，避免把整条流程塞进页签。
 *
 * 取数失败时走错误态，不把「没查到」说成「还没有评估」。
 */
export function ProjectAssessmentsSection({ project }: { project: LearningProject }) {
	const assessmentsQuery = useLearningAssessmentsByProject(project.id);
	const nodesQuery = useLearningKnowledgeNodesByProject(project.id);
	const { data: assessments = [] } = assessmentsQuery;
	const { data: nodes = [] } = nodesQuery;
	const deleteAssessment = useDeleteAssessment();
	const [searchParams] = useSearchParams();
	const prefillNodeId = searchParams.get('nodeId') ?? '';
	const createRequested = searchParams.get('create') === '1';
	const createOpened = useRef(false);
	const defaultNodeIds = useMemo(
		() => (prefillNodeId ? [prefillNodeId] : []),
		[prefillNodeId],
	);

	const [formOpen, setFormOpen] = useState(false);
	const [editingAssessment, setEditingAssessment] = useState<Assessment | null>(null);
	const [pendingDelete, setPendingDelete] = useState<Assessment | null>(null);

	const nodeTitle = (nodeId: string) =>
		nodes.find((node) => node.id === nodeId)?.title ?? '知识点暂不可用';

	const openCreate = () => {
		setEditingAssessment(null);
		setFormOpen(true);
	};

	useEffect(() => {
		if (createRequested && !createOpened.current) {
			createOpened.current = true;
			setEditingAssessment(null);
			setFormOpen(true);
		}
	}, [createRequested]);

	const openEdit = (assessment: Assessment) => {
		setEditingAssessment(assessment);
		setFormOpen(true);
	};

	const confirmDelete = async (): Promise<void> => {
		if (!pendingDelete) {
			return;
		}
		try {
			await deleteAssessment.mutateAsync(pendingDelete.id);
			toast.success('评估已删除');
			setPendingDelete(null);
		} catch {
			toast.error('删除失败，请稍后重试。');
		}
	};

	if (assessmentsQuery.isError) {
		return (
			<QueryErrorState
				error={assessmentsQuery.error}
				onRetry={() => void assessmentsQuery.refetch()}
			/>
		);
	}

	if (assessmentsQuery.isLoading || nodesQuery.isLoading) {
		return <p className="text-sm text-text-tertiary">{LOADING_TEXT}</p>;
	}

	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<p className="text-sm text-muted-foreground">
					{assessments.length === 0
						? `「${project.name}」还没有评估。创建一次评估，作答后结果会成为学习证据。`
						: `「${project.name}」共有 ${assessments.length} 次评估；提交后的评分会更新知识点的掌握度。`}
				</p>
				<Button variant="outline" size="sm" onClick={openCreate} data-testid="assessment-create">
					<PlusIcon />
					新建评估
				</Button>
			</div>

			{assessments.length === 0 ? (
				<Empty className="py-10" data-testid="assessment-list-empty">
					<EmptyHeader>
						<EmptyTitle>还没有评估记录</EmptyTitle>
						<EmptyDescription>
							评估记录是学习证据的来源。没有它，知识点只能停留在「未评估」。
						</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<Button variant="outline" onClick={openCreate}>
							创建第一个评估
						</Button>
					</EmptyContent>
				</Empty>
			) : (
				<div className="overflow-x-auto rounded-xl bg-card ring-1 ring-foreground/10">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>评估</TableHead>
								<TableHead>知识点</TableHead>
								<TableHead>状态</TableHead>
								<TableHead className="text-right">得分</TableHead>
								<TableHead>完成时间</TableHead>
								<TableHead className="text-right">操作</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{assessments.map((assessment) => {
								const completed = assessment.status === 'completed';
								return (
									<TableRow key={assessment.id} data-testid="assessment-row">
										<TableCell>
											<div className="flex items-center gap-2">
												<span className="font-medium">{assessment.title}</span>
												<Badge variant="outline">
													{assessmentKindLabels[assessment.kind]}
												</Badge>
											</div>
											<span className="text-xs text-text-tertiary">
												{assessment.questionCount} 道题
											</span>
										</TableCell>
										<TableCell className="text-muted-foreground">
											{assessment.knowledgeNodeIds.length === 0
												? '—'
												: assessment.knowledgeNodeIds.map(nodeTitle).join('、')}
										</TableCell>
										<TableCell>
											<Badge variant={completed ? 'secondary' : 'outline'}>
												{assessmentStatusLabels[assessment.status]}
											</Badge>
										</TableCell>
										<TableCell className="text-right tabular-nums">
											{completed &&
											assessment.score !== undefined &&
											assessment.maxScore !== undefined
												? `${assessment.score} / ${assessment.maxScore}`
												: '—'}
										</TableCell>
										<TableCell className="text-muted-foreground">
											{assessment.completedAt
												? formatDate(assessment.completedAt)
												: '未提交'}
										</TableCell>
										<TableCell>
											<div className="flex flex-wrap items-center justify-end gap-1">
												<Button variant="outline" size="sm" asChild>
													<Link to={`/assessments/${assessment.id}`}>
														{completed ? '查看结果' : '开始作答'}
													</Link>
												</Button>
												{!completed ? (
													<Button
														variant="ghost"
														size="icon-xs"
														className="text-text-tertiary hover:text-foreground"
														aria-label={`编辑「${assessment.title}」`}
														onClick={() => openEdit(assessment)}
													>
														<PencilIcon className="size-3.5" aria-hidden />
													</Button>
												) : null}
												<Button
													variant="ghost"
													size="icon-xs"
													className="text-text-tertiary hover:text-destructive"
													aria-label={`删除「${assessment.title}」`}
													onClick={() => setPendingDelete(assessment)}
												>
													<Trash2Icon className="size-3.5" aria-hidden />
												</Button>
											</div>
										</TableCell>
									</TableRow>
								);
							})}
						</TableBody>
					</Table>
				</div>
			)}

			<SourceNotice
				domains={[
					{ domain: 'assessments', name: '评估', error: assessmentsQuery.error },
					// 列表里的知识点标题来自知识结构领域。
					{ domain: 'knowledge', name: '知识点', error: nodesQuery.error },
				]}
				mockDescription={`「${project.name}」的评估来自演示数据集，不是真实测验成绩。`}
			/>

			<AssessmentFormDialog
				open={formOpen}
				onOpenChange={setFormOpen}
				projectId={project.id}
				assessment={editingAssessment}
				defaultNodeIds={defaultNodeIds}
			/>

			<ConfirmDialog
				open={pendingDelete !== null}
				onOpenChange={(open) => {
					if (!open) {
						setPendingDelete(null);
					}
				}}
				title="删除评估"
				description={
					pendingDelete
						? `确定删除「${pendingDelete.title}」吗？它的题目与作答记录会一并删除，相关知识点会失去这条证据。此操作不可撤销。`
						: ''
				}
				onConfirm={confirmDelete}
				pending={deleteAssessment.isPending}
			/>
		</div>
	);
}
