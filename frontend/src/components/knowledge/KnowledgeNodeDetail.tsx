import { Link2Icon } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from '@/components/ui/item';
import type { KnowledgeNode, Resource } from '@/domain/learning';
import {
	evidenceBasisLabels,
	evidenceBasisVariants,
	masteryLevelLabels,
	masteryLevelVariants,
} from '@/lib/labels';

/**
 * 知识节点详情。
 *
 * 项目知识结构页签与全局知识结构页共用这一份实现，避免两边的展示口径
 * 分叉。这里回答四件事：这个知识点要掌握什么、先学什么、依据哪些资料、
 * 掌握度凭什么这么判断。
 *
 * 掌握度只表示阶段，不表示测得的水平——证据必须与它一起出现。
 */
export type KnowledgeNodeDetailProps = {
	node: KnowledgeNode;
	/** 节点集合，用于把前置知识点 id 解析成标题。 */
	nodes: KnowledgeNode[];
	/** 资源集合，用于把关联资源 id 解析成资源。 */
	resources: Resource[];
	/** 点击前置知识点时切换当前节点。 */
	onSelectNode?: (nodeId: string) => void;
	/** 提供时显示「管理关联资源」入口（在对话框里选择或解除关联）。 */
	onManageResources?: (node: KnowledgeNode) => void;
	/** 资源领域取数失败时为 `true`：关联资源不可用，而不是「没有关联」。 */
	resourcesError?: boolean;
};

export function KnowledgeNodeDetail({
	node,
	nodes,
	resources,
	onSelectNode,
	onManageResources,
	resourcesError = false,
}: KnowledgeNodeDetailProps) {
	return (
		<Card data-testid="knowledge-node-detail">
			<CardHeader className="border-b">
				<CardTitle>{node.title}</CardTitle>
				<CardDescription>{node.objective}</CardDescription>
			</CardHeader>
			<CardContent className="flex flex-col gap-4">
				{node.mastery ? (
					<div className="flex flex-wrap items-center gap-2">
						<Badge variant={masteryLevelVariants[node.mastery.level]}>
							{masteryLevelLabels[node.mastery.level]}
						</Badge>
						<Badge variant={evidenceBasisVariants[node.mastery.basis]}>
							{evidenceBasisLabels[node.mastery.basis]}
						</Badge>
						<span className="text-xs text-text-tertiary">
							{node.mastery.percent}% · {node.mastery.evidence.length} 条证据
						</span>
					</div>
				) : (
					<div className="flex flex-wrap items-center gap-2">
						<Badge variant="outline" data-testid="knowledge-node-unassessed">
							未评估
						</Badge>
						<span className="text-xs text-text-tertiary">
							还没有评估覆盖这个知识点；完成一次评估后会显示掌握度。
						</span>
					</div>
				)}

				<div className="flex flex-col gap-1.5">
					<span className="text-xs font-medium text-text-tertiary">前置知识点</span>
					{node.prerequisiteIds.length === 0 ? (
						<p className="text-sm text-text-tertiary">没有前置要求。</p>
					) : (
						<div className="flex flex-wrap gap-1.5">
							{node.prerequisiteIds.map((id) => {
								const prerequisite = nodes.find((item) => item.id === id);
								return (
									<Button
										key={id}
										variant="outline"
										size="sm"
										onClick={() => onSelectNode?.(id)}
										data-testid="prerequisite-node"
									>
										{prerequisite?.title ?? id}
									</Button>
								);
							})}
						</div>
					)}
				</div>

				<div className="flex flex-col gap-1.5">
					<div className="flex items-center justify-between gap-2">
						<span className="text-xs font-medium text-text-tertiary">关联资源</span>
						{onManageResources && !resourcesError ? (
							<Button
								type="button"
								variant="ghost"
								size="sm"
								onClick={() => onManageResources(node)}
							>
								<Link2Icon />
								管理关联资源
							</Button>
						) : null}
					</div>
					{resourcesError ? (
						<p
							className="text-sm text-text-tertiary"
							data-testid="knowledge-resources-unavailable"
						>
							资源列表未能载入，关联资源暂不可用。
						</p>
					) : node.resourceIds.length === 0 ? (
						<p className="text-sm text-text-tertiary">
							还没有关联资源，这个知识点无法追溯到出处。
						</p>
					) : (
						<ItemGroup data-size="sm">
							{node.resourceIds.map((id) => {
								const resource = resources.find((item) => item.id === id);
								if (!resource) {
									// 关联存在但资源本身取不到（例如已被删除）：如实说明，
									// 不静默隐藏这一行。
									return (
										<Item key={id} variant="outline" size="sm">
											<ItemContent>
												<ItemTitle className="text-sm font-normal text-text-tertiary">
													关联资源暂不可用
												</ItemTitle>
											</ItemContent>
										</Item>
									);
								}
								return (
									<Item key={id} variant="outline" size="sm" asChild>
										<Link to={`/library/${resource.id}`} data-testid="knowledge-related-resource">
											<ItemContent>
												<ItemTitle>{resource.title}</ItemTitle>
												<ItemDescription>
													{resource.sourceName}
													{resource.sourceLocation?.page
														? ` · 第 ${resource.sourceLocation.page} 页`
														: ' · 无可靠页码'}
												</ItemDescription>
											</ItemContent>
										</Link>
									</Item>
								);
							})}
						</ItemGroup>
					)}
				</div>

				<div className="flex flex-col gap-1.5">
					<span className="text-xs font-medium text-text-tertiary">掌握度证据</span>
					{!node.mastery ? (
						<p className="text-sm text-text-tertiary" data-testid="knowledge-node-no-evidence">
							还没有评估记录，因此没有掌握度证据。
						</p>
					) : node.mastery.evidence.length === 0 ? (
						<p className="text-sm text-text-tertiary">这个知识点还没有证据记录。</p>
					) : (
						<ItemGroup data-size="sm">
							{node.mastery.evidence.map((item, index) => (
								<Item key={`${item.source}-${index}`} variant="outline" size="sm">
									<ItemContent>
										<ItemTitle className="text-sm font-normal">
											{item.assessmentId ? (
												<Link
													to={`/assessments/${item.assessmentId}`}
													className="hover:underline"
												>
													{item.source}
												</Link>
											) : (
												item.source
											)}
										</ItemTitle>
										{item.note && <ItemDescription>{item.note}</ItemDescription>}
									</ItemContent>
									<ItemActions className="shrink-0">
										<Badge variant={evidenceBasisVariants[item.basis]}>
											{evidenceBasisLabels[item.basis]}
										</Badge>
									</ItemActions>
								</Item>
							))}
						</ItemGroup>
					)}
				</div>
			</CardContent>
		</Card>
	);
}
