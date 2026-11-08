import { MoreHorizontalIcon, PencilIcon, PlayIcon, PauseIcon, CheckCircleIcon } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';

import { Breadcrumb } from '@/components/layout/Breadcrumb';
import { PageContainer } from '@/components/layout/PageContainer';
import {
	projectTabLabels,
	resolveProjectTab,
} from '@/components/project/project-tabs';
import { ProjectFormDialog } from '@/components/project/ProjectFormDialog';
import { ProjectNav } from '@/components/project/ProjectNav';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import type { ProjectStatus } from '@/domain/learning';
import {
	useLearningAssessmentsByProject,
	useLearningKnowledgeNodesByProject,
	useLearningProject,
	useLearningResourcesByProject,
	useLearningTasksByProject,
	useUpdateLearningProject,
} from '@/hooks/use-learning-data';
import { formatDate } from '@/lib/format';
import { projectStatusLabels, projectStatusVariants } from '@/lib/labels';
import {
	ProjectAssessmentsSection,
	ProjectKnowledgeSection,
	ProjectOverviewSection,
	ProjectResourcesSection,
	ProjectTasksSection,
} from '@/pages/projects/project-sections';

const STATUS_ACTIONS: Array<{
	status: ProjectStatus;
	label: string;
	icon: typeof PlayIcon;
}> = [
	{ status: 'active', label: '标记为进行中', icon: PlayIcon },
	{ status: 'paused', label: '暂停项目', icon: PauseIcon },
	{ status: 'completed', label: '标记为已完成', icon: CheckCircleIcon },
];

/**
 * 学习项目详情。
 *
 * 项目是学习的容器，因此页头承载项目身份与操作入口，内部用页签切换五个
 * 维度（概览 / 资源 / 知识结构 / 任务 / 评估）。页签写在 URL 里，刷新与
 * 深链接都能回到同一个位置。
 */
export function ProjectDetailPage() {
	const { projectId = '' } = useParams();
	const { pathname } = useLocation();
	const navigate = useNavigate();
	const { data: project, isLoading } = useLearningProject(projectId);
	const { data: resources = [] } = useLearningResourcesByProject(projectId);
	const { data: tasks = [] } = useLearningTasksByProject(projectId);
	const { data: nodes = [] } = useLearningKnowledgeNodesByProject(projectId);
	const { data: assessments = [] } = useLearningAssessmentsByProject(projectId);
	const updateProject = useUpdateLearningProject();

	const [editOpen, setEditOpen] = useState(false);
	const activeTab = resolveProjectTab(pathname);

	const handleStatusChange = async (status: ProjectStatus) => {
		if (!project || project.status === status) {
			return;
		}
		await updateProject.mutateAsync({ projectId: project.id, patch: { status } });
		toast.success(`项目状态已改为「${projectStatusLabels[status]}」`);
	};

	if (isLoading) {
		return (
			<PageContainer title="正在读取项目…">
				<div className="flex flex-col gap-3">
					<Skeleton className="h-8 w-48 rounded-lg" />
					<Skeleton className="h-40 w-full rounded-xl" />
					<Skeleton className="h-40 w-full rounded-xl" />
				</div>
			</PageContainer>
		);
	}

	if (!project) {
		return (
			<PageContainer
				breadcrumb={<Breadcrumb items={[{ label: '学习项目', to: '/projects' }, { label: '项目不存在' }]} />}
				title="未找到该项目"
				description="链接指向的项目不在当前数据集中，可能来自更早的会话。"
			>
				<Card>
					<CardHeader>
						<CardTitle>可以这样继续</CardTitle>
						<CardDescription>回到项目列表，或创建一个新的学习项目。</CardDescription>
					</CardHeader>
					<CardContent className="flex flex-wrap gap-2">
						<Button asChild>
							<Link to="/projects">回到项目列表</Link>
						</Button>
					</CardContent>
				</Card>
			</PageContainer>
		);
	}

	return (
		<PageContainer
			breadcrumb={
				<Breadcrumb
					items={[{ label: '学习项目', to: '/projects' }, { label: project.name }]}
				/>
			}
			title={
				<span className="flex flex-wrap items-center gap-2">
					{project.name}
					<Badge variant={projectStatusVariants[project.status]}>
						{projectStatusLabels[project.status]}
					</Badge>
				</span>
			}
			description={project.goal || '尚未填写学习目标。'}
			actions={
				<>
					<Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
						<PencilIcon />
						编辑项目
					</Button>
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button variant="outline" size="sm" aria-label="更多项目操作">
								<MoreHorizontalIcon />
								更多
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end">
							<DropdownMenuLabel>项目状态</DropdownMenuLabel>
							{STATUS_ACTIONS.map((action) => {
								const Icon = action.icon;
								return (
									<DropdownMenuItem
										key={action.status}
										disabled={project.status === action.status}
										onSelect={() => handleStatusChange(action.status)}
									>
										<Icon />
										{action.label}
									</DropdownMenuItem>
								);
							})}
							<DropdownMenuSeparator />
							<DropdownMenuItem onSelect={() => navigate('/projects')}>
								返回项目列表
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
				</>
			}
		>
			<div className="flex min-h-0 flex-1 flex-col gap-5">
				<div className="flex flex-col gap-1">
					<span className="text-xs text-text-tertiary">
						{project.subject} · 创建于 {formatDate(project.createdAt)}
					</span>
				</div>

				<ProjectNav
					projectId={project.id}
					activeTab={activeTab}
					counts={{
						resources: resources.length,
						knowledge: nodes.length,
						tasks: tasks.length,
						assessments: assessments.length,
					}}
				/>

				<div className="flex flex-col gap-2">
					<span className="text-xs text-text-tertiary">
						当前页签：{projectTabLabels[activeTab]}
					</span>
					{activeTab === 'overview' && <ProjectOverviewSection project={project} />}
					{activeTab === 'resources' && <ProjectResourcesSection project={project} />}
					{activeTab === 'knowledge' && <ProjectKnowledgeSection project={project} />}
					{activeTab === 'tasks' && <ProjectTasksSection project={project} />}
					{activeTab === 'assessments' && <ProjectAssessmentsSection project={project} />}
				</div>
			</div>

			<ProjectFormDialog
				open={editOpen}
				onOpenChange={setEditOpen}
				project={project}
			/>
		</PageContainer>
	);
}
