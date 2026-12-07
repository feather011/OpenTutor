import { BookOpenIcon, SearchIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { QueryErrorState } from '@/components/common/QueryErrorState';
import { resolveDomainDisplayState } from '@/components/common/source-state';
import { SourceNotice } from '@/components/common/SourceNotice';
import { PageContainer } from '@/components/layout/PageContainer';
import { ResourceFormDialog } from '@/components/resource/ResourceFormDialog';
import { ResourceImportButton } from '@/components/resource/ResourceImportButton';
import { ResourceList } from '@/components/resource/ResourceList';
import { WebResourceImportButton } from '@/components/resource/WebResourceImportButton';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import type { Resource } from '@/domain/learning';
import {
	useDeleteResource,
	useDomainAvailability,
	useLearningProjects,
	useLearningResources,
} from '@/hooks/use-learning-data';
import { availabilityLabels } from '@/lib/labels';

/**
 * 资源库。
 *
 * 资源是「资料」这一侧的事实：每一份资料都必须能回答它从哪来、覆盖哪些
 * 知识点、属于哪些学习项目。因此这一页只做三件事——把资料列出来、让用户
 * 快速找到它、并且不丢失来源信息。
 *
 * 搜索与筛选状态写在 URL 查询参数里（`q` 与 `category`），因此刷新页面
 * 之后筛选条件还在，也可以把当前视图分享出去。
 */
export function ResourceLibraryPage() {
	const [searchParams, setSearchParams] = useSearchParams();
	const {
		data: resources = [],
		isLoading,
		isError,
		error,
		refetch,
	} = useLearningResources();
	const { data: projects = [] } = useLearningProjects();

	/** 资源领域当前的可用性（演示数据 / 真实数据 / 尚未接入后端），用于标注数量与来源。 */
	const resourcesSource = useDomainAvailability('resources');

	/**
	 * 资源领域当前的**展示状态**。
	 *
	 * 取数错误参与判定：api 模式下资源领域没有后端接口，取数会显式失败，
	 * 此时必须显示「尚未接入后端」而不是「真实数据」；其它错误则显示「未能载入」。
	 */
	const resourcesState = resolveDomainDisplayState(resourcesSource, error);

	/** URL 上的搜索词与分类，是筛选状态的唯一来源。 */
	const urlKeyword = searchParams.get('q') ?? '';
	const urlCategory = searchParams.get('category') ?? '';

	/**
	 * 输入框的值保存在本地 state 里，而不是直接绑定 URL。
	 *
	 * 原因是每次按键都会触发一次路由跳转，绑定 URL 会让受控输入在跳转
	 * 过程中丢字。本地 state 负责即时反馈，URL 只负责在刷新 / 分享 /
	 * 前进后退时把状态带回来。
	 */
	const [keyword, setKeyword] = useState(urlKeyword);
	const lastUrlKeyword = useRef(urlKeyword);

	// 浏览器前进 / 后退改变了 URL 时，输入框跟着回退。
	useEffect(() => {
		if (urlKeyword !== lastUrlKeyword.current) {
			lastUrlKeyword.current = urlKeyword;
			setKeyword(urlKeyword);
		}
	}, [urlKeyword]);

	const handleKeywordChange = (value: string) => {
		setKeyword(value);
		lastUrlKeyword.current = value;
		const next = new URLSearchParams(searchParams);
		if (value.trim() === '') {
			next.delete('q');
		} else {
			next.set('q', value);
		}
		// 逐字输入用 replace，避免每次按键都塞一条历史记录。
		setSearchParams(next, { replace: true });
	};

	const categories = useMemo(
		() => Array.from(new Set(resources.map((resource) => resource.category))).sort(),
		[resources],
	);

	const countByCategory = (category: string) =>
		category === ''
			? resources.length
			: resources.filter((resource) => resource.category === category).length;

	/**
	 * 数量标签。
	 *
	 * 查询失败时数量是**没查到**，不是「实测为 0」，因此显示为「—」。
	 */
	const countLabel = (count: number) => (isError ? '—' : String(count));

	const handleCategoryChange = (category: string) => {
		const next = new URLSearchParams(searchParams);
		if (category === '') {
			next.delete('category');
		} else {
			next.set('category', category);
		}
		// 分类切换是一次明确的操作，保留历史记录，前进后退可以回到上一个分类。
		setSearchParams(next);
	};

	const normalizedKeyword = keyword.trim().toLowerCase();

	const filtered = useMemo(
		() =>
			resources.filter((resource) => {
				const matchesCategory =
					urlCategory === '' || resource.category === urlCategory;
				const matchesKeyword =
					normalizedKeyword === '' ||
					resource.title.toLowerCase().includes(normalizedKeyword) ||
					resource.sourceName.toLowerCase().includes(normalizedKeyword);
				return matchesCategory && matchesKeyword;
			}),
		[resources, urlCategory, normalizedKeyword],
	);

	const projectNames = useMemo(() => {
		const names: Record<string, string> = {};
		for (const project of projects) {
			names[project.id] = project.name;
		}
		return names;
	}, [projects]);

	const hasFilter = urlCategory !== '' || normalizedKeyword !== '';

	const resetFilters = () => {
		setKeyword('');
		lastUrlKeyword.current = '';
		setSearchParams(new URLSearchParams(), { replace: true });
	};

	/** 新建 / 编辑对话框。`null` 表示新建。 */
	const [formOpen, setFormOpen] = useState(false);
	const [editingResource, setEditingResource] = useState<Resource | null>(null);
	/** 待确认删除的资源；`null` 表示没有待确认的操作。 */
	const [pendingDelete, setPendingDelete] = useState<Resource | null>(null);
	const deleteResource = useDeleteResource();

	const openCreate = () => {
		setEditingResource(null);
		setFormOpen(true);
	};

	const openEdit = (resource: Resource) => {
		setEditingResource(resource);
		setFormOpen(true);
	};

	const confirmDelete = async (): Promise<void> => {
		if (!pendingDelete) {
			return;
		}
		try {
			await deleteResource.mutateAsync(pendingDelete.id);
			toast.success('资源已删除');
			setPendingDelete(null);
		} catch {
			toast.error('删除失败，请稍后重试。');
		}
	};

	return (
		<PageContainer
			title="资源库"
			description="学习资料的统一入口。每条资源都保留原始来源信息，模型生成的摘要与原文摘录分开标记。"
			actions={
				<div className="flex flex-wrap items-center gap-2">
					<ResourceImportButton />
					<WebResourceImportButton />
					<Button onClick={openCreate} data-testid="resource-create-button">
						新建资源
					</Button>
				</div>
			}
		>
			<div className="flex min-h-0 flex-1 flex-col gap-4">
				<Card size="sm">
					<CardContent className="flex flex-col gap-3">
						<div className="flex flex-col gap-2 sm:flex-row sm:items-center">
							<div className="relative flex-1">
								<SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-text-tertiary" />
								<Input
									value={keyword}
									onChange={(event) => handleKeywordChange(event.target.value)}
									placeholder="搜索资源标题或来源"
									className="pl-8"
									aria-label="搜索资源标题或来源"
									data-testid="resource-search-input"
								/>
							</div>
							<div
								className="flex flex-wrap items-center gap-1.5"
								role="group"
								aria-label="按资源分类筛选"
							>
								<Button
									size="sm"
									variant={urlCategory === '' ? 'default' : 'outline'}
									onClick={() => handleCategoryChange('')}
									data-testid="resource-category-all"
								>
									全部
									<span className="tabular-nums opacity-70">
										{countLabel(countByCategory(''))}
									</span>
								</Button>
								{categories.map((category) => (
									<Button
										key={category}
										size="sm"
										variant={urlCategory === category ? 'default' : 'outline'}
										onClick={() => handleCategoryChange(category)}
										data-testid={`resource-category-${category}`}
									>
										{category}
										<span className="tabular-nums opacity-70">
											{countLabel(countByCategory(category))}
										</span>
									</Button>
								))}
								{hasFilter && (
									<Button size="sm" variant="ghost" onClick={resetFilters}>
										清除筛选
									</Button>
								)}
							</div>
						</div>
						<p className="text-xs text-text-tertiary" data-testid="resource-list-count">
							{isError
								? '资源数量暂不可用'
								: isLoading
									? '正在加载资源…'
									: `共 ${resources.length} 个资源`}
							{hasFilter && !isError && !isLoading
								? ` · 当前显示 ${filtered.length} 个`
								: ''}
							{` · ${availabilityLabels[resourcesState]}`}
						</p>
					</CardContent>
				</Card>

				{isLoading ? (
					<p
						className="py-10 text-center text-sm text-text-tertiary"
						data-testid="resource-list-loading"
					>
						正在加载资源…
					</p>
				) : isError ? (
					<QueryErrorState error={error} onRetry={() => void refetch()} />
				) : filtered.length === 0 ? (
					<Empty className="py-10" data-testid="resource-list-empty">
						<EmptyHeader>
							<EmptyMedia variant="icon">
								{resources.length === 0 ? <BookOpenIcon /> : <SearchIcon />}
							</EmptyMedia>
							<EmptyTitle>
								{resources.length === 0 ? '资源库还是空的' : '没有符合条件的资源'}
							</EmptyTitle>
							<EmptyDescription>
								{resources.length === 0
									? '资料解析完成之后才会出现在这里，并保留原始来源信息。'
									: '当前的分类筛选与关键词没有命中任何资源，试着放宽条件或换一个关键词。'}
							</EmptyDescription>
						</EmptyHeader>
						{resources.length > 0 && (
							<EmptyContent>
								<Button variant="outline" onClick={resetFilters}>
									清除筛选条件
								</Button>
							</EmptyContent>
						)}
					</Empty>
				) : (
					<ResourceList
						resources={filtered}
						projectNames={projectNames}
						onEdit={openEdit}
						onDelete={(resource) => setPendingDelete(resource)}
					/>
				)}

				<SourceNotice
					domains={[{ domain: 'resources', name: '资源', error }]}
					mockDescription="资源归属以资料自己声明的项目为准，来源与页码只在原始资料确实提供时才显示。"
				/>
			</div>

			<ResourceFormDialog
				open={formOpen}
				onOpenChange={setFormOpen}
				resource={editingResource}
			/>

			<ConfirmDialog
				open={pendingDelete !== null}
				onOpenChange={(open) => {
					if (!open) {
						setPendingDelete(null);
					}
				}}
				title="删除资源"
				description={
					pendingDelete ? `确定删除「${pendingDelete.title}」吗？此操作不可撤销。` : ''
				}
				onConfirm={confirmDelete}
				pending={deleteResource.isPending}
			/>
		</PageContainer>
	);
}
