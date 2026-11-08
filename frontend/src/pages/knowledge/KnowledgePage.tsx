import { NetworkIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { KnowledgeNodeDetail } from '@/components/knowledge/KnowledgeNodeDetail';
import { KnowledgeTree } from '@/components/knowledge/KnowledgeTree';
import { PageContainer } from '@/components/layout/PageContainer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import {
	useLearningChapters,
	useLearningKnowledgeNodes,
	useLearningProjects,
	useLearningResources,
} from '@/hooks/use-learning-data';

/**
 * 全局知识结构页。
 *
 * 知识结构回答「先学什么、再学什么」：章节 → 知识节点 → 前置关系。
 * 掌握度必须和它的证据一起出现，否则一个百分比会被误读成真实水平。
 *
 * 筛选与选中状态写在 URL 上（`project` 与 `node`），因此刷新页面后仍然
 * 停在同一个知识点上，资源详情页也能直接跳到某个节点。
 */
export function KnowledgePage() {
	const [searchParams, setSearchParams] = useSearchParams();
	const { data: allNodes = [], isLoading } = useLearningKnowledgeNodes();
	const { data: chapters = [] } = useLearningChapters();
	const { data: projects = [] } = useLearningProjects();
	const { data: resources = [] } = useLearningResources();

	const urlProjectId = searchParams.get('project') ?? '';
	const urlNodeId = searchParams.get('node') ?? '';

	const selectedProject = projects.find((project) => project.id === urlProjectId);

	/**
	 * 当前可见的节点集合。
	 *
	 * 按项目浏览时，节点归属以项目自己的 `knowledgeNodeIds` 为准；全局浏览
	 * 时展示全部节点。
	 */
	const visibleNodes = useMemo(() => {
		if (!selectedProject) {
			return allNodes;
		}
		const owned = new Set(selectedProject.knowledgeNodeIds);
		return allNodes.filter((node) => owned.has(node.id));
	}, [allNodes, selectedProject]);

	const visibleChapters = useMemo(
		() =>
			chapters.filter((chapter) =>
				visibleNodes.some((node) => node.chapterId === chapter.id),
			),
		[chapters, visibleNodes],
	);

	const [selectedNodeId, setSelectedNodeId] = useState<string | undefined>(
		urlNodeId || undefined,
	);
	const lastUrlNodeId = useRef(urlNodeId);

	// URL 上的节点变化时（前进 / 后退 / 外部链接），当前选中项跟着变。
	useEffect(() => {
		if (urlNodeId !== lastUrlNodeId.current) {
			lastUrlNodeId.current = urlNodeId;
			setSelectedNodeId(urlNodeId || undefined);
		}
	}, [urlNodeId]);

	const visibleNodeIds = useMemo(
		() => new Set(visibleNodes.map((node) => node.id)),
		[visibleNodes],
	);

	const selectNode = useCallback(
		(nodeId: string | undefined) => {
			setSelectedNodeId(nodeId);
			lastUrlNodeId.current = nodeId ?? '';
			const next = new URLSearchParams(searchParams);
			if (nodeId) {
				next.set('node', nodeId);
			} else {
				next.delete('node');
			}
			// 目标节点不在当前项目的覆盖范围时（跨项目的前置知识点），
			// 退回全局浏览，否则点了却看不到选中项。
			if (nodeId && urlProjectId && !visibleNodeIds.has(nodeId)) {
				next.delete('project');
			}
			setSearchParams(next, { replace: true });
		},
		[searchParams, setSearchParams, urlProjectId, visibleNodeIds],
	);

	const selectedNode = useMemo(
		() => visibleNodes.find((node) => node.id === selectedNodeId) ?? visibleNodes[0],
		[visibleNodes, selectedNodeId],
	);

	const changeProject = (projectId: string) => {
		const next = new URLSearchParams(searchParams);
		if (projectId) {
			next.set('project', projectId);
		} else {
			next.delete('project');
		}
		// 切换项目时清掉节点选择：上一个项目选中的节点不一定属于新项目。
		next.delete('node');
		setSelectedNodeId(undefined);
		lastUrlNodeId.current = '';
		setSearchParams(next);
	};

	const nodeCountOf = (projectId: string) => {
		const project = projects.find((item) => item.id === projectId);
		return project?.knowledgeNodeIds.length ?? 0;
	};

	if (allNodes.length === 0) {
		return (
			<PageContainer
				title="知识结构"
				description="章节 → 知识节点 → 前置关系。掌握度必须能追溯到具体证据，演示数据会明确标注。"
			>
				<Empty className="py-10" data-testid="knowledge-empty">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<NetworkIcon />
						</EmptyMedia>
						<EmptyTitle>还没有知识结构数据</EmptyTitle>
						<EmptyDescription>
							知识结构由项目覆盖的知识点组成。当前还没有任何知识点数据，
							系统不会替你编造节点——没有结构就没有学习顺序。
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			</PageContainer>
		);
	}

	return (
		<PageContainer
			title="知识结构"
			description="章节 → 知识节点 → 前置关系。掌握度必须能追溯到具体证据，演示数据会明确标注。"
		>
			<div className="flex min-h-0 flex-1 flex-col gap-4">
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
						<span className="tabular-nums opacity-70">{allNodes.length}</span>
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
							<span className="tabular-nums opacity-70">{nodeCountOf(project.id)}</span>
						</Button>
					))}
				</div>

				{visibleNodes.length === 0 ? (
					<Empty className="py-10" data-testid="knowledge-project-empty">
						<EmptyHeader>
							<EmptyMedia variant="icon">
								<NetworkIcon />
							</EmptyMedia>
							<EmptyTitle>这个项目还没有覆盖任何知识点</EmptyTitle>
							<EmptyDescription>
								「{selectedProject?.name}」当前没有关联知识点，因此无法判断它的学习顺序。
							</EmptyDescription>
						</EmptyHeader>
						<EmptyContent>
							<Button variant="outline" onClick={() => changeProject('')}>
								查看全部项目
							</Button>
						</EmptyContent>
					</Empty>
				) : (
					<div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
						<Card>
							<CardHeader className="border-b">
								<CardTitle>章节结构</CardTitle>
								<CardDescription>
									{visibleChapters.length} 个章节 · {visibleNodes.length} 个知识点
									{isLoading ? ' · 正在加载…' : ''}
								</CardDescription>
							</CardHeader>
							<CardContent>
								<KnowledgeTree
									chapters={visibleChapters}
									nodes={visibleNodes}
									selectedNodeId={selectedNode?.id}
									onSelectNode={(nodeId) => selectNode(nodeId)}
								/>
							</CardContent>
						</Card>

						{selectedNode && (
							<KnowledgeNodeDetail
								node={selectedNode}
								nodes={allNodes}
								resources={resources}
								onSelectNode={(nodeId) => selectNode(nodeId)}
							/>
						)}
					</div>
				)}

				<p className="flex items-center gap-2 text-xs text-text-tertiary">
					<Badge variant="outline">演示数据</Badge>
					掌握度与证据来自演示数据集，不代表真实测量结果。
				</p>
			</div>
		</PageContainer>
	);
}
