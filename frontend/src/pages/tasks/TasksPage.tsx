import { ClipboardListIcon, FolderKanbanIcon, ListChecksIcon, CircleCheckIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { QueryErrorState } from '@/components/common/QueryErrorState';
import { resolveDomainDisplayState } from '@/components/common/source-state';
import { SourceNotice } from '@/components/common/SourceNotice';
import { StatTile } from '@/components/common/StatTile';
import { PageContainer } from '@/components/layout/PageContainer';
import { TaskFormDialog } from '@/components/task/TaskFormDialog';
import { TaskList } from '@/components/task/TaskList';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from '@/components/ui/empty';
import type { LearningTask, TaskStatus } from '@/domain/learning';
import {
	useCompleteLearningTask,
	useDeleteTask,
	useDomainAvailability,
	useLearningProjects,
	useLearningTasks,
	useSetLearningTaskStatus,
} from '@/hooks/use-learning-data';
import { availabilityLabels, taskStatusLabels } from '@/lib/labels';

const TASK_STATUSES: TaskStatus[] = ['todo', 'in-progress', 'done'];

/** URL 上的状态筛选；不认识的取值一律当作「全部」，不猜用户想看什么。 */
function parseStatusFilter(raw: string | null): TaskStatus | '' {
	return TASK_STATUSES.includes(raw as TaskStatus) ? (raw as TaskStatus) : '';
}

/**
 * 学习任务页（`/tasks`）。
 *
 * 任务在三个地方出现：工作台的待办、项目详情的任务页签、以及这里。三处读的是
 * 同一份数据，因此这里的任何写操作都会立刻反映到另外两处。
 *
 * 两条产品约束体现在这个页面里：
 *
 * - **任务必须归属一个学习项目**：新建时必须选项目，筛选也以项目为维度；
 * - **「没查到」不等于「没有任务」**：取数失败时走错误态，派生计数显示「—」，
 *   绝不把一次失败显示成 0 项任务。
 *
 * 筛选状态写在 URL 里（`?status=` 与 `?project=`），刷新与分享都能回到同一视图。
 */
export function TasksPage() {
	const [searchParams, setSearchParams] = useSearchParams();
	const {
		data: tasks = [],
		isLoading,
		isError,
		error,
		refetch,
	} = useLearningTasks();
	const projectsQuery = useLearningProjects();
	const { data: projects = [] } = projectsQuery;
	const tasksSource = useDomainAvailability('tasks');
	const tasksState = resolveDomainDisplayState(tasksSource, error);

	const completeTask = useCompleteLearningTask();
	const setStatus = useSetLearningTaskStatus();
	const deleteTask = useDeleteTask();

	const statusFilter = parseStatusFilter(searchParams.get('status'));
	const projectFilter = searchParams.get('project') ?? '';

	const [formOpen, setFormOpen] = useState(false);
	const [editingTask, setEditingTask] = useState<LearningTask | null>(null);
	const [pendingDelete, setPendingDelete] = useState<LearningTask | null>(null);

	const updateFilter = (key: 'status' | 'project', value: string) => {
		const next = new URLSearchParams(searchParams);
		if (value === '') {
			next.delete(key);
		} else {
			next.set(key, value);
		}
		// 切换筛选是一次明确的操作，保留历史记录，前进后退可以回到上一个视图。
		setSearchParams(next);
	};

	const resetFilters = () => setSearchParams(new URLSearchParams(), { replace: true });

	/** 项目筛选先于状态筛选：状态计数是「当前项目下」的计数。 */
	const projectScoped = useMemo(
		() =>
			projectFilter === ''
				? tasks
				: tasks.filter((task) => task.projectId === projectFilter),
		[tasks, projectFilter],
	);

	const visibleTasks = useMemo(
		() =>
			statusFilter === ''
				? projectScoped
				: projectScoped.filter((task) => task.status === statusFilter),
		[projectScoped, statusFilter],
	);

	const countFor = (status: TaskStatus | '') => {
		// 加载中与失败时都是「还没查到」：显示「—」，不显示 0。
		if (isError || isLoading) {
			return '—';
		}
		return String(
			status === ''
				? projectScoped.length
				: projectScoped.filter((task) => task.status === status).length,
		);
	};

	const pendingCount = projectScoped.filter((task) => task.status !== 'done').length;
	const doneCount = projectScoped.filter((task) => task.status === 'done').length;
	const involvedProjects = new Set(projectScoped.map((task) => task.projectId)).size;
	const hasFilter = statusFilter !== '' || projectFilter !== '';

	/** 派生指标：取数失败或加载中时是「没查到」，不是实测为 0。 */
	const metric = (value: string | number): string | number =>
		isError || isLoading ? '—' : value;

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

	return (
		<PageContainer
			title="学习任务"
			description="跨项目的任务视图。每个任务都归属一个学习项目，状态变更会同步到工作台与项目详情。"
			actions={
				<Button onClick={openCreate} data-testid="task-create-button">
					新建任务
				</Button>
			}
		>
			<div className="flex min-h-0 flex-1 flex-col gap-4">
				<div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
					<StatTile
						label="任务总数"
						value={metric(projectScoped.length)}
						hint={projectFilter === '' ? '全部学习项目' : '当前项目'}
						icon={ClipboardListIcon}
					/>
					<StatTile
						label="待处理"
						value={metric(pendingCount)}
						hint="待开始与进行中"
						icon={ListChecksIcon}
					/>
					<StatTile
						label="已完成"
						value={metric(doneCount)}
						hint="已完成的任务计入工作台的证据计数"
						icon={CircleCheckIcon}
					/>
					<StatTile
						label="涉及项目"
						value={metric(involvedProjects)}
						hint="任务分布在学习项目上"
						icon={FolderKanbanIcon}
					/>
				</div>

				<Card size="sm">
					<CardContent className="flex flex-col gap-3">
						<div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="按状态筛选">
							<Button
								size="sm"
								variant={statusFilter === '' ? 'default' : 'outline'}
								onClick={() => updateFilter('status', '')}
								data-testid="task-status-filter-all"
							>
								全部
								<span className="tabular-nums opacity-70">{countFor('')}</span>
							</Button>
							{TASK_STATUSES.map((status) => (
								<Button
									key={status}
									size="sm"
									variant={statusFilter === status ? 'default' : 'outline'}
									onClick={() => updateFilter('status', status)}
									data-testid={`task-status-filter-${status}`}
								>
									{taskStatusLabels[status]}
									<span className="tabular-nums opacity-70">{countFor(status)}</span>
								</Button>
							))}
							{hasFilter && (
								<Button size="sm" variant="ghost" onClick={resetFilters}>
									清除筛选
								</Button>
							)}
						</div>

						{projectsQuery.isError ? (
							<p className="text-xs text-text-tertiary">
								项目列表未能载入，按项目筛选暂不可用。
							</p>
						) : null}
						<div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="按项目筛选">
							<Button
								size="sm"
								variant={projectFilter === '' ? 'default' : 'outline'}
								onClick={() => updateFilter('project', '')}
								data-testid="task-project-filter-all"
							>
								全部项目
							</Button>
							{projects.map((project) => (
								<Button
									key={project.id}
									size="sm"
									variant={projectFilter === project.id ? 'default' : 'outline'}
									onClick={() => updateFilter('project', project.id)}
									data-testid={`task-project-filter-${project.id}`}
								>
									{project.name}
								</Button>
							))}
						</div>

						<p className="text-xs text-text-tertiary" data-testid="task-list-count">
							{isError
								? '任务数量暂不可用'
								: isLoading
									? '正在加载任务…'
									: `共 ${projectScoped.length} 项任务`}
							{hasFilter && !isError && !isLoading
								? ` · 当前显示 ${visibleTasks.length} 项`
								: ''}
							{` · ${availabilityLabels[tasksState]}`}
						</p>
					</CardContent>
				</Card>

				{isLoading ? (
					<p
						className="py-10 text-center text-sm text-text-tertiary"
						data-testid="task-list-loading"
					>
						正在加载任务…
					</p>
				) : isError ? (
					<QueryErrorState error={error} onRetry={() => void refetch()} />
				) : visibleTasks.length === 0 ? (
					<Empty className="py-10" data-testid="task-list-empty">
						<EmptyHeader>
							<EmptyMedia variant="icon">
								<ClipboardListIcon />
							</EmptyMedia>
							<EmptyTitle>
								{projectScoped.length === 0 && !hasFilter
									? '还没有学习任务'
									: '没有符合条件的任务'}
							</EmptyTitle>
							<EmptyDescription>
								{projectScoped.length === 0 && !hasFilter
									? '任务把学习项目拆成可以执行的一步。新建第一个任务，它会同时出现在工作台和项目详情里。'
									: '当前的状态与项目筛选没有命中任何任务，试着放宽条件。'}
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				) : (
					<TaskList
						tasks={visibleTasks}
						projects={projects}
						onComplete={(taskId) => completeTask.mutate(taskId)}
						onStatusChange={(taskId, status) => setStatus.mutate({ taskId, status })}
						onEdit={openEdit}
						onDelete={(task) => setPendingDelete(task)}
						pendingTaskId={
							completeTask.isPending ? completeTask.variables : undefined
						}
					/>
				)}

				<SourceNotice
					domains={[{ domain: 'tasks', name: '任务', error }]}
					mockDescription="任务的状态与完成时间来自演示数据集，不是真实学习记录。"
				/>
			</div>

			<TaskFormDialog
				open={formOpen}
				onOpenChange={setFormOpen}
				task={editingTask}
				defaultProjectId={projectFilter}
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
		</PageContainer>
	);
}
