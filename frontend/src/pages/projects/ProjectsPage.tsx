import { FolderKanbanIcon, PlusIcon, SearchIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { QueryErrorState } from '@/components/common/QueryErrorState';
import { SourceNotice } from '@/components/common/SourceNotice';
import { PageContainer } from '@/components/layout/PageContainer';
import { ProjectCard } from '@/components/project/ProjectCard';
import { ProjectFormDialog } from '@/components/project/ProjectFormDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import type { LearningProject, ProjectStatus } from '@/domain/learning';
import {
	useDeleteProject,
	useLearningActivities,
	useLearningProjects,
	useLearningTasks,
} from '@/hooks/use-learning-data';
import { projectStatusLabels } from '@/lib/labels';

type StatusFilter = 'all' | ProjectStatus;

const STATUS_FILTERS: Array<{ value: StatusFilter; label: string }> = [
	{ value: 'all', label: '全部' },
	{ value: 'active', label: projectStatusLabels.active },
	{ value: 'paused', label: projectStatusLabels.paused },
	{ value: 'completed', label: projectStatusLabels.completed },
];

/**
 * 学习项目列表。
 *
 * 项目是学习的入口，因此这张页面必须能回答两个问题：我在学哪些项目、
 * 以及哪一个值得现在打开。筛选与搜索同时作用于状态与名称，命中数量始终
 * 显示在过滤条上，避免出现「不知道是筛选错了还是数据没了」的情况。
 *
 * 页面同时读三个领域（项目 / 任务 / 活动），因此按**三态**渲染：
 * 加载中、失败、空。派生统计（任务完成数、证据条数）在取数失败时显示
 * 「—」，绝不把「没查到」显示成 0。
 */
export function ProjectsPage() {
	const navigate = useNavigate();
	const projectsQuery = useLearningProjects();
	const tasksQuery = useLearningTasks();
	// 项目卡片要显示每个项目最近一条活动，因此一次多取一些（上限 100）。
	const activitiesQuery = useLearningActivities({ limit: 100 });

	const { data: projects = [] } = projectsQuery;
	const { data: tasks = [] } = tasksQuery;
	const { data: activities = [] } = activitiesQuery;

	const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
	const [keyword, setKeyword] = useState('');
	const [createOpen, setCreateOpen] = useState(false);
	/** 待确认删除的项目；`null` 表示没有待确认的操作。 */
	const [pendingDelete, setPendingDelete] = useState<LearningProject | null>(null);
	const deleteProject = useDeleteProject();

	/**
	 * 确认删除。
	 *
	 * 失败时**保留对话框**并提示原因：用户可以直接重试或取消，
	 * 不会出现"点了确认但什么都没发生"的静默失败。
	 */
	const handleConfirmDelete = async (): Promise<void> => {
		if (!pendingDelete) {
			return;
		}
		try {
			await deleteProject.mutateAsync(pendingDelete.id);
			toast.success(`已删除项目「${pendingDelete.name}」`);
			setPendingDelete(null);
		} catch {
			toast.error('删除失败，请稍后重试。');
		}
	};

	const normalizedKeyword = keyword.trim().toLowerCase();

	const filtered = useMemo(
		() =>
			projects.filter((project) => {
				const matchesStatus =
					statusFilter === 'all' || project.status === statusFilter;
				const matchesKeyword =
					normalizedKeyword === '' ||
					project.name.toLowerCase().includes(normalizedKeyword);
				return matchesStatus && matchesKeyword;
			}),
		[projects, statusFilter, normalizedKeyword],
	);

	const countByStatus = (status: StatusFilter) =>
		status === 'all'
			? projects.length
			: projects.filter((project) => project.status === status).length;

	// 项目列表本身没取到时，筛选条上的计数也没有意义——显示「—」而不是 0。
	const countsUnavailable = projectsQuery.isLoading || projectsQuery.isError;

	// 任务 / 活动两个领域在 api 模式下**没有后端接口**，取数必然失败。
	// 这时卡片统计只能降级成「—」，但用户必须看到明确的提示，否则会以为
	// 「这个项目就是没有任务」。文案与是否给出重试入口都由 QueryErrorState
	// 按错误类型决定，这里只负责把失败的查询交出去。
	const failedSideQuery = tasksQuery.isError ? tasksQuery : activitiesQuery.isError ? activitiesQuery : undefined;

	const taskStats = (projectId: string) => {
		const scoped = tasks.filter((task) => task.projectId === projectId);
		return {
			done: scoped.filter((task) => task.status === 'done').length,
			total: scoped.length,
		};
	};

	const lastActivityOf = (projectId: string) => {
		const activity = activities.find((item) => item.projectId === projectId);
		return activity
			? { title: activity.title, occurredAt: activity.occurredAt }
			: undefined;
	};

	const hasFilter = statusFilter !== 'all' || normalizedKeyword !== '';

	const resetFilters = () => {
		setStatusFilter('all');
		setKeyword('');
	};

	return (
		<PageContainer
			title="学习项目"
			description="项目是学习的容器：资源、知识结构、任务、评估与导师会话都挂在项目下面。"
			actions={
				<Button onClick={() => setCreateOpen(true)} data-testid="create-project-button">
					<PlusIcon />
					新建项目
				</Button>
			}
		>
			<div className="flex min-h-0 flex-1 flex-col gap-4">
				<Card size="sm">
					<CardContent className="flex flex-col gap-3">
						<div className="flex flex-col gap-2 sm:flex-row sm:items-center">
							<div className="relative flex-1">
								<SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-text-tertiary" />
								<Input
									value={keyword}
									onChange={(event) => setKeyword(event.target.value)}
									placeholder="搜索项目名称"
									className="pl-8"
									aria-label="搜索项目名称"
									data-testid="project-search-input"
								/>
							</div>
							<div
								className="flex flex-wrap items-center gap-1.5"
								role="group"
								aria-label="按项目状态筛选"
							>
								{STATUS_FILTERS.map((option) => {
									const selected = statusFilter === option.value;
									return (
										<Button
											key={option.value}
											size="sm"
											variant={selected ? 'default' : 'outline'}
											onClick={() => setStatusFilter(option.value)}
											data-testid={`status-filter-${option.value}`}
										>
											{option.label}
											<span className="tabular-nums opacity-70">
												{countsUnavailable ? '—' : countByStatus(option.value)}
											</span>
										</Button>
									);
								})}
								{hasFilter && (
									<Button size="sm" variant="ghost" onClick={resetFilters}>
										清除筛选
									</Button>
								)}
							</div>
						</div>
						<p className="text-xs text-text-tertiary" data-testid="project-list-count">
							{projectsQuery.isError ? (
								'项目列表未能载入'
							) : projectsQuery.isLoading ? (
								'正在加载…'
							) : (
								<>
									共 {projects.length} 个项目
									{hasFilter ? ` · 当前显示 ${filtered.length} 个` : ''}
								</>
							)}
						</p>
					</CardContent>
				</Card>

				{failedSideQuery && !projectsQuery.isError && (
					<QueryErrorState
						error={failedSideQuery.error}
						onRetry={() => void failedSideQuery.refetch()}
					/>
				)}

				{projectsQuery.isLoading ? (
					<div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
						{[0, 1, 2].map((index) => (
							<Skeleton key={index} className="h-44 w-full rounded-xl" />
						))}
					</div>
				) : projectsQuery.isError ? (
					<QueryErrorState
						error={projectsQuery.error}
						onRetry={() => void projectsQuery.refetch()}
					/>
				) : filtered.length === 0 ? (
					<Empty className="py-10" data-testid="project-list-empty">
						<EmptyHeader>
							<EmptyMedia variant="icon">
								<FolderKanbanIcon />
							</EmptyMedia>
							<EmptyTitle>
								{projects.length === 0 ? '还没有学习项目' : '没有符合条件的项目'}
							</EmptyTitle>
							<EmptyDescription>
								{projects.length === 0
									? '创建一个项目，把资源、任务和导师会话都挂到它下面。'
									: '当前的状态筛选与名称搜索没有命中任何项目，试着放宽条件。'}
							</EmptyDescription>
						</EmptyHeader>
						<EmptyContent>
							{projects.length === 0 ? (
								<Button onClick={() => setCreateOpen(true)}>
									<PlusIcon />
									创建第一个项目
								</Button>
							) : (
								<Button variant="outline" onClick={resetFilters}>
									清除筛选条件
								</Button>
							)}
						</EmptyContent>
					</Empty>
				) : (
					<div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
						{filtered.map((project: LearningProject) => {
							const stats = taskStats(project.id);
							// 卡片底部的统计块来自任务 / 活动查询：任一查询失败时，
							// 整块数字都不可信，统一显示「—」，而不是把「没查到」显示成 0。
							const tasksUnavailable = tasksQuery.isError;
							const statsUnavailable = tasksUnavailable || activitiesQuery.isError;
							return (
								<ProjectCard
									key={project.id}
									project={project}
									doneTasks={tasksUnavailable ? null : stats.done}
									totalTasks={tasksUnavailable ? null : stats.total}
									evidenceCount={statsUnavailable ? null : project.progress.evidenceCount}
									lastActivity={
										activitiesQuery.isError ? undefined : lastActivityOf(project.id)
									}
									onDelete={setPendingDelete}
									deleting={
										deleteProject.isPending && pendingDelete?.id === project.id
									}
								/>
							);
						})}
					</div>
				)}

				<SourceNotice
					domains={[
						{ domain: 'projects', name: '项目', error: projectsQuery.error },
						{ domain: 'tasks', name: '任务', error: tasksQuery.error },
						{ domain: 'activities', name: '活动', error: activitiesQuery.error },
					]}
					mockDescription="项目进度与证据条数来自演示数据集，不是真实测量结果。"
				/>
			</div>

			<ProjectFormDialog
				open={createOpen}
				onOpenChange={setCreateOpen}
				onSuccess={(project) => navigate(`/projects/${project.id}`)}
			/>

			<ConfirmDialog
				open={pendingDelete !== null}
				onOpenChange={(open) => {
					if (!open) {
						setPendingDelete(null);
					}
				}}
				title="删除学习项目"
				description={
					pendingDelete
						? `确定删除「${pendingDelete.name}」吗？项目会被永久删除，且无法恢复；` +
							'关联的学习资源本身不会被删除，只是不再属于这个项目。'
						: ''
				}
				onConfirm={handleConfirmDelete}
				pending={deleteProject.isPending}
			/>
		</PageContainer>
	);
}
