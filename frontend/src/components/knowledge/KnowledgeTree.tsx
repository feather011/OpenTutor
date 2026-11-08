import { ChevronRightIcon, NetworkIcon } from 'lucide-react';
import { useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import type { KnowledgeChapter, KnowledgeNode } from '@/domain/learning';
import { masteryLevelLabels, masteryLevelVariants } from '@/lib/labels';

/**
 * 知识结构树：按章节分组展示知识节点。
 *
 * 掌握度只表示「当前处于哪个阶段」，不代表测得的水平——节点详情里会同时
 * 给出证据来源，因此这里只显示阶段徽标，不显示百分比。
 */
export type KnowledgeTreeProps = {
	chapters: KnowledgeChapter[];
	nodes: KnowledgeNode[];
	/** 当前选中的节点 id。 */
	selectedNodeId?: string;
	onSelectNode?: (nodeId: string) => void;
	emptyTitle?: string;
	emptyDescription?: string;
};

export function KnowledgeTree({
	chapters,
	nodes,
	selectedNodeId,
	onSelectNode,
	emptyTitle = '还没有知识节点',
	emptyDescription = '知识结构由项目覆盖的知识点组成，会在这里按章节展开。',
}: KnowledgeTreeProps) {
	const [collapsed, setCollapsed] = useState<string[]>([]);

	if (nodes.length === 0) {
		return (
			<Empty className="py-8">
				<EmptyHeader>
					<EmptyTitle>{emptyTitle}</EmptyTitle>
					<EmptyDescription>{emptyDescription}</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}

	const toggle = (chapterId: string) => {
		setCollapsed((current) =>
			current.includes(chapterId)
				? current.filter((id) => id !== chapterId)
				: [...current, chapterId],
		);
	};

	return (
		<div className="flex flex-col gap-3" data-testid="knowledge-tree">
			{chapters.map((chapter) => {
				const chapterNodes = nodes.filter((node) => node.chapterId === chapter.id);
				if (chapterNodes.length === 0) {
					return null;
				}
				const isCollapsed = collapsed.includes(chapter.id);

				return (
					<Collapsible
						key={chapter.id}
						open={!isCollapsed}
						onOpenChange={() => toggle(chapter.id)}
					>
						<CollapsibleTrigger asChild>
							<Button
								variant="ghost"
								size="sm"
								className="w-full justify-start gap-2 px-1"
								data-testid={`knowledge-chapter-${chapter.id}`}
							>
								<ChevronRightIcon
									className={`size-4 shrink-0 text-text-tertiary transition-transform ${
										isCollapsed ? '' : 'rotate-90'
									}`}
								/>
								<span className="font-medium">{chapter.title}</span>
								<span className="text-xs text-text-tertiary">
									{chapterNodes.length} 个节点
								</span>
							</Button>
						</CollapsibleTrigger>
						<CollapsibleContent>
							<ItemGroup data-size="sm" className="mt-2">
								{chapterNodes.map((node) => {
									const selected = node.id === selectedNodeId;
									return (
										<Item
											key={node.id}
											variant="outline"
											size="sm"
											className={selected ? 'border-primary/50 bg-primary/5' : undefined}
											data-testid="knowledge-node"
										>
											<ItemMedia variant="icon">
												<NetworkIcon className="size-4 text-text-tertiary" />
											</ItemMedia>
											<ItemContent>
												<Button
													variant="ghost"
													size="sm"
													className="h-auto w-full justify-start p-0 text-left"
													onClick={() => onSelectNode?.(node.id)}
												>
													<ItemTitle>{node.title}</ItemTitle>
												</Button>
												<ItemDescription className="line-clamp-2">
													{node.objective}
												</ItemDescription>
											</ItemContent>
											<ItemActions className="shrink-0">
												<Badge variant={masteryLevelVariants[node.mastery.level]}>
													{masteryLevelLabels[node.mastery.level]}
												</Badge>
											</ItemActions>
										</Item>
									);
								})}
							</ItemGroup>
						</CollapsibleContent>
					</Collapsible>
				);
			})}
		</div>
	);
}
