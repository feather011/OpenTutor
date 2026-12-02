import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { describeApiError } from '@/api/domain/learning';
import { useKnowledgeResourceSourceMismatch } from '@/components/knowledge/source-compat';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Item, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@/components/ui/item';
import type { KnowledgeNode, Resource } from '@/domain/learning';
import { useUpdateKnowledgeNode } from '@/hooks/use-learning-data';
import { resourceTypeLabels } from '@/lib/labels';

interface NodeResourcesDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	node: KnowledgeNode | null;
	/** 当前账号的全部资源；对话框自己按项目筛候选。 */
	resources: Resource[];
}

/**
 * 知识点的关联资源管理。
 *
 * 候选**只包含已经挂在该知识点所在项目下的资源**：资源是独立实体，但
 * 「支撑某个知识点」只在同一学习语境里成立。没有候选时说明原因，而不是
 * 给一个空选择框。
 */
export function NodeResourcesDialog({
	open,
	onOpenChange,
	node,
	resources,
}: NodeResourcesDialogProps) {
	const updateNode = useUpdateKnowledgeNode();
	const sourceMismatch = useKnowledgeResourceSourceMismatch();
	const [selected, setSelected] = useState<string[]>([]);
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	const candidates = useMemo(() => {
		if (!node) {
			return [];
		}
		return resources.filter((resource) => resource.projectIds.includes(node.projectId));
	}, [resources, node]);

	useEffect(() => {
		if (!open || !node) {
			return;
		}
		setError(null);
		setSelected([...node.resourceIds]);
	}, [open, node]);

	const toggle = (resourceId: string) => {
		setSelected((current) =>
			current.includes(resourceId)
				? current.filter((id) => id !== resourceId)
				: [...current, resourceId],
		);
	};

	async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
		event.preventDefault();
		if (!node) {
			return;
		}
		setPending(true);
		setError(null);
		try {
			await updateNode.mutateAsync({ nodeId: node.id, patch: { resourceIds: selected } });
			toast.success('关联资源已更新');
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
					<DialogTitle>关联资源</DialogTitle>
					<DialogDescription>
						选择支撑「{node?.title ?? ''}」的资料。解除关联不会删除资源本身。
					</DialogDescription>
				</DialogHeader>
				<form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
					{sourceMismatch ? (
						<p
							className="text-sm text-text-tertiary"
							data-testid="knowledge-resource-source-mismatch"
						>
							{sourceMismatch}
						</p>
					) : candidates.length === 0 ? (
						<Empty className="py-6" data-testid="node-resources-empty">
							<EmptyHeader>
								<EmptyTitle>这个项目还没有可关联的资源</EmptyTitle>
								<EmptyDescription>
									资料需要先挂到这个知识点所在的学习项目下，才能被它引用。
									可以到资源库编辑资源，勾选这个项目。
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					) : (
						<ItemGroup data-size="sm">
							{candidates.map((resource) => (
								<Item key={resource.id} variant="outline" size="sm">
									<Checkbox
										checked={selected.includes(resource.id)}
										onCheckedChange={() => toggle(resource.id)}
										aria-label={`关联资源「${resource.title}」`}
									/>
									<ItemContent>
										<ItemTitle>{resource.title}</ItemTitle>
										<ItemDescription>
											{resourceTypeLabels[resource.type]} · {resource.sourceName || '未记录来源'}
										</ItemDescription>
									</ItemContent>
								</Item>
							))}
						</ItemGroup>
					)}

					{error ? (
						<p role="alert" className="text-sm text-destructive">
							{error}
						</p>
					) : null}

					<DialogFooter>
						<Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
							取消
						</Button>
						<Button
							type="submit"
							disabled={pending || candidates.length === 0 || sourceMismatch !== null}
						>
							{pending ? '正在保存…' : '保存关联'}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
