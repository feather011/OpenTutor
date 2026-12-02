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

interface ResourceNodesDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	resource: Resource;
	/** 当前账号的全部知识点；对话框按资源的项目筛候选。 */
	nodes: KnowledgeNode[];
}

/**
 * 从**资源侧**管理「这份资料支撑哪些知识点」。
 *
 * 关系的权威侧在节点（`KnowledgeNode.resourceIds`），因此这里没有单独的
 * 写入接口：保存时按差集对受影响的节点各发一次 PATCH。同一份关系只有一条
 * 写路径，不会出现「从资源侧改的」和「从知识点侧改的」打架。
 *
 * 候选只包含资源**已挂项目**下的知识点——没有共同项目就没有可表达的关联。
 */
export function ResourceNodesDialog({
	open,
	onOpenChange,
	resource,
	nodes,
}: ResourceNodesDialogProps) {
	const updateNode = useUpdateKnowledgeNode();
	const sourceMismatch = useKnowledgeResourceSourceMismatch();
	const [selected, setSelected] = useState<string[]>([]);
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	const projectIds = useMemo(() => new Set(resource.projectIds), [resource.projectIds]);

	const candidates = useMemo(
		() => nodes.filter((node) => projectIds.has(node.projectId)),
		[nodes, projectIds],
	);

	useEffect(() => {
		if (!open) {
			return;
		}
		setError(null);
		setSelected(nodes.filter((node) => node.resourceIds.includes(resource.id)).map((n) => n.id));
	}, [open, nodes, resource.id]);

	const toggle = (nodeId: string) => {
		setSelected((current) =>
			current.includes(nodeId)
				? current.filter((id) => id !== nodeId)
				: [...current, nodeId],
		);
	};

	async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
		event.preventDefault();
		setPending(true);
		setError(null);
		try {
			// 只对真正发生变化的节点发请求。
			const changed = candidates.filter((node) => {
				const linked = node.resourceIds.includes(resource.id);
				return linked !== selected.includes(node.id);
			});
			for (const node of changed) {
				const resourceIds = selected.includes(node.id)
					? [...node.resourceIds, resource.id]
					: node.resourceIds.filter((id) => id !== resource.id);
				await updateNode.mutateAsync({ nodeId: node.id, patch: { resourceIds } });
			}
			toast.success(changed.length === 0 ? '关联没有变化' : '关联知识点已更新');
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
					<DialogTitle>关联知识点</DialogTitle>
					<DialogDescription>
						选择这份资料支撑的知识点。解除关联不会删除知识点，也不会删除资料本身。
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
					) : resource.projectIds.length === 0 ? (
						<Empty className="py-6" data-testid="resource-nodes-no-project">
							<EmptyHeader>
								<EmptyTitle>这份资料还没有归属任何学习项目</EmptyTitle>
								<EmptyDescription>
									知识点都在学习项目里。先在「编辑」里把资料挂到项目下，才能关联知识点。
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					) : candidates.length === 0 ? (
						<Empty className="py-6" data-testid="resource-nodes-empty">
							<EmptyHeader>
								<EmptyTitle>这个项目还没有知识点</EmptyTitle>
								<EmptyDescription>
									先在项目的知识结构里创建知识点，再回来关联这份资料。
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					) : (
						<ItemGroup data-size="sm">
							{candidates.map((node) => (
								<Item key={node.id} variant="outline" size="sm">
									<Checkbox
										checked={selected.includes(node.id)}
										onCheckedChange={() => toggle(node.id)}
										aria-label={`关联知识点「${node.title}」`}
									/>
									<ItemContent>
										<ItemTitle>{node.title}</ItemTitle>
										{node.objective ? (
											<ItemDescription className="line-clamp-2">
												{node.objective}
											</ItemDescription>
										) : null}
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
