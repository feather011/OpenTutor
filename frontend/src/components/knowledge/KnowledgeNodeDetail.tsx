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
};

export function KnowledgeNodeDetail({
	node,
	nodes,
	resources,
	onSelectNode,
}: KnowledgeNodeDetailProps) {
	return (
		<Card data-testid="knowledge-node-detail">
			<CardHeader className="border-b">
				<CardTitle>{node.title}</CardTitle>
				<CardDescription>{node.objective}</CardDescription>
			</CardHeader>
			<CardContent className="flex flex-col gap-4">
				<div className="flex flex-wrap items-center gap-2">
					<Badge variant={masteryLevelVariants[node.mastery.level]}>
						{masteryLevelLabels[node.mastery.level]}
					</Badge>
					<Badge variant={evidenceBasisVariants[node.mastery.basis]}>
						{evidenceBasisLabels[node.mastery.basis]}
					</Badge>
					<span className="text-xs text-text-tertiary">
						{node.mastery.evidence.length} 条证据
					</span>
				</div>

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
					<span className="text-xs font-medium text-text-tertiary">关联资源</span>
					{node.resourceIds.length === 0 ? (
						<p className="text-sm text-text-tertiary">
							还没有关联资源，这个知识点无法追溯到出处。
						</p>
					) : (
						<ItemGroup data-size="sm">
							{node.resourceIds.map((id) => {
								const resource = resources.find((item) => item.id === id);
								if (!resource) {
									return null;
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
					{node.mastery.evidence.length === 0 ? (
						<p className="text-sm text-text-tertiary">这个知识点还没有证据记录。</p>
					) : (
						<ItemGroup data-size="sm">
							{node.mastery.evidence.map((item, index) => (
								<Item key={`${item.source}-${index}`} variant="outline" size="sm">
									<ItemContent>
										<ItemTitle className="text-sm font-normal">{item.source}</ItemTitle>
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
