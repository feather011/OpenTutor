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
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import type { LearningTask } from '@/domain/learning';
import {
	useCreateTask,
	useLearningProjects,
	useUpdateTask,
} from '@/hooks/use-learning-data';
import { taskPriorityLabels } from '@/lib/labels';

const PRIORITY_OPTIONS: LearningTask['priority'][] = ['low', 'normal', 'high'];

interface TaskFormState {
	title: string;
	detail: string;
	projectId: string;
	priority: LearningTask['priority'];
	dueDate: string;
	estimatedMinutes: string;
}

function emptyState(defaultProjectId: string): TaskFormState {
	return {
		title: '',
		detail: '',
		projectId: defaultProjectId,
		priority: 'normal',
		dueDate: '',
		estimatedMinutes: '',
	};
}

function stateFrom(task: LearningTask): TaskFormState {
	return {
		title: task.title,
		detail: task.detail,
		projectId: task.projectId,
		priority: task.priority,
		dueDate: task.dueDate ?? '',
		estimatedMinutes: String(task.estimatedMinutes),
	};
}

interface TaskFormDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** 传入时是编辑模式；为空时是新建。 */
	task?: LearningTask | null;
	/** 新建时的默认项目（例如从项目任务页签打开）。 */
	defaultProjectId?: string;
}

/**
 * 任务表单。
 *
 * 两条约束体现在这里：
 *
 * - **任务必须归属一个学习项目**：新建时项目必选；编辑时不允许改项目
 *   （任务在项目之间搬家是另一个产品问题，服务端也不接受）。
 * - 截止日期可以留空；清空时发送 `dueDate: null`，与"不修改"区分开。
 */
export function TaskFormDialog({
	open,
	onOpenChange,
	task = null,
	defaultProjectId = '',
}: TaskFormDialogProps) {
	const { data: projects = [] } = useLearningProjects();
	const createTask = useCreateTask();
	const updateTask = useUpdateTask();
	const [form, setForm] = useState<TaskFormState>(() => emptyState(defaultProjectId));
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	const isEditing = task !== null;

	const availableProjects = useMemo(() => projects, [projects]);

	useEffect(() => {
		if (!open) {
			return;
		}
		setError(null);
		setForm(task ? stateFrom(task) : emptyState(defaultProjectId));
	}, [open, task, defaultProjectId]);

	function update<K extends keyof TaskFormState>(key: K, value: TaskFormState[K]): void {
		setForm((current) => ({ ...current, [key]: value }));
	}

	async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
		event.preventDefault();
		if (!form.title.trim()) {
			setError('任务标题不能为空');
			return;
		}
		if (!isEditing && !form.projectId) {
			setError('请选择所属学习项目');
			return;
		}
		setPending(true);
		setError(null);
		const minutes = form.estimatedMinutes.trim() ? Number(form.estimatedMinutes) : 0;
		try {
			if (task) {
				await updateTask.mutateAsync({
					taskId: task.id,
					patch: {
						title: form.title,
						detail: form.detail,
						priority: form.priority,
						// 空字符串表示清空截止日期。
						dueDate: form.dueDate.trim() || null,
						estimatedMinutes: minutes,
					},
				});
				toast.success('任务已更新');
			} else {
				await createTask.mutateAsync({
					projectId: form.projectId,
					title: form.title,
					detail: form.detail,
					priority: form.priority,
					dueDate: form.dueDate.trim() || undefined,
					estimatedMinutes: minutes,
				});
				toast.success('任务已创建');
			}
			onOpenChange(false);
		} catch (cause) {
			setError(describeApiError(cause) ?? '保存失败，请重试。');
		} finally {
			setPending(false);
		}
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>{isEditing ? '编辑任务' : '新建任务'}</DialogTitle>
					<DialogDescription>
						任务必须归属一个学习项目；完成状态会同步到工作台与任务页。
					</DialogDescription>
				</DialogHeader>
				<form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="task-title">任务标题</FieldLabel>
							<Input
								id="task-title"
								value={form.title}
								onChange={(event) => update('title', event.target.value)}
								placeholder="例如：完成第 2 章习题 2.1–2.8"
							/>
						</Field>

						<Field>
							<FieldLabel htmlFor="task-project">所属项目</FieldLabel>
							<Select
								value={form.projectId}
								onValueChange={(value) => update('projectId', value)}
								disabled={isEditing}
							>
								<SelectTrigger id="task-project">
									<SelectValue placeholder="选择学习项目" />
								</SelectTrigger>
								<SelectContent>
									{availableProjects.map((project) => (
										<SelectItem key={project.id} value={project.id}>
											{project.name}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							{isEditing ? (
								<FieldDescription>任务不能在项目之间搬家；如需更换请新建任务。</FieldDescription>
							) : null}
						</Field>

						<Field>
							<FieldLabel htmlFor="task-detail">任务描述</FieldLabel>
							<Textarea
								id="task-detail"
								value={form.detail}
								onChange={(event) => update('detail', event.target.value)}
								placeholder="要做什么、做到什么程度（可选）"
								rows={3}
							/>
						</Field>

						<div className="grid grid-cols-2 gap-3">
							<Field>
								<FieldLabel htmlFor="task-priority">优先级</FieldLabel>
								<Select
									value={form.priority}
									onValueChange={(value) =>
										update('priority', value as LearningTask['priority'])
									}
								>
									<SelectTrigger id="task-priority">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{PRIORITY_OPTIONS.map((priority) => (
											<SelectItem key={priority} value={priority}>
												{taskPriorityLabels[priority]}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</Field>
							<Field>
								<FieldLabel htmlFor="task-minutes">预计时长（分钟）</FieldLabel>
								<Input
									id="task-minutes"
									type="number"
									min={0}
									value={form.estimatedMinutes}
									onChange={(event) => update('estimatedMinutes', event.target.value)}
									placeholder="例如 30"
								/>
							</Field>
						</div>

						<Field>
							<FieldLabel htmlFor="task-due-date">截止日期</FieldLabel>
							<Input
								id="task-due-date"
								type="date"
								value={form.dueDate}
								onChange={(event) => update('dueDate', event.target.value)}
							/>
							<FieldDescription>留空表示没有截止日期。</FieldDescription>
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
						<Button type="submit" disabled={pending}>
							{pending ? '正在保存…' : isEditing ? '保存修改' : '创建任务'}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
