import {
	ArrowLeftIcon,
	BookOpenIcon,
	ExternalLinkIcon,
	FileTextIcon,
	NetworkIcon,
	QuoteIcon,
	SparklesIcon,
} from 'lucide-react';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';

import { PageContainer } from '@/components/layout/PageContainer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import { Separator } from '@/components/ui/separator';
import {
	useLearningChapters,
	useLearningKnowledgeNodesByResource,
	useLearningProjects,
	useLearningResource,
} from '@/hooks/use-learning-data';
import { formatDate } from '@/lib/format';
import { evidenceBasisLabels, evidenceBasisVariants, resourceTypeLabels } from '@/lib/labels';

/**
 * 资源详情。
 *
 * 这一页的职责是**把来源讲清楚**：这份资料是什么、来自哪里、原文里说了什么、
 * 模型替它总结了什么、支撑了哪些知识点。
 *
 * 两条硬规则：
 *
 * 1. 章节与页码只在原始资料确实提供时才显示。没有就写「无可靠来源信息」，
 *    绝不推断一个看起来合理的页码。
 * 2. 原文摘录与模型生成摘要分区展示，并各自标明来源性质，避免模型的话被
 *    当成资料里的话。
 */
export function ResourceDetailPage() {
	const { resourceId = '' } = useParams();
	const { data: resource, isLoading } = useLearningResource(resourceId);
	const { data: relatedNodes = [] } = useLearningKnowledgeNodesByResource(resourceId);
	const { data: projects = [] } = useLearningProjects();
	const { data: chapters = [] } = useLearningChapters();

	const relatedProjects = useMemo(
		() =>
			(resource?.projectIds ?? [])
				.map((projectId) => projects.find((project) => project.id === projectId))
				.filter((project): project is (typeof projects)[number] => Boolean(project)),
		[resource, projects],
	);

	const chapterTitle = (chapterId: string) =>
		chapters.find((chapter) => chapter.id === chapterId)?.title ?? chapterId;

	if (!resource) {
		return (
			<PageContainer
				breadcrumb={
					<Link
						to="/library"
						className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
					>
						<ArrowLeftIcon className="size-4" />
						资源库
					</Link>
				}
				title={isLoading ? '正在加载资源…' : '未找到该资源'}
				description={
					isLoading
						? '正在读取资源详情。'
						: '链接指向的资源不在当前数据集中，可能来自更早的会话。'
				}
			>
				<Empty className="py-10" data-testid="resource-not-found">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<FileTextIcon />
						</EmptyMedia>
						<EmptyTitle>没有这份资料</EmptyTitle>
						<EmptyDescription>
							资源库中不存在 id 为「{resourceId}」的资料。回到资源库重新选择。
						</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<Button asChild>
							<Link to="/library">
								<ArrowLeftIcon />
								回到资源库
							</Link>
						</Button>
					</EmptyContent>
				</Empty>
			</PageContainer>
		);
	}

	const location = resource.sourceLocation;

	return (
		<PageContainer
			breadcrumb={
				<Link
					to="/library"
					className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline"
				>
					<ArrowLeftIcon className="size-4" />
					资源库
				</Link>
			}
			title={
				<span className="flex flex-wrap items-center gap-2">
					{resource.title}
					<Badge variant="outline">{resourceTypeLabels[resource.type]}</Badge>
				</span>
			}
			description={resource.sourceName}
		>
			<div className="flex min-h-0 flex-1 flex-col gap-5">
				<div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
					<div className="flex flex-col gap-5">
						{/* ---------------------------- 文档身份 ---------------------------- */}
						<Card>
							<CardHeader className="border-b">
								<CardTitle>文档身份</CardTitle>
								<CardDescription>
									这份资料是什么、来自哪里、被哪些项目使用。
								</CardDescription>
							</CardHeader>
							<CardContent className="flex flex-col gap-3">
								<ItemGroup data-size="sm">
									<Item variant="outline" size="sm">
										<ItemMedia variant="icon">
											<FileTextIcon className="size-4 text-text-tertiary" />
										</ItemMedia>
										<ItemContent>
											<ItemTitle className="text-xs font-normal text-text-tertiary">
												来源
											</ItemTitle>
											<ItemDescription className="text-sm text-foreground">
												{resource.sourceName}
											</ItemDescription>
											{resource.sourceUrl && (
												<ItemDescription>
													<a
														href={resource.sourceUrl}
														target="_blank"
														rel="noreferrer"
														className="inline-flex items-center gap-1 text-xs hover:underline"
														data-testid="resource-source-url"
													>
														<ExternalLinkIcon className="size-3" />
														打开原始来源
													</a>
												</ItemDescription>
											)}
										</ItemContent>
									</Item>
									<Item variant="outline" size="sm">
										<ItemMedia variant="icon">
											<BookOpenIcon className="size-4 text-text-tertiary" />
										</ItemMedia>
										<ItemContent>
											<ItemTitle className="text-xs font-normal text-text-tertiary">
												分类与关键词
											</ItemTitle>
											<ItemDescription className="text-sm text-foreground">
												{resource.category}
											</ItemDescription>
											<ItemDescription>{resource.keywords.join(' · ')}</ItemDescription>
										</ItemContent>
									</Item>
									<Item variant="outline" size="sm">
										<ItemMedia variant="icon">
											<SparklesIcon className="size-4 text-text-tertiary" />
										</ItemMedia>
										<ItemContent>
											<ItemTitle className="text-xs font-normal text-text-tertiary">
												摘要来源
											</ItemTitle>
											<ItemDescription className="text-sm text-foreground">
												摘要由模型生成
											</ItemDescription>
											<ItemDescription>更新于 {formatDate(resource.updatedAt)}</ItemDescription>
										</ItemContent>
										<ItemActions className="shrink-0">
											<Badge variant={evidenceBasisVariants[resource.summaryBasis]}>
												{evidenceBasisLabels[resource.summaryBasis]}
											</Badge>
										</ItemActions>
									</Item>
								</ItemGroup>
							</CardContent>
						</Card>

						{/* --------------------------- 摘录与摘要 --------------------------- */}
						<div className="grid grid-cols-1 gap-5 md:grid-cols-2">
							<Card data-testid="resource-source-excerpt">
								<CardHeader className="border-b">
									<CardTitle className="flex items-center gap-2">
										<QuoteIcon className="size-4 text-text-tertiary" />
										原文摘录
									</CardTitle>
									<CardDescription>资料里确实存在的原文。</CardDescription>
								</CardHeader>
								<CardContent>
									{resource.sourceExcerpt ? (
										<blockquote className="border-l-2 border-primary/40 pl-3 text-sm leading-relaxed text-foreground">
											{resource.sourceExcerpt}
										</blockquote>
									) : (
										<p className="text-sm leading-relaxed text-text-tertiary">
											这份资料没有可靠的原文摘录。不做补写，也不从摘要里反推原文。
										</p>
									)}
								</CardContent>
							</Card>

							<Card data-testid="resource-model-summary">
								<CardHeader className="border-b">
									<CardTitle className="flex items-center gap-2">
										<SparklesIcon className="size-4 text-text-tertiary" />
										模型生成摘要
									</CardTitle>
									<CardDescription>模型对资料的概括，不是资料原话。</CardDescription>
								</CardHeader>
								<CardContent>
									<p className="text-sm leading-relaxed text-foreground">
										{resource.modelSummary}
									</p>
									<Separator className="my-3" />
									<p className="text-xs text-text-tertiary">
										来源性质：
										<Badge
											variant={evidenceBasisVariants[resource.summaryBasis]}
											className="ml-1"
										>
											{evidenceBasisLabels[resource.summaryBasis]}
										</Badge>
									</p>
								</CardContent>
							</Card>
						</div>

						{/* --------------------------- 关联知识点 --------------------------- */}
						<Card>
							<CardHeader className="border-b">
								<CardTitle>关联知识点</CardTitle>
								<CardDescription>
									这份资料支撑了哪些知识点——反向回答「出处」的问题。
								</CardDescription>
							</CardHeader>
							<CardContent>
								{relatedNodes.length === 0 ? (
									<p className="text-sm text-text-tertiary" data-testid="resource-nodes-empty">
										还没有知识点引用这份资料，它的价值暂时无法定位到具体学习目标。
									</p>
								) : (
									<ItemGroup data-size="sm">
										{relatedNodes.map((node) => (
											<Item
												key={node.id}
												variant="outline"
												size="sm"
												asChild
												data-testid="resource-related-node"
											>
												<Link to={`/knowledge?node=${node.id}`}>
													<ItemMedia variant="icon">
														<NetworkIcon className="size-4 text-text-tertiary" />
													</ItemMedia>
													<ItemContent>
														<ItemTitle>{node.title}</ItemTitle>
														<ItemDescription>
															{chapterTitle(node.chapterId)} · {node.objective}
														</ItemDescription>
													</ItemContent>
												</Link>
											</Item>
										))}
									</ItemGroup>
								)}
							</CardContent>
						</Card>
					</div>

					{/* ---------------------------- 侧栏 ---------------------------- */}
					<div className="flex flex-col gap-5">
						<Card data-testid="resource-source-location">
							<CardHeader className="border-b">
								<CardTitle>来源位置</CardTitle>
								<CardDescription>
									只在原始资料提供时才显示，没有就明确说明没有。
								</CardDescription>
							</CardHeader>
							<CardContent className="flex flex-col gap-3">
								<div className="flex flex-col gap-1">
									<span className="text-xs text-text-tertiary">章节</span>
									<span className="text-sm text-foreground">
										{location?.chapter ?? '无可靠来源信息'}
									</span>
								</div>
								<div className="flex flex-col gap-1">
									<span className="text-xs text-text-tertiary">页码</span>
									{location?.page ? (
										<span className="text-sm text-foreground">第 {location.page} 页</span>
									) : (
										<span className="text-sm text-text-tertiary" data-testid="resource-no-page">
											无可靠来源信息
										</span>
									)}
								</div>
								<p className="text-xs leading-relaxed text-text-tertiary">
									这份资料的类型是{resourceTypeLabels[resource.type]}。
									{location?.page
										? '原始资料带有页码，可以直接回到对应位置。'
										: '原始资料没有提供页码，系统不会推断一个页码出来。'}
								</p>
							</CardContent>
						</Card>

						<Card>
							<CardHeader className="border-b">
								<CardTitle>关联学习项目</CardTitle>
								<CardDescription>这份资料被哪些项目使用。</CardDescription>
							</CardHeader>
							<CardContent>
								{relatedProjects.length === 0 ? (
									<p className="text-sm text-text-tertiary" data-testid="resource-projects-empty">
										这份资料还没有挂到任何学习项目上。
									</p>
								) : (
									<ItemGroup data-size="sm">
										{relatedProjects.map((project) => (
											<Item
												key={project.id}
												variant="outline"
												size="sm"
												asChild
												data-testid="resource-related-project"
											>
												<Link to={`/projects/${project.id}`}>
													<ItemContent>
														<ItemTitle>{project.name}</ItemTitle>
														<ItemDescription>{project.subject}</ItemDescription>
													</ItemContent>
												</Link>
											</Item>
										))}
									</ItemGroup>
								)}
							</CardContent>
						</Card>
					</div>
				</div>

				<p className="flex items-center gap-2 text-xs text-text-tertiary">
					<Badge variant="outline">演示数据</Badge>
					摘要与证据均来自演示数据集，不是真实学习记录。
				</p>
			</div>
		</PageContainer>
	);
}
