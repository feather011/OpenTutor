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
import type { KnowledgeChapter, KnowledgeNode } from '@/domain/learning';
import { useCreateKnowledgeNode, useUpdateKnowledgeNode } from '@/hooks/use-learning-data';

interface NodeFormState {
	chapterId: string;
	title: string;
	objective: string;
}

function emptyState(defaultChapterId: string): NodeFormState {
	return { chapterId: defaultChapterId, title: '', objective: '' };
}

function stateFrom(node: KnowledgeNode): NodeFormState {
	return { chapterId: node.chapterId, title: node.title, objective: node.objective };
}

interface KnowledgeNodeFormDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** 传入时是编辑模式；为空时是新建。 */
	node?: KnowledgeNode | null;
	/** 新建时的默认章节（例如从某个章节的「添加知识点」打开）。 */
	defaultChapterId?: string;
	/** 可选的章节集合（同一项目内）。 */
	chapters: KnowledgeChapter[];
}

/**
 * 知识点表单。
 *
 * 知识点归属**由章节决定**：新建时必须选择章节；编辑时允许在同一项目内
 * 换章节，但不能跨项目（服务端会拒绝）。资源关联不在这里编辑——它有自己的
 * 对话框，避免一个表单同时做两件不同的事。
 */
export function KnowledgeNodeFormDialog({
	open,
	onOpenChange,
	node = null,
	defaultChapterId = '',
	chapters,
}: KnowledgeNodeFormDialogProps) {
	const createNode = useCreateKnowledgeNode();
	const updateNode = useUpdateKnowledgeNode();
	const [form, setForm] = useState<NodeFormState>(() => emptyState(defaultChapterId));
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	const isEditing = node !== null;

	/** 节点所属项目：编辑时取节点，创建时取默认章节。 */
	const projectId = useMemo(() => {
		if (node) {
			return node.projectId;
		}
		return chapters.find((chapter) => chapter.id === defaultChapterId)?.projectId ?? '';
	}, [node, chapters, defaultChapterId]);

	const availableChapters = useMemo(
		() => chapters.filter((chapter) => chapter.projectId === projectId),
		[chapters, projectId],
	);

	useEffect(() => {
		if (!open) {
			return;
		}
		setError(null);
		setForm(node ? stateFrom(node) : emptyState(defaultChapterId));
	}, [open, node, defaultChapterId]);

	async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
		event.preventDefault();
		if (!form.title.trim()) {
			setError('知识点名称不能为空');
			return;
		}
		if (!form.chapterId) {
			setError('请选择所属章节');
			return;
		}
		setPending(true);
		setError(null);
		try {
			if (node) {
				await updateNode.mutateAsync({
					nodeId: node.id,
					patch: {
						title: form.title,
						objective: form.objective,
						chapterId: form.chapterId,
					},
				});
				toast.success('知识点已更新');
			} else {
				await createNode.mutateAsync({
					chapterId: form.chapterId,
					title: form.title,
					objective: form.objective,
				});
				toast.success('知识点已创建');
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
					<DialogTitle>{isEditing ? '编辑知识点' : '新建知识点'}</DialogTitle>
					<DialogDescription>
						知识点必须归属一个章节；同名知识点是两条独立记录，不会合并。
					</DialogDescription>
				</DialogHeader>
				<form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="knowledge-node-title">知识点名称</FieldLabel>
							<Input
								id="knowledge-node-title"
								value={form.title}
								onChange={(event) =>
									setForm((current) => ({ ...current, title: event.target.value }))
								}
								placeholder="例如：矩阵乘法与分解"
							/>
						</Field>

						<Field>
							<FieldLabel htmlFor="knowledge-node-chapter">所属章节</FieldLabel>
							<Select
								value={form.chapterId}
								onValueChange={(value) =>
									setForm((current) => ({ ...current, chapterId: value }))
								}
							>
								<SelectTrigger id="knowledge-node-chapter">
									<SelectValue placeholder="选择章节" />
								</SelectTrigger>
								<SelectContent>
									{availableChapters.map((chapter) => (
										<SelectItem key={chapter.id} value={chapter.id}>
											{chapter.title}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							<FieldDescription>
								只能在同一学习项目的章节之间移动。
							</FieldDescription>
						</Field>

						<Field>
							<FieldLabel htmlFor="knowledge-node-objective">学习目标</FieldLabel>
							<Textarea
								id="knowledge-node-objective"
								value={form.objective}
								onChange={(event) =>
									setForm((current) => ({
										...current,
										objective: event.target.value,
									}))
								}
								placeholder="学完这个知识点应该能做到什么（可选）"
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
							{pending ? '正在保存…' : isEditing ? '保存修改' : '创建知识点'}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
