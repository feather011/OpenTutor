import { Button } from '@/components/ui/button';
import type { KnowledgeNode } from '@/domain/learning';

/**
 * 题库条目的知识点状态。
 *
 * “未关联”“节点不可用”“读取失败”是三种不同事实：空节点列表不能掩盖读取失败，
 * 已知 node id 但项目节点里找不到也不能回退成“未关联”。
 */
export function KnowledgeNodeStatus({
	nodeIds,
	nodes,
	isLoading,
	isError,
	onRetry,
	testId,
}: {
	nodeIds: string[];
	nodes: KnowledgeNode[] | undefined;
	isLoading: boolean;
	isError: boolean;
	onRetry?: () => void;
	testId: string;
}) {
	if (nodeIds.length === 0) {
		return (
			<p className="text-xs text-text-tertiary" data-testid={testId} data-state="unlinked">
				未关联知识点
			</p>
		);
	}
	if (isLoading) {
		return (
			<p className="text-xs text-text-tertiary" data-testid={testId} data-state="loading">
				知识点状态读取中…
			</p>
		);
	}
	if (isError) {
		return (
			<div className="flex flex-wrap items-center gap-2 text-xs" data-testid={testId} data-state="error">
				<span className="text-text-tertiary">知识点状态暂不可用</span>
				{onRetry && (
					<Button type="button" size="sm" variant="ghost" onClick={onRetry}>
						重试
					</Button>
				)}
			</div>
		);
	}
	if (!nodes) {
		return (
			<p className="text-xs text-text-tertiary" data-testid={testId} data-state="not-queried">
				尚未查询知识点
			</p>
		);
	}
	const byId = new Map(nodes.map((node) => [node.id, node]));
	const linked = nodeIds
		.map((id) => byId.get(id))
		.filter((node): node is KnowledgeNode => node !== undefined);
	const missing = nodeIds.length - linked.length;
	if (linked.length === 0) {
		return (
			<p className="text-xs text-text-tertiary" data-testid={testId} data-state="unavailable">
				知识点不可用
			</p>
		);
	}
	return (
		<p className="text-xs text-text-tertiary" data-testid={testId} data-state="linked">
			知识点：{linked.map((node) => node.title).join('、')}
			{missing > 0 && ` · 另有 ${missing} 个节点不可用`}
		</p>
	);
}
