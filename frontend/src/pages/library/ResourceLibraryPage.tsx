import { BookOpenIcon, FolderTreeIcon, SearchIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { PageContainer } from '@/components/layout/PageContainer';
import { ResourceList } from '@/components/resource/ResourceList';
import { Badge } from '@/components/ui/badge';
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
import { useLearningProjects, useLearningResources } from '@/hooks/use-learning-data';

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
	const { data: resources = [], isLoading } = useLearningResources();
	const { data: projects = [] } = useLearningProjects();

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

	return (
		<PageContainer
			title="资源库"
			description="学习资料的统一入口。每条资源都保留原始来源信息，模型生成的摘要与原文摘录分开标记。"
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
									<span className="tabular-nums opacity-70">{countByCategory('')}</span>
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
											{countByCategory(category)}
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
							共 {resources.length} 个资源
							{hasFilter ? ` · 当前显示 ${filtered.length} 个` : ''}
							{isLoading ? ' · 正在加载…' : ''}
						</p>
					</CardContent>
				</Card>

				{filtered.length === 0 ? (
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
					<ResourceList resources={filtered} projectNames={projectNames} />
				)}

				<p className="flex items-center gap-2 text-xs text-text-tertiary">
					<Badge variant="outline">演示数据</Badge>
					<FolderTreeIcon className="size-3.5" />
					资源归属以资料自己声明的项目为准，来源与页码只在原始资料确实提供时才显示。
				</p>
			</div>
		</PageContainer>
	);
}
