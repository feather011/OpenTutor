import {
	ArrowLeftIcon,
	BookOpenIcon,
	DownloadIcon,
	ExternalLinkIcon,
	FileTextIcon,
	MessageCircleIcon,
	NetworkIcon,
	QuoteIcon,
	SparklesIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';

import { downloadResourceFile, describeApiError } from '@/api/domain/learning';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { QueryErrorState } from '@/components/common/QueryErrorState';
import { SourceNotice } from '@/components/common/SourceNotice';
import { ResourceNodesDialog } from '@/components/knowledge/ResourceNodesDialog';
import { PageContainer } from '@/components/layout/PageContainer';
import { AskMentorDialog } from '@/components/mentor/AskMentorDialog';
import { ResourceFormDialog } from '@/components/resource/ResourceFormDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from '@/components/ui/empty';
import {
	Item,
	ItemActions,
	ItemContent,
	ItemDescription,
	ItemGroup,
	ItemMedia,
	ItemTitle,
} from '@/components/ui/item';
import { Separator } from '@/components/ui/separator';
import {
	useAskMentorAboutResource,
	useDeleteResource,
	useLearningChapters,
	useLearningKnowledgeNodes,
	useLearningKnowledgeNodesByResource,
	useLearningProjects,
	useLearningResource,
} from '@/hooks/use-learning-data';
import { externalUrl } from '@/lib/external-url';
import { formatDate } from '@/lib/format';
import {
	evidenceBasisVariants,
	resourceSummaryBasisLabels,
	resourceTypeLabels,
} from '@/lib/labels';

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
function readableDate(value: string): string {
	const parsed = new Date(value);
	return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
}

export function ResourceDetailPage() {
	const { resourceId = '' } = useParams();
	const { data: resource, isLoading, isError, error, refetch } = useLearningResource(resourceId);
	const {
		data: relatedNodes = [],
		isError: nodesFailed,
		error: nodesError,
		refetch: refetchNodes,
	} = useLearningKnowledgeNodesByResource(resourceId);
	const {
		data: projects = [],
		isError: projectsFailed,
		error: projectsError,
		refetch: refetchProjects,
	} = useLearningProjects();
	const { data: chapters = [], error: chaptersError } = useLearningChapters();

	// 这些 hook 必须在任何 early return 之前调用——钩子顺序不能随分支变化。
	const navigate = useNavigate();
	const [formOpen, setFormOpen] = useState(false);
	const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
	const [nodesDialogOpen, setNodesDialogOpen] = useState(false);
	const deleteResource = useDeleteResource();
	const [downloading, setDownloading] = useState(false);
	const askMentor = useAskMentorAboutResource();
	const [projectPickerOpen, setProjectPickerOpen] = useState(false);
	const [mentorError, setMentorError] = useState<string | null>(null);
	const [readingPickerOpen, setReadingPickerOpen] = useState(false);
	const [readingError, setReadingError] = useState<string | null>(null);

	// 「管理关联知识点」需要当前账号的全部节点（候选按资源的项目筛）。
	// 只有打开对话框时才取——普通浏览资源详情不需要全量节点。
	const { data: allNodes = [] } = useLearningKnowledgeNodes({ enabled: nodesDialogOpen });

	const handleDownload = async (): Promise<void> => {
		if (!resource?.file || downloading) return;
		setDownloading(true);
		try {
			const blob = await downloadResourceFile(resource.id);
			const url = URL.createObjectURL(blob);
			const link = document.createElement('a');
			link.href = url;
			link.download = resource.file.name;
			document.body.appendChild(link);
			link.click();
			link.remove();
			window.setTimeout(() => URL.revokeObjectURL(url), 1000);
		} catch (cause) {
			toast.error(describeApiError(cause) ?? '下载原文件失败，请重试。');
		} finally {
			setDownloading(false);
		}
	};

	/**
	 * 从这份资料进入导师会话：复用该项目最近的会话，并把资料加入选中项。
	 * 项目不存在（已删除）或不属于当前账号时，服务端会拒绝，这里如实提示。
	 */
	const handleAskMentor = async (projectId: string): Promise<void> => {
		setMentorError(null);
		try {
			const session = await askMentor.mutateAsync({ projectId, resourceId });
			setProjectPickerOpen(false);
			navigate(
				`/mentor?session=${encodeURIComponent(session.id)}&project=${encodeURIComponent(projectId)}&scope=selected`,
			);
		} catch (cause) {
			const message = describeApiError(cause) ?? '打开导师会话失败，请重试。';
			setMentorError(message);
			toast.error(message);
		}
	};

	const handleOpenReading = (projectId: string): void => {
		setReadingPickerOpen(false);
		setReadingError(null);
		navigate(`/read/${resourceId}?projectId=${encodeURIComponent(projectId)}`);
	};

	const handleDelete = async (): Promise<void> => {
		if (!resource) {
			return;
		}
		try {
			await deleteResource.mutateAsync(resource.id);
			toast.success('资源已删除');
			navigate('/library');
		} catch {
			toast.error('删除失败，请稍后重试。');
		}
	};

	const relatedProjects = useMemo(
		() =>
			(resource?.projectIds ?? [])
				.map((projectId) => projects.find((project) => project.id === projectId))
				.filter((project): project is (typeof projects)[number] => Boolean(project)),
		[resource, projects],
	);

	const chapterTitle = (chapterId: string) =>
		chapters.find((chapter) => chapter.id === chapterId)?.title ?? chapterId;

	if (isLoading) {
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
				title="正在加载资源…"
				description="正在读取资源详情。"
			>
				<p className="text-sm text-text-tertiary" data-testid="resource-loading">
					正在读取资源详情…
				</p>
			</PageContainer>
		);
	}

	if (isError) {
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
				title="资源详情加载失败"
				description="没能读取这份资源的信息。"
			>
				<QueryErrorState error={error} onRetry={() => void refetch()} />
			</PageContainer>
		);
	}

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
				title="未找到该资源"
				description="链接指向的资源不在当前数据集中，可能来自更早的会话。"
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
					{resource.webSnapshot ? <Badge variant="secondary">网页快照</Badge> : null}
				</span>
			}
			description={resource.sourceName}
			actions={
				<span className="flex flex-wrap items-center gap-2">
					{resource.file || resource.webSnapshot ? (
						<Button
							data-testid="reading-open"
							disabled={resource.projectIds.length === 0}
							title={
								resource.projectIds.length === 0
									? '需要先把这份资料关联到一个学习项目'
									: '在原文旁阅读并提问'
							}
							onClick={() => {
								const [onlyProject] = resource.projectIds;
								if (resource.projectIds.length === 1 && onlyProject) {
									handleOpenReading(onlyProject);
									return;
								}
								setReadingError(null);
								setReadingPickerOpen(true);
							}}
						>
							<BookOpenIcon />
							读原文
						</Button>
					) : null}
					<Button
						variant="outline"
						data-testid="ask-mentor"
						disabled={resource.projectIds.length === 0 || askMentor.isPending}
						title={
							resource.projectIds.length === 0
								? '需要先把这份资料关联到一个学习项目'
								: '带着这份资料去问导师'
						}
						onClick={() => {
							const [onlyProject] = resource.projectIds;
							if (resource.projectIds.length === 1 && onlyProject) {
								void handleAskMentor(onlyProject);
								return;
							}
							setMentorError(null);
							setProjectPickerOpen(true);
						}}
					>
						<MessageCircleIcon />
						{askMentor.isPending ? '正在打开…' : '问导师'}
					</Button>
					{resource.file && (
						<Button onClick={() => void handleDownload()} disabled={downloading}>
							<DownloadIcon />
							{downloading ? '下载中…' : '下载原文件'}
						</Button>
					)}
					<Button variant="outline" onClick={() => setFormOpen(true)}>
						编辑
					</Button>
					<Button variant="ghost" onClick={() => setConfirmDeleteOpen(true)}>
						删除
					</Button>
				</span>
			}
		>
			<div className="flex min-h-0 flex-1 flex-col gap-5">
				<div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
					<div className="flex flex-col gap-5">
						{/* ---------------------------- 文档身份 ---------------------------- */}
						<Card>
							<CardHeader className="border-b">
								<CardTitle>文档身份</CardTitle>
								<CardDescription>这份资料是什么、来自哪里、被哪些项目使用。</CardDescription>
							</CardHeader>
							<CardContent className="flex flex-col gap-3">
								<ItemGroup data-size="sm">
									<Item variant="outline" size="sm">
										<ItemMedia variant="icon">
											<FileTextIcon className="size-4 text-text-tertiary" />
										</ItemMedia>
										<ItemContent>
											<ItemTitle className="text-xs font-normal text-text-tertiary">来源</ItemTitle>
											<ItemDescription className="text-sm text-foreground">
												{resource.sourceName}
											</ItemDescription>
											{externalUrl(resource.sourceUrl) && (
												<ItemDescription>
													<a
																href={externalUrl(resource.sourceUrl) ?? undefined}
														target="_blank"
														rel="noopener noreferrer"
														className="inline-flex items-center gap-1 text-xs hover:underline"
														data-testid="resource-source-url"
													>
														<ExternalLinkIcon className="size-3" />
														打开原始来源
													</a>
												</ItemDescription>
											)}
											{resource.webSnapshot ? (
												<ItemDescription className="text-xs text-text-tertiary">
													获取于 {readableDate(resource.webSnapshot.fetchedAt)}
												</ItemDescription>
											) : null}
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
												{resource.summaryBasis === 'none' ? '尚未生成摘要' : '摘要由模型生成'}
											</ItemDescription>
											<ItemDescription>更新于 {formatDate(resource.updatedAt)}</ItemDescription>
										</ItemContent>
										<ItemActions className="shrink-0">
											<Badge
												variant={
													resource.summaryBasis === 'none'
														? 'outline'
														: evidenceBasisVariants[resource.summaryBasis]
												}
											>
												{resourceSummaryBasisLabels[resource.summaryBasis]}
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
										{resource.summaryBasis === 'none'
											? '暂无模型摘要。这份资料由你创建，系统还没有为它生成摘要。'
											: resource.modelSummary}
									</p>
									<Separator className="my-3" />
									<p className="text-xs text-text-tertiary">
										来源性质：
										<Badge
											variant={
												resource.summaryBasis === 'none'
													? 'outline'
													: evidenceBasisVariants[resource.summaryBasis]
											}
											className="ml-1"
										>
											{resourceSummaryBasisLabels[resource.summaryBasis]}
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
								<div className="col-start-2 row-span-2 row-start-1 self-start justify-self-end">
									<Button
										variant="outline"
										size="sm"
										onClick={() => setNodesDialogOpen(true)}
										data-testid="resource-manage-nodes"
									>
										管理关联
									</Button>
								</div>
							</CardHeader>
							<CardContent>
								{nodesFailed ? (
									<QueryErrorState error={nodesError} onRetry={() => void refetchNodes()} />
								) : relatedNodes.length === 0 ? (
									<p className="text-sm text-text-tertiary" data-testid="resource-nodes-empty">
										还没有知识点引用这份资料，它的价值暂时无法定位到具体学习目标。
										可以用右上角的「管理关联」把它挂到知识点上。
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
								<CardDescription>只在原始资料提供时才显示，没有就明确说明没有。</CardDescription>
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
								{projectsFailed ? (
									<QueryErrorState error={projectsError} onRetry={() => void refetchProjects()} />
								) : relatedProjects.length === 0 ? (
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

				<AskMentorDialog
					open={projectPickerOpen}
					onOpenChange={setProjectPickerOpen}
					projects={(projects ?? [])
						.filter((project) => resource.projectIds.includes(project.id))
						.map((project) => ({ id: project.id, name: project.name }))}
					pending={askMentor.isPending}
					error={mentorError}
					onPick={(projectId) => void handleAskMentor(projectId)}
				/>
				<AskMentorDialog
					open={readingPickerOpen}
					onOpenChange={setReadingPickerOpen}
					projects={(projects ?? [])
						.filter((project) => resource.projectIds.includes(project.id))
						.map((project) => ({ id: project.id, name: project.name }))}
					pending={false}
					error={readingError}
					title="在哪个项目里阅读？"
					description="阅读页绑定一个学习项目；资料移出项目后，原文和旧引用都不再可读。"
					onPick={handleOpenReading}
				/>
				{resource.projectIds.length === 0 ? (
					<p className="text-xs text-text-tertiary">
						这份资料还没有关联学习项目，暂时不能带入导师会话。
					</p>
				) : null}
				<SourceNotice
					domains={[
						{ domain: 'resources', name: '资源', error },
						{
							domain: 'knowledge',
							name: '关联知识点',
							// 知识结构由节点与章节两次取数组成，任一失败都要如实标注。
							error: nodesError ?? chaptersError,
						},
					]}
					mockDescription="摘要与证据均来自演示数据集，不是真实学习记录。"
				/>
			</div>

			<ResourceNodesDialog
				open={nodesDialogOpen}
				onOpenChange={setNodesDialogOpen}
				resource={resource}
				nodes={allNodes}
			/>

			<ResourceFormDialog open={formOpen} onOpenChange={setFormOpen} resource={resource} />

			<ConfirmDialog
				open={confirmDeleteOpen}
				onOpenChange={setConfirmDeleteOpen}
				title="删除资源"
				description={`确定删除「${resource.title}」吗？此操作不可撤销。`}
				onConfirm={handleDelete}
				pending={deleteResource.isPending}
			/>
		</PageContainer>
	);
}
