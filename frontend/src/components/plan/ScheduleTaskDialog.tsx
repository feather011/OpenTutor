import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { describeApiError } from '@/api/domain/learning';
import { Button } from '@/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import type { PlanTaskCandidate } from '@/domain/learning';
import { useScheduleTask } from '@/hooks/use-learning-data';

interface ScheduleTaskDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** 未完成且尚未安排的任务（服务端已过滤）。 */
	candidates: PlanTaskCandidate[];
	/** 默认安排到哪一天。 */
	defaultDate: string;
}

/**
 * 安排任务。
 *
 * 候选只来自服务端给出的"未完成且未安排"列表——前端不自己推断，
 * 否则一个被安排在别的周的任务会被误当成未安排。
 */
export function ScheduleTaskDialog({
	open,
	onOpenChange,
	candidates,
	defaultDate,
}: ScheduleTaskDialogProps) {
	const scheduleTask = useScheduleTask();
	const [taskId, setTaskId] = useState('');
	const [date, setDate] = useState(defaultDate);
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	useEffect(() => {
		if (!open) {
			return;
		}
		setTaskId('');
		setDate(defaultDate);
		setError(null);
	}, [open, defaultDate]);

	/** 按项目分组（键是项目 id，同名项目不会合并），保持服务端给出的顺序。 */
	const groups = useMemo(() => {
		const grouped = new Map<string, { name: string; items: PlanTaskCandidate[] }>();
		for (const candidate of candidates) {
			const group = grouped.get(candidate.projectId) ?? {
				name: candidate.projectName,
				items: [],
			};
			group.items.push(candidate);
			grouped.set(candidate.projectId, group);
		}
		return [...grouped.entries()];
	}, [candidates]);

	async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
		event.preventDefault();
		if (!taskId) {
			setError('请选择一个任务');
			return;
		}
		if (!date) {
			setError('请选择安排日期');
			return;
		}
		setPending(true);
		setError(null);
		try {
			await scheduleTask.mutateAsync({ taskId, plannedDate: date });
			toast.success('任务已安排');
			onOpenChange(false);
		} catch (cause) {
			setError(describeApiError(cause) ?? '安排失败，请重试。');
		} finally {
			setPending(false);
		}
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>安排任务</DialogTitle>
					<DialogDescription>
						从尚未安排的任务里选一个放到某一天。已完成的任务不会再出现在候选里。
					</DialogDescription>
				</DialogHeader>
				<form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="plan-entry-date">安排日期</FieldLabel>
							<Input
								id="plan-entry-date"
								type="date"
								value={date}
								onChange={(event) => setDate(event.target.value)}
							/>
						</Field>

						<Field>
							<FieldLabel>选择任务</FieldLabel>
							{candidates.length === 0 ? (
								<Empty className="py-6" data-testid="plan-candidates-empty">
									<EmptyHeader>
										<EmptyTitle>没有可安排的任务</EmptyTitle>
										<EmptyDescription>
											所有未完成任务都已经安排过了。可以先去任务页新建一个任务。
										</EmptyDescription>
									</EmptyHeader>
								</Empty>
							) : (
								<div className="flex max-h-64 flex-col gap-3 overflow-y-auto rounded-lg border p-2">
									{groups.map(([projectId, group]) => (
										<div key={projectId} className="flex flex-col gap-1">
											<span className="text-xs font-medium text-text-tertiary">
												{group.name}
											</span>
											{group.items.map((candidate) => (
												<label
													key={candidate.taskId}
													className="flex items-center gap-2 text-sm"
												>
													<input
														type="radio"
														name="plan-task"
														checked={taskId === candidate.taskId}
														onChange={() => setTaskId(candidate.taskId)}
														aria-label={`安排任务「${candidate.title}」`}
													/>
													<span>{candidate.title}</span>
													<span className="text-xs text-text-tertiary">
														{candidate.estimatedMinutes} 分钟
													</span>
												</label>
											))}
										</div>
									))}
								</div>
							)}
						</Field>
					</FieldGroup>

					{error ? (
						<p role="alert" className="text-sm text-destructive">
							{error}
						</p>
					) : null}

					<DialogFooter>
						<Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
							取消
						</Button>
						<Button type="submit" disabled={pending || candidates.length === 0}>
							{pending ? '正在安排…' : '安排'}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
