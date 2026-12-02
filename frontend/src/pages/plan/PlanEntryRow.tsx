import { ChevronDownIcon, ClockIcon, MoveIcon, Trash2Icon } from 'lucide-react';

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
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from '@/components/ui/item';
import type { PlanEntry, TaskStatus } from '@/domain/learning';
import { formatDuration } from '@/lib/format';
import { taskPriorityLabels, taskStatusLabels, taskStatusVariants } from '@/lib/labels';

const STATUS_OPTIONS: TaskStatus[] = ['todo', 'in-progress', 'done'];

export type PlanEntryRowProps = {
	entry: PlanEntry;
	onComplete: (taskId: string) => void;
	onStatusChange: (taskId: string, status: TaskStatus) => void;
	onMove: (entry: PlanEntry) => void;
	onRemove: (entry: PlanEntry) => void;
	pendingTaskId?: string;
};

/**
 * 计划里的一行安排。
 *
 * 状态与完成动作**直接作用于任务**：计划没有自己的完成状态，勾选就是完成任务。
 * 截止日期只做展示：安排晚于截止时给一个提示，不自动修改任何一边。
 */
export function PlanEntryRow({
	entry,
	onComplete,
	onStatusChange,
	onMove,
	onRemove,
	pendingTaskId,
}: PlanEntryRowProps) {
	const done = entry.status === 'done';
	const lateForDue = entry.dueDate !== undefined && entry.plannedDate > entry.dueDate;

	return (
		<Item variant="outline" size="sm" data-testid="plan-entry">
			<Checkbox
				checked={done}
				disabled={done || pendingTaskId === entry.taskId}
				aria-label={`完成「${entry.title}」`}
				onCheckedChange={() => onComplete(entry.taskId)}
			/>
			<ItemContent>
				<ItemTitle className={done ? 'text-text-tertiary line-through' : undefined}>
					{entry.title}
				</ItemTitle>
				<ItemDescription className="flex flex-wrap items-center gap-1.5">
					<span>{entry.projectName}</span>
					{entry.dueDate ? (
						<Badge variant={lateForDue ? 'destructive' : 'outline'}>
							截止 {entry.dueDate}
							{lateForDue ? ' · 安排在截止之后' : ''}
						</Badge>
					) : null}
					{entry.priority === 'high' ? (
						<Badge variant="outline">{taskPriorityLabels[entry.priority]}</Badge>
					) : null}
				</ItemDescription>
			</ItemContent>
			<ItemActions className="shrink-0">
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button
							variant="ghost"
							size="sm"
							className="h-7 gap-1 px-1.5"
							aria-label={`修改「${entry.title}」的状态`}
						>
							<Badge
								variant={taskStatusVariants[entry.status]}
								className="pointer-events-none"
							>
								{taskStatusLabels[entry.status]}
							</Badge>
							<ChevronDownIcon className="size-3 text-text-tertiary" />
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end">
						<DropdownMenuLabel>切换任务状态</DropdownMenuLabel>
						<DropdownMenuRadioGroup
							value={entry.status}
							onValueChange={(value) =>
								onStatusChange(entry.taskId, value as TaskStatus)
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
				<span className="flex items-center gap-1 text-xs text-text-tertiary tabular-nums">
					<ClockIcon className="size-3" aria-hidden />
					{formatDuration(entry.estimatedMinutes)}
				</span>
				<Button
					type="button"
					variant="ghost"
					size="icon-xs"
					className="text-text-tertiary hover:text-foreground"
					aria-label={`移动「${entry.title}」`}
					onClick={() => onMove(entry)}
				>
					<MoveIcon className="size-3.5" aria-hidden />
				</Button>
				<Button
					type="button"
					variant="ghost"
					size="icon-xs"
					className="text-text-tertiary hover:text-destructive"
					aria-label={`从计划移除「${entry.title}」`}
					onClick={() => onRemove(entry)}
				>
					<Trash2Icon className="size-3.5" aria-hidden />
				</Button>
			</ItemActions>
		</Item>
	);
}
