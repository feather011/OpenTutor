import { FolderKanbanIcon, PlusIcon, SearchIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { PageContainer } from '@/components/layout/PageContainer';
import { ProjectCard } from '@/components/project/ProjectCard';
import { ProjectFormDialog } from '@/components/project/ProjectFormDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import type { LearningProject, ProjectStatus } from '@/domain/learning';
import {
	useLearningActivities,
	useLearningProjects,
	useLearningTasks,
} from '@/hooks/use-learning-data';
import { projectStatusLabels } from '@/lib/labels';

type StatusFilter = 'all' | ProjectStatus;

const STATUS_FILTERS: Array<{ value: StatusFilter; label: string }> = [
	{ value: 'all', label: '全部' },
	{ value: 'active', label: projectStatusLabels.active },
	{ value: 'paused', label: projectStatusLabels.paused },
	{ value: 'completed', label: projectStatusLabels.completed },
];

/**
 * 学习项目列表。
 *
 * 项目是学习的入口，因此这张页面必须能回答两个问题：我在学哪些项目、
 * 以及哪一个值得现在打开。筛选与搜索同时作用于状态与名称，命中数量始终
 * 显示在过滤条上，避免出现「不知道是筛选错了还是数据没了」的情况。
 */
export function ProjectsPage() {
	const navigate = useNavigate();
	const { data: projects = [], isLoading } = useLearningProjects();
	const { data: tasks = [] } = useLearningTasks();
	const { data: activities = [] } = useLearningActivities();

	const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
	const [keyword, setKeyword] = useState('');
	const [createOpen, setCreateOpen] = useState(false);

	const normalizedKeyword = keyword.trim().toLowerCase();

	const filtered = useMemo(
		() =>
			projects.filter((project) => {
				const matchesStatus =
					statusFilter === 'all' || project.status === statusFilter;
				const matchesKeyword =
					normalizedKeyword === '' ||
					project.name.toLowerCase().includes(normalizedKeyword);
				return matchesStatus && matchesKeyword;
			}),
		[projects, statusFilter, normalizedKeyword],
	);

	const countByStatus = (status: StatusFilter) =>
		status === 'all'
			? projects.length
			: projects.filter((project) => project.status === status).length;

	const taskStats = (projectId: string) => {
		const scoped = tasks.filter((task) => task.projectId === projectId);
		return {
			done: scoped.filter((task) => task.status === 'done').length,
			total: scoped.length,
		};
	};

	const lastActivityOf = (projectId: string) => {
		const activity = activities.find((item) => item.projectId === projectId);
		return activity
			? { title: activity.title, occurredAt: activity.occurredAt }
			: undefined;
	};

	const hasFilter = statusFilter !== 'all' || normalizedKeyword !== '';

	const resetFilters = () => {
		setStatusFilter('all');
		setKeyword('');
	};

	return (
		<PageContainer
			title="学习项目"
			description="项目是学习的容器：资源、知识结构、任务、评估与导师会话都挂在项目下面。"
			actions={
				<Button onClick={() => setCreateOpen(true)} data-testid="create-project-button">
					<PlusIcon />
					新建项目
				</Button>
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
									onChange={(event) => setKeyword(event.target.value)}
									placeholder="搜索项目名称"
									className="pl-8"
									aria-label="搜索项目名称"
									data-testid="project-search-input"
								/>
							</div>
							<div
								className="flex flex-wrap items-center gap-1.5"
								role="group"
								aria-label="按项目状态筛选"
							>
								{STATUS_FILTERS.map((option) => {
									const selected = statusFilter === option.value;
									return (
										<Button
											key={option.value}
											size="sm"
											variant={selected ? 'default' : 'outline'}
											onClick={() => setStatusFilter(option.value)}
											data-testid={`status-filter-${option.value}`}
										>
											{option.label}
											<span className="tabular-nums opacity-70">
												{countByStatus(option.value)}
											</span>
										</Button>
									);
								})}
								{hasFilter && (
									<Button size="sm" variant="ghost" onClick={resetFilters}>
										清除筛选
									</Button>
								)}
							</div>
						</div>
						<p className="text-xs text-text-tertiary" data-testid="project-list-count">
							共 {projects.length} 个项目
							{hasFilter ? ` · 当前显示 ${filtered.length} 个` : ''}
							{isLoading ? ' · 正在加载…' : ''}
						</p>
					</CardContent>
				</Card>

				{filtered.length === 0 ? (
					<Empty className="py-10" data-testid="project-list-empty">
						<EmptyHeader>
							<EmptyMedia variant="icon">
								<FolderKanbanIcon />
							</EmptyMedia>
							<EmptyTitle>
								{projects.length === 0 ? '还没有学习项目' : '没有符合条件的项目'}
							</EmptyTitle>
							<EmptyDescription>
								{projects.length === 0
									? '创建一个项目，把资源、任务和导师会话都挂到它下面。'
									: '当前的状态筛选与名称搜索没有命中任何项目，试着放宽条件。'}
							</EmptyDescription>
						</EmptyHeader>
						<EmptyContent>
							{projects.length === 0 ? (
								<Button onClick={() => setCreateOpen(true)}>
									<PlusIcon />
									创建第一个项目
								</Button>
							) : (
								<Button variant="outline" onClick={resetFilters}>
									清除筛选条件
								</Button>
							)}
						</EmptyContent>
					</Empty>
				) : (
					<div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
						{filtered.map((project: LearningProject) => {
							const stats = taskStats(project.id);
							return (
								<ProjectCard
									key={project.id}
									project={project}
									doneTasks={stats.done}
									totalTasks={stats.total}
									lastActivity={lastActivityOf(project.id)}
								/>
							);
						})}
					</div>
				)}

				<p className="flex items-center gap-2 text-xs text-text-tertiary">
					<Badge variant="outline">演示数据</Badge>
					项目进度与证据条数来自演示数据集，不是真实测量结果。
				</p>
			</div>

			<ProjectFormDialog
				open={createOpen}
				onOpenChange={setCreateOpen}
				onSuccess={(project) => navigate(`/projects/${project.id}`)}
			/>
		</PageContainer>
	);
}
