import { PlusIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { QueryErrorState } from '@/components/common/QueryErrorState';
import { SourceNotice } from '@/components/common/SourceNotice';
import { ChapterFormDialog } from '@/components/knowledge/ChapterFormDialog';
import { KnowledgeNodeDetail } from '@/components/knowledge/KnowledgeNodeDetail';
import { KnowledgeNodeFormDialog } from '@/components/knowledge/KnowledgeNodeFormDialog';
import { KnowledgeTree } from '@/components/knowledge/KnowledgeTree';
import { NodeResourcesDialog } from '@/components/knowledge/NodeResourcesDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import type { KnowledgeChapter, KnowledgeNode, LearningProject } from '@/domain/learning';
import {
	useDeleteChapter,
	useDeleteKnowledgeNode,
	useLearningChapters,
	useLearningKnowledgeNodes,
	useLearningResources,
	useUpdateChapter,
	useUpdateKnowledgeNode,
} from '@/hooks/use-learning-data';

const LOADING_TEXT = '正在加载知识结构…';

export type KnowledgeWorkspaceProps = {
	/** 固定到某个学习项目（项目知识结构页签）；省略则是跨项目视图。 */
	project?: LearningProject;
	/** 受控的选中节点（全局页把它写进 URL）。 */
	selectedNodeId?: string;
	onSelectNode?: (nodeId: string | undefined) => void;
};

/**
 * 知识结构工作区：章节树 + 节点详情 + 全部管理操作。
 *
 * 全局知识结构页与项目知识结构页签共用这一份实现，因此两处的展示口径、
 * 写操作与错误态不会分叉。区别只在 `project`：固定项目时章节与节点都由
 * 服务端按项目过滤，新建也默认落到该项目。
 *
 * 三条约定：
 *
 * - **任何一次取数失败都走错误态**，不把「没查到」渲染成「还没有知识结构」；
 * - **删除要说明连带影响**：删章节会删掉它的知识点，但**资源本身保留**；
 * - **掌握度缺失时说「未评估」**，不补一个假的等级。
 */
export function KnowledgeWorkspace({
	project,
	selectedNodeId: controlledNodeId,
	onSelectNode,
}: KnowledgeWorkspaceProps) {
	const chaptersQuery = useLearningChapters(project ? { projectId: project.id } : {});
	const nodesQuery = useLearningKnowledgeNodes(project ? { projectId: project.id } : {});
	const resourcesQuery = useLearningResources();

	const { data: chapters = [] } = chaptersQuery;
	const { data: nodes = [] } = nodesQuery;
	const { data: resources = [] } = resourcesQuery;

	const deleteChapter = useDeleteChapter();
	const deleteNode = useDeleteKnowledgeNode();
	const updateChapter = useUpdateChapter();
	const updateNode = useUpdateKnowledgeNode();

	const [internalNodeId, setInternalNodeId] = useState<string | undefined>(undefined);
	const selectedNodeId = controlledNodeId ?? internalNodeId;
	const selectNode = (nodeId: string | undefined) => {
		setInternalNodeId(nodeId);
		onSelectNode?.(nodeId);
	};
	const selectedNode = nodes.find((node) => node.id === selectedNodeId) ?? nodes[0];

	const [chapterFormOpen, setChapterFormOpen] = useState(false);
	const [editingChapter, setEditingChapter] = useState<KnowledgeChapter | null>(null);
	const [nodeFormOpen, setNodeFormOpen] = useState(false);
	const [editingNode, setEditingNode] = useState<KnowledgeNode | null>(null);
	const [nodeFormChapterId, setNodeFormChapterId] = useState('');
	const [pendingChapterDelete, setPendingChapterDelete] = useState<KnowledgeChapter | null>(null);
	const [pendingNodeDelete, setPendingNodeDelete] = useState<KnowledgeNode | null>(null);
	const [resourceNodeId, setResourceNodeId] = useState<string | null>(null);

	const resourceNode = nodes.find((node) => node.id === resourceNodeId) ?? null;

	/** 删除章节时一并删除的知识点数——确认框要把连带影响说清楚。 */
	const nodesOfPendingChapter = useMemo(
		() =>
			pendingChapterDelete
				? nodes.filter((node) => node.chapterId === pendingChapterDelete.id).length
				: 0,
		[nodes, pendingChapterDelete],
	);

	// 只有章节与节点决定这一页能不能用。资源取数失败只影响「关联资源」那一块——
	// 把整个知识结构拖成错误态，等于用另一个领域的问题抹掉本领域的真实数据。
	const failedQuery = [chaptersQuery, nodesQuery].find((query) => query.isError);
	if (failedQuery) {
		return (
			<QueryErrorState
				error={failedQuery.error}
				onRetry={() => void failedQuery.refetch()}
			/>
		);
	}

	if (chaptersQuery.isLoading || nodesQuery.isLoading) {
		return <p className="text-sm text-text-tertiary">{LOADING_TEXT}</p>;
	}

	const openCreateChapter = () => {
		setEditingChapter(null);
		setChapterFormOpen(true);
	};

	const openEditChapter = (chapter: KnowledgeChapter) => {
		setEditingChapter(chapter);
		setChapterFormOpen(true);
	};

	const openCreateNode = (chapterId: string) => {
		setEditingNode(null);
		setNodeFormChapterId(chapterId);
		setNodeFormOpen(true);
	};

	const openEditNode = (node: KnowledgeNode) => {
		setEditingNode(node);
		setNodeFormChapterId(node.chapterId);
		setNodeFormOpen(true);
	};

	const confirmDeleteChapter = async (): Promise<void> => {
		if (!pendingChapterDelete) {
			return;
		}
		try {
			await deleteChapter.mutateAsync(pendingChapterDelete.id);
			toast.success('章节已删除');
			setPendingChapterDelete(null);
		} catch {
			toast.error('删除失败，请稍后重试。');
		}
	};

	const confirmDeleteNode = async (): Promise<void> => {
		if (!pendingNodeDelete) {
			return;
		}
		try {
			await deleteNode.mutateAsync(pendingNodeDelete.id);
			toast.success('知识点已删除');
			setPendingNodeDelete(null);
		} catch {
			toast.error('删除失败，请稍后重试。');
		}
	};

	/** 上移 / 下移：与相邻项交换 position（两次 PATCH）。 */
	const moveChapter = async (chapter: KnowledgeChapter, direction: -1 | 1) => {
		const siblings = chapters
			.filter((item) => item.projectId === chapter.projectId)
			.slice()
			.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
		const index = siblings.findIndex((item) => item.id === chapter.id);
		const target = siblings[index + direction];
		if (!target) {
			return;
		}
		try {
			await updateChapter.mutateAsync({
				chapterId: chapter.id,
				patch: { position: target.position },
			});
			await updateChapter.mutateAsync({
				chapterId: target.id,
				patch: { position: chapter.position },
			});
		} catch {
			toast.error('排序失败，请稍后重试。');
		}
	};

	const moveNode = async (node: KnowledgeNode, direction: -1 | 1) => {
		const siblings = nodes
			.filter((item) => item.chapterId === node.chapterId)
			.slice()
			.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
		const index = siblings.findIndex((item) => item.id === node.id);
		const target = siblings[index + direction];
		if (!target) {
			return;
		}
		try {
			await updateNode.mutateAsync({
				nodeId: node.id,
				patch: { position: target.position },
			});
			await updateNode.mutateAsync({
				nodeId: target.id,
				patch: { position: node.position },
			});
		} catch {
			toast.error('排序失败，请稍后重试。');
		}
	};

	const isEmpty = chapters.length === 0 && nodes.length === 0;
	const contextLabel = project ? `「${project.name}」` : '当前账号';

	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<p className="text-sm text-muted-foreground">
					{isEmpty
						? `${contextLabel}还没有知识结构。先建一个章节，再往里添加知识点。`
						: `${contextLabel}有 ${chapters.length} 个章节、${nodes.length} 个知识点。知识点可以关联项目里的学习资源。`}
				</p>
				<div className="flex flex-wrap items-center gap-2">
					<Button
						variant="outline"
						size="sm"
						onClick={openCreateChapter}
						data-testid="knowledge-create-chapter"
					>
						<PlusIcon />
						新建章节
					</Button>
					<Button
						size="sm"
						onClick={() => openCreateNode(chapters[0]?.id ?? '')}
						disabled={chapters.length === 0}
						data-testid="knowledge-create-node"
					>
						<PlusIcon />
						新建知识点
					</Button>
				</div>
			</div>

			{isEmpty ? (
				<Empty className="py-10" data-testid="knowledge-empty">
					<EmptyHeader>
						<EmptyTitle>还没有知识结构</EmptyTitle>
						<EmptyDescription>
							知识结构由章节与知识点组成。系统不会替你编造节点——没有结构就没有学习顺序。
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : (
				<div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
					<Card>
						<CardHeader className="border-b">
							<CardTitle>章节结构</CardTitle>
							<CardDescription>
								{chapters.length} 个章节 · {nodes.length} 个知识点
							</CardDescription>
						</CardHeader>
						<CardContent>
							<KnowledgeTree
								chapters={chapters}
								nodes={nodes}
								selectedNodeId={selectedNode?.id}
								onSelectNode={(nodeId) => selectNode(nodeId)}
								onCreateNode={openCreateNode}
								onEditNode={openEditNode}
								onDeleteNode={(node) => setPendingNodeDelete(node)}
								onMoveNode={(node, direction) => void moveNode(node, direction)}
								onEditChapter={openEditChapter}
								onDeleteChapter={(chapter) => setPendingChapterDelete(chapter)}
								onMoveChapter={(chapter, direction) =>
									void moveChapter(chapter, direction)
								}
							/>
						</CardContent>
					</Card>

					{selectedNode ? (
						<KnowledgeNodeDetail
							node={selectedNode}
							nodes={nodes}
							resources={resources}
							resourcesError={resourcesQuery.isError}
							onSelectNode={(nodeId) => selectNode(nodeId)}
							onManageResources={(node) => setResourceNodeId(node.id)}
						/>
					) : (
						<Card>
							<CardHeader>
								<CardTitle>先选一个知识点</CardTitle>
								<CardDescription>
									章节里还没有知识点。点章节标题旁的「+」添加第一个。
								</CardDescription>
							</CardHeader>
						</Card>
					)}
				</div>
			)}

			<SourceNotice
				domains={[
					{ domain: 'knowledge', name: '知识结构' },
					// 节点详情会展示资源标题，因此资源的来源同样要标出来。
					{ domain: 'resources', name: '关联资源', error: resourcesQuery.error },
				]}
				mockDescription="章节、知识点、掌握度与关联资源都来自演示数据集，不是真实学习记录。"
			/>

			<ChapterFormDialog
				open={chapterFormOpen}
				onOpenChange={setChapterFormOpen}
				chapter={editingChapter}
				defaultProjectId={project?.id ?? ''}
			/>

			<KnowledgeNodeFormDialog
				open={nodeFormOpen}
				onOpenChange={setNodeFormOpen}
				node={editingNode}
				defaultChapterId={nodeFormChapterId}
				chapters={chapters}
			/>

			<NodeResourcesDialog
				open={resourceNode !== null}
				onOpenChange={(open) => {
					if (!open) {
						setResourceNodeId(null);
					}
				}}
				node={resourceNode}
				resources={resources}
			/>

			<ConfirmDialog
				open={pendingChapterDelete !== null}
				onOpenChange={(open) => {
					if (!open) {
						setPendingChapterDelete(null);
					}
				}}
				title="删除章节"
				description={
					pendingChapterDelete
						? `确定删除「${pendingChapterDelete.title}」吗？${
								nodesOfPendingChapter > 0
									? `它下面的 ${nodesOfPendingChapter} 个知识点会一并删除；`
									: ''
							}关联的学习资源本身会保留。此操作不可撤销。`
						: ''
				}
				onConfirm={confirmDeleteChapter}
				pending={deleteChapter.isPending}
			/>

			<ConfirmDialog
				open={pendingNodeDelete !== null}
				onOpenChange={(open) => {
					if (!open) {
						setPendingNodeDelete(null);
					}
				}}
				title="删除知识点"
				description={
					pendingNodeDelete
						? `确定删除「${pendingNodeDelete.title}」吗？关联的资源本身会保留，指向它的前置关系会一并解除。此操作不可撤销。`
						: ''
				}
				onConfirm={confirmDeleteNode}
				pending={deleteNode.isPending}
			/>
		</div>
	);
}
