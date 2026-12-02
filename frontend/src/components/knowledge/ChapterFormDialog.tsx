import { type FormEvent, useEffect, useState } from 'react';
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
import type { KnowledgeChapter } from '@/domain/learning';
import {
	useCreateChapter,
	useLearningProjects,
	useUpdateChapter,
} from '@/hooks/use-learning-data';

interface ChapterFormState {
	projectId: string;
	title: string;
	description: string;
}

function emptyState(defaultProjectId: string): ChapterFormState {
	return { projectId: defaultProjectId, title: '', description: '' };
}

function stateFrom(chapter: KnowledgeChapter): ChapterFormState {
	return {
		projectId: chapter.projectId,
		title: chapter.title,
		description: chapter.description,
	};
}

interface ChapterFormDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** 传入时是编辑模式；为空时是新建。 */
	chapter?: KnowledgeChapter | null;
	/** 新建时的默认项目（例如项目知识页签）。 */
	defaultProjectId?: string;
}

/**
 * 知识章节表单。
 *
 * 章节**必须归属一个学习项目**：新建时必选；编辑时不能在项目之间搬家
 * （服务端也会拒绝），因此项目只做只读展示。
 */
export function ChapterFormDialog({
	open,
	onOpenChange,
	chapter = null,
	defaultProjectId = '',
}: ChapterFormDialogProps) {
	const { data: projects = [] } = useLearningProjects();
	const createChapter = useCreateChapter();
	const updateChapter = useUpdateChapter();
	const [form, setForm] = useState<ChapterFormState>(() => emptyState(defaultProjectId));
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	const isEditing = chapter !== null;

	useEffect(() => {
		if (!open) {
			return;
		}
		setError(null);
		setForm(chapter ? stateFrom(chapter) : emptyState(defaultProjectId));
	}, [open, chapter, defaultProjectId]);

	async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
		event.preventDefault();
		if (!form.title.trim()) {
			setError('章节名称不能为空');
			return;
		}
		if (!isEditing && !form.projectId) {
			setError('请选择所属学习项目');
			return;
		}
		setPending(true);
		setError(null);
		try {
			if (chapter) {
				await updateChapter.mutateAsync({
					chapterId: chapter.id,
					patch: { title: form.title, description: form.description },
				});
				toast.success('章节已更新');
			} else {
				await createChapter.mutateAsync({
					projectId: form.projectId,
					title: form.title,
					description: form.description,
				});
				toast.success('章节已创建');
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
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>{isEditing ? '编辑章节' : '新建章节'}</DialogTitle>
					<DialogDescription>
						章节是知识结构的顶层容器，必须归属一个学习项目。
					</DialogDescription>
				</DialogHeader>
				<form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="chapter-title">章节名称</FieldLabel>
							<Input
								id="chapter-title"
								value={form.title}
								onChange={(event) =>
									setForm((current) => ({ ...current, title: event.target.value }))
								}
								placeholder="例如：第一章 向量空间"
							/>
						</Field>

						<Field>
							<FieldLabel htmlFor="chapter-project">所属项目</FieldLabel>
							<Select
								value={form.projectId}
								onValueChange={(value) =>
									setForm((current) => ({ ...current, projectId: value }))
								}
								disabled={isEditing}
							>
								<SelectTrigger id="chapter-project">
									<SelectValue placeholder="选择学习项目" />
								</SelectTrigger>
								<SelectContent>
									{projects.map((project) => (
										<SelectItem key={project.id} value={project.id}>
											{project.name}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							{isEditing ? (
								<FieldDescription>
									章节不能在项目之间搬家；如需更换请新建章节。
								</FieldDescription>
							) : null}
						</Field>

						<Field>
							<FieldLabel htmlFor="chapter-description">章节说明</FieldLabel>
							<Textarea
								id="chapter-description"
								value={form.description}
								onChange={(event) =>
									setForm((current) => ({
										...current,
										description: event.target.value,
									}))
								}
								placeholder="这一章覆盖什么内容（可选）"
								rows={3}
							/>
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
							{pending ? '正在保存…' : isEditing ? '保存修改' : '创建章节'}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
