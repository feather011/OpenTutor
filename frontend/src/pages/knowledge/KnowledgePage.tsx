import { NetworkIcon } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';

import { KnowledgeWorkspace } from '@/components/knowledge/KnowledgeWorkspace';
import { PageContainer } from '@/components/layout/PageContainer';
import { Button } from '@/components/ui/button';
import { EmptyDescription } from '@/components/ui/empty';
import { useLearningProjects } from '@/hooks/use-learning-data';

/**
 * 全局知识结构页。
 *
 * 知识结构回答「先学什么、再学什么」：章节 → 知识点 → 前置关系 → 支撑资源。
 * 本页把管理操作（章节 / 知识点的增删改、资源关联）都放在同一个工作区里，
 * 项目知识结构页签复用它，因此两处的展示口径与写操作不会分叉。
 *
 * 筛选与选中状态写在 URL 上（`project` 与 `node`），因此刷新页面后仍然
 * 停在同一个知识点上，资源详情页也能直接跳到某个节点。
 *
 * 掌握度**不在本阶段**：知识点没有评估记录时显示「未评估」，不伪造等级。
 */
export function KnowledgePage() {
	const [searchParams, setSearchParams] = useSearchParams();
	const {
		data: projects = [],
		isLoading: projectsLoading,
		isError: projectsError,
	} = useLearningProjects();

	const urlProjectId = searchParams.get('project') ?? '';
	const urlNodeId = searchParams.get('node') ?? '';
	const selectedProject = projects.find((project) => project.id === urlProjectId);

	const changeProject = (projectId: string) => {
		const next = new URLSearchParams(searchParams);
		if (projectId) {
			next.set('project', projectId);
		} else {
			next.delete('project');
		}
		// 切换项目时清掉节点选择：上一个项目选中的节点不一定属于新项目。
		next.delete('node');
		setSearchParams(next);
	};

	const selectNode = (nodeId: string | undefined) => {
		const next = new URLSearchParams(searchParams);
		if (nodeId) {
			next.set('node', nodeId);
		} else {
			next.delete('node');
		}
		setSearchParams(next, { replace: true });
	};

	return (
		<PageContainer
			title="知识结构"
			description="章节 → 知识点 → 前置关系 → 支撑资源。掌握度由已完成的评估推导；没有证据时显示「未评估」。"
		>
			<div className="flex min-h-0 flex-1 flex-col gap-4">
				{projectsError ? (
					<p className="text-xs text-text-tertiary">
						项目列表未能载入，按项目筛选暂不可用；知识结构仍按当前账号展示。
					</p>
				) : null}

				<div
					className="flex flex-wrap items-center gap-1.5"
					role="group"
					aria-label="按学习项目筛选知识结构"
				>
					<Button
						size="sm"
						variant={urlProjectId === '' ? 'default' : 'outline'}
						onClick={() => changeProject('')}
						data-testid="knowledge-project-all"
					>
						全部项目
					</Button>
					{projects.map((project) => (
						<Button
							key={project.id}
							size="sm"
							variant={urlProjectId === project.id ? 'default' : 'outline'}
							onClick={() => changeProject(project.id)}
							data-testid={`knowledge-project-${project.id}`}
						>
							{project.name}
							<span className="tabular-nums opacity-70">
								{projectsLoading ? '—' : project.knowledgeNodeIds.length}
							</span>
						</Button>
					))}
				</div>

				{urlProjectId !== '' && !selectedProject && !projectsLoading ? (
					<div className="flex flex-col items-start gap-2">
						<EmptyDescription>
							链接指向的学习项目不存在或不属于当前账号，已回到全部项目视图。
						</EmptyDescription>
						<Button variant="outline" size="sm" onClick={() => changeProject('')}>
							<NetworkIcon />
							查看全部项目
						</Button>
					</div>
				) : null}

				<KnowledgeWorkspace
					project={selectedProject}
					selectedNodeId={urlNodeId || undefined}
					onSelectNode={selectNode}
				/>

			</div>
		</PageContainer>
	);
}
