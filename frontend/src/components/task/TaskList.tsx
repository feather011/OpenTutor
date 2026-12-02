import { ChevronDownIcon, PencilIcon, Trash2Icon } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@/components/ui/item';
import type { LearningProject, LearningTask, TaskStatus } from '@/domain/learning';
import { formatDuration } from '@/lib/format';
import { taskPriorityLabels, taskStatusLabels, taskStatusVariants } from '@/lib/labels';

/**
 * 任务列表：工作台待办、任务页与项目任务页共用。
 *
 * 完成操作直接写回数据层，因此工作台与任务页读到的始终是同一份状态。
 */
export type TaskListProps = {
	tasks: LearningTask[];
	projects: LearningProject[];
	/** 传入后显示复选框，勾选即调用该回调完成任务。 */
	onComplete?: (taskId: string) => void;
	/** 正在提交的任务 id，用于禁用单个复选框。 */
	pendingTaskId?: string;
	/**
	 * 传入后状态徽标变成可点击的下拉菜单，可以在待开始 / 进行中 / 已完成
	 * 之间切换。项目任务页需要这个粒度，工作台只需要「完成」这一个动作。
	 */
	onStatusChange?: (taskId: string, status: TaskStatus) => void;
	/** 提供时每个条目显示编辑入口。 */
	onEdit?: (task: LearningTask) => void;
	/** 提供时每个条目显示删除入口（二次确认由调用方负责）。 */
	onDelete?: (task: LearningTask) => void;
	emptyTitle?: string;
	emptyDescription?: string;
};

const STATUS_OPTIONS: TaskStatus[] = ['todo', 'in-progress', 'done'];

export function TaskList({
	tasks,
	projects,
	onComplete,
	pendingTaskId,
	onStatusChange,
	onEdit,
	onDelete,
	emptyTitle = '没有待办任务',
	emptyDescription = '所有任务都已完成，或者当前筛选条件下没有匹配项。',
}: TaskListProps) {
	if (tasks.length === 0) {
		return (
			<Empty className="py-8">
				<EmptyHeader>
					<EmptyTitle>{emptyTitle}</EmptyTitle>
					<EmptyDescription>{emptyDescription}</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}

	return (
		<ItemGroup data-size="sm">
			{tasks.map((task) => {
				const project = projects.find((item) => item.id === task.projectId);
				const done = task.status === 'done';

				return (
					<Item key={task.id} variant="outline" size="sm" data-testid="task-item">
						{onComplete && (
							<Checkbox
								checked={done}
								disabled={done || pendingTaskId === task.id}
								aria-label={`标记「${task.title}」为已完成`}
								onCheckedChange={() => onComplete(task.id)}
							/>
						)}
						<ItemContent>
							<ItemTitle className={done ? 'text-text-tertiary line-through' : undefined}>
								{task.title}
							</ItemTitle>
							<ItemDescription>
								{project ? (
									<Link
										to={`/projects/${project.id}`}
										className="font-medium text-foreground hover:underline"
									>
										{project.name}
									</Link>
								) : (
									// 项目信息取不到时也不回显原始 id：那对用户没有意义，
									// 还会把"没取到项目"说成"任务没有项目"。
									<span className="text-text-tertiary">所属项目暂不可用</span>
								)}
								{task.dueDate ? ` · 截止 ${task.dueDate}` : ''}
							</ItemDescription>
						</ItemContent>
						<ItemActions className="shrink-0">
							{onStatusChange ? (
								<DropdownMenu>
									<DropdownMenuTrigger asChild>
										<Button
											variant="ghost"
											size="sm"
											className="h-7 gap-1 px-1.5"
											aria-label={`修改「${task.title}」的状态`}
										>
											<Badge
												variant={taskStatusVariants[task.status]}
												className="pointer-events-none"
											>
												{taskStatusLabels[task.status]}
											</Badge>
											<ChevronDownIcon className="size-3 text-text-tertiary" />
										</Button>
									</DropdownMenuTrigger>
									<DropdownMenuContent align="end">
										<DropdownMenuLabel>切换任务状态</DropdownMenuLabel>
										<DropdownMenuRadioGroup
											value={task.status}
											onValueChange={(value) =>
												onStatusChange(task.id, value as TaskStatus)
											}
										>
											{STATUS_OPTIONS.map((status) => (
												<DropdownMenuRadioItem key={status} value={status}>
													{taskStatusLabels[status]}
												</DropdownMenuRadioItem>
											))}
										</DropdownMenuRadioGroup>
									</DropdownMenuContent>
								</DropdownMenu>
							) : (
								<Badge variant={taskStatusVariants[task.status]}>
									{taskStatusLabels[task.status]}
								</Badge>
							)}
							{task.priority === 'high' && (
								<Badge variant="outline">{taskPriorityLabels[task.priority]}</Badge>
							)}
							<span className="text-xs text-text-tertiary tabular-nums">
								{formatDuration(task.estimatedMinutes)}
							</span>
							{onEdit || onDelete ? (
								<span className="flex items-center gap-0.5">
									{onEdit ? (
										<Button
											type="button"
											variant="ghost"
											size="icon-xs"
											className="text-text-tertiary hover:text-foreground"
											aria-label={`编辑「${task.title}」`}
											onClick={() => onEdit(task)}
										>
											<PencilIcon className="size-3.5" aria-hidden />
										</Button>
									) : null}
									{onDelete ? (
										<Button
											type="button"
											variant="ghost"
											size="icon-xs"
											className="text-text-tertiary hover:text-destructive"
											aria-label={`删除「${task.title}」`}
											onClick={() => onDelete(task)}
										>
											<Trash2Icon className="size-3.5" aria-hidden />
										</Button>
									) : null}
								</span>
							) : null}
						</ItemActions>
					</Item>
				);
			})}
		</ItemGroup>
	);
}
