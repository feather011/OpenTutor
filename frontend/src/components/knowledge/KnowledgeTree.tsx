import {
	ArrowDownIcon,
	ArrowUpIcon,
	ChevronRightIcon,
	NetworkIcon,
	PencilIcon,
	PlusIcon,
	Trash2Icon,
} from 'lucide-react';
import { useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import {
	Item,
	ItemActions,
	ItemContent,
	ItemDescription,
	ItemGroup,
	ItemMedia,
	ItemTitle,
} from '@/components/ui/item';
import type { KnowledgeChapter, KnowledgeNode } from '@/domain/learning';
import {
	evidenceBasisLabels,
	evidenceBasisVariants,
	masteryLevelLabels,
	masteryLevelVariants,
} from '@/lib/labels';

/**
 * 知识结构树：按章节分组展示知识节点。
 *
 * 掌握度只表示「当前处于哪个阶段」，不代表测得的水平——节点详情里会同时
 * 给出证据来源，因此这里只显示阶段徽标，不显示百分比。
 *
 * **没有掌握度时显示「未评估」**：掌握度依赖评估记录，本阶段尚未接入。
 * 补一个 `not-started` 会把"还没测过"说成测量结果；这里如实显示缺省状态，
 * 并且不再配一个证据来源徽标（没有证据，就没有来源可标）。
 */
export type KnowledgeTreeProps = {
	chapters: KnowledgeChapter[];
	nodes: KnowledgeNode[];
	/** 当前选中的节点 id。 */
	selectedNodeId?: string;
	onSelectNode?: (nodeId: string) => void;
	/** 提供时每个节点显示编辑入口。 */
	onEditNode?: (node: KnowledgeNode) => void;
	/** 提供时每个节点显示删除入口（二次确认由调用方负责）。 */
	onDeleteNode?: (node: KnowledgeNode) => void;
	/** 提供时每个章节标题旁显示「添加知识点」。 */
	onCreateNode?: (chapterId: string) => void;
	/** 提供时每个章节标题旁显示编辑入口。 */
	onEditChapter?: (chapter: KnowledgeChapter) => void;
	/** 提供时每个章节标题旁显示删除入口（二次确认由调用方负责）。 */
	onDeleteChapter?: (chapter: KnowledgeChapter) => void;
	/** 提供时每个章节显示上移 / 下移（`-1` 上移，`1` 下移）。 */
	onMoveChapter?: (chapter: KnowledgeChapter, direction: -1 | 1) => void;
	/** 提供时每个节点显示上移 / 下移（在所属章节内）。 */
	onMoveNode?: (node: KnowledgeNode, direction: -1 | 1) => void;
	emptyTitle?: string;
	emptyDescription?: string;
};

export function KnowledgeTree({
	chapters,
	nodes,
	selectedNodeId,
	onSelectNode,
	onEditNode,
	onDeleteNode,
	onCreateNode,
	onEditChapter,
	onDeleteChapter,
	onMoveChapter,
	onMoveNode,
	emptyTitle = '还没有知识节点',
	emptyDescription = '知识结构由项目覆盖的知识点组成，会在这里按章节展开。',
}: KnowledgeTreeProps) {
	const [collapsed, setCollapsed] = useState<string[]>([]);

	// 只有**章节与节点都为空**才是真的没有知识结构。有章节但没有节点时，
	// 仍然要渲染章节，否则用户没有地方「添加知识点」。
	if (nodes.length === 0 && chapters.length === 0) {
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

	const chapterActions = (chapter: KnowledgeChapter) =>
		onCreateNode || onEditChapter || onDeleteChapter || onMoveChapter ? (
			<span className="ml-auto flex shrink-0 items-center gap-0.5">
				{onMoveChapter ? (
					<>
						<Button
							type="button"
							variant="ghost"
							size="icon-xs"
							className="text-text-tertiary hover:text-foreground"
							aria-label={`上移章节「${chapter.title}」`}
							onClick={() => onMoveChapter(chapter, -1)}
						>
							<ArrowUpIcon className="size-3.5" aria-hidden />
						</Button>
						<Button
							type="button"
							variant="ghost"
							size="icon-xs"
							className="text-text-tertiary hover:text-foreground"
							aria-label={`下移章节「${chapter.title}」`}
							onClick={() => onMoveChapter(chapter, 1)}
						>
							<ArrowDownIcon className="size-3.5" aria-hidden />
						</Button>
					</>
				) : null}
				{onCreateNode ? (
					<Button
						type="button"
						variant="ghost"
						size="icon-xs"
						className="text-text-tertiary hover:text-foreground"
						aria-label={`为「${chapter.title}」添加知识点`}
						onClick={() => onCreateNode(chapter.id)}
					>
						<PlusIcon className="size-3.5" aria-hidden />
					</Button>
				) : null}
				{onEditChapter ? (
					<Button
						type="button"
						variant="ghost"
						size="icon-xs"
						className="text-text-tertiary hover:text-foreground"
						aria-label={`编辑章节「${chapter.title}」`}
						onClick={() => onEditChapter(chapter)}
					>
						<PencilIcon className="size-3.5" aria-hidden />
					</Button>
				) : null}
				{onDeleteChapter ? (
					<Button
						type="button"
						variant="ghost"
						size="icon-xs"
						className="text-text-tertiary hover:text-destructive"
						aria-label={`删除章节「${chapter.title}」`}
						onClick={() => onDeleteChapter(chapter)}
					>
						<Trash2Icon className="size-3.5" aria-hidden />
					</Button>
				) : null}
			</span>
		) : null;

	return (
		<div className="flex flex-col gap-3" data-testid="knowledge-tree">
			{chapters.map((chapter) => {
				const chapterNodes = nodes.filter((node) => node.chapterId === chapter.id);
				const isCollapsed = collapsed.includes(chapter.id);

				return (
					<Collapsible
						key={chapter.id}
						open={!isCollapsed}
						onOpenChange={() => toggle(chapter.id)}
					>
						<div className="flex items-center gap-1">
							<CollapsibleTrigger asChild>
								<Button
									variant="ghost"
									size="sm"
									className="min-w-0 flex-1 justify-start gap-2 px-1"
									data-testid={`knowledge-chapter-${chapter.id}`}
								>
									<ChevronRightIcon
										className={`size-4 shrink-0 text-text-tertiary transition-transform ${
											isCollapsed ? '' : 'rotate-90'
										}`}
									/>
									<span className="truncate font-medium">{chapter.title}</span>
									<span className="shrink-0 text-xs text-text-tertiary">
										{chapterNodes.length} 个节点
									</span>
								</Button>
							</CollapsibleTrigger>
							{chapterActions(chapter)}
						</div>
						<CollapsibleContent>
							{chapterNodes.length === 0 ? (
								<p className="px-1 py-2 text-xs text-text-tertiary">
									这个章节还没有知识点。
								</p>
							) : (
								<ItemGroup data-size="sm" className="mt-2">
									{chapterNodes.map((node) => {
										const selected = node.id === selectedNodeId;
										return (
											<Item
												key={node.id}
												variant="outline"
												size="sm"
												className={
													selected ? 'border-primary/50 bg-primary/5' : undefined
												}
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
												<ItemActions className="flex shrink-0 flex-col items-end gap-1">
													{node.mastery ? (
														<>
															<Badge
																variant={masteryLevelVariants[node.mastery.level]}
															>
																{masteryLevelLabels[node.mastery.level]}
															</Badge>
															<Badge
																variant={evidenceBasisVariants[node.mastery.basis]}
																data-testid="knowledge-node-evidence-basis"
															>
																{evidenceBasisLabels[node.mastery.basis]}
															</Badge>
														</>
													) : (
														<Badge
															variant="outline"
															data-testid="knowledge-node-unassessed"
														>
															未评估
														</Badge>
													)}
													{onEditNode || onDeleteNode || onMoveNode ? (
														<span className="flex items-center gap-0.5">
															{onMoveNode ? (
																<>
																	<Button
																		type="button"
																		variant="ghost"
																		size="icon-xs"
																		className="text-text-tertiary hover:text-foreground"
																		aria-label={`上移「${node.title}」`}
																		onClick={() => onMoveNode(node, -1)}
																	>
																		<ArrowUpIcon className="size-3.5" aria-hidden />
																	</Button>
																	<Button
																		type="button"
																		variant="ghost"
																		size="icon-xs"
																		className="text-text-tertiary hover:text-foreground"
																		aria-label={`下移「${node.title}」`}
																		onClick={() => onMoveNode(node, 1)}
																	>
																		<ArrowDownIcon className="size-3.5" aria-hidden />
																	</Button>
																</>
															) : null}
															{onEditNode ? (
																<Button
																	type="button"
																	variant="ghost"
																	size="icon-xs"
																	className="text-text-tertiary hover:text-foreground"
																	aria-label={`编辑「${node.title}」`}
																	onClick={() => onEditNode(node)}
																>
																	<PencilIcon className="size-3.5" aria-hidden />
																</Button>
															) : null}
															{onDeleteNode ? (
																<Button
																	type="button"
																	variant="ghost"
																	size="icon-xs"
																	className="text-text-tertiary hover:text-destructive"
																	aria-label={`删除「${node.title}」`}
																	onClick={() => onDeleteNode(node)}
																>
																	<Trash2Icon className="size-3.5" aria-hidden />
																</Button>
															) : null}
														</span>
													) : null}
												</ItemActions>
											</Item>
										);
									})}
								</ItemGroup>
							)}
						</CollapsibleContent>
					</Collapsible>
				);
			})}
		</div>
	);
}
