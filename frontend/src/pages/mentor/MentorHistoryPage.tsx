import { ArchiveIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

import { describeApiError } from '@/api/domain/learning';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { QueryErrorState } from '@/components/common/QueryErrorState';
import { SourceNotice } from '@/components/common/SourceNotice';
import { PageContainer } from '@/components/layout/PageContainer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import {
	useArchiveMentorSession,
	useDeleteMentorSession,
	useLearningProjects,
	useMentorSessions,
} from '@/hooks/use-learning-data';

export function MentorHistoryPage() {
	const [searchParams, setSearchParams] = useSearchParams();
	const projectId = searchParams.get('project') ?? undefined;
	const projects = useLearningProjects();
	const sessions = useMentorSessions({ projectId, limit: 100 });
	const removeSession = useDeleteMentorSession();
	const archiveSession = useArchiveMentorSession();
	const [dialogSession, setDialogSession] = useState<{ id: string; title: string } | null>(null);

	return (
		<PageContainer
			title="历史会话"
			description="按项目查看过去的导师会话；打开后继续对话。"
			actions={
				<Button variant="outline" size="sm" asChild>
					<Link to="/mentor">对话工作区</Link>
				</Button>
			}
		>
			<Card>
				<CardHeader className="border-b">
					<CardTitle>会话记录</CardTitle>
					<CardDescription>
						这里只显示你已经创建过的真实会话；没有演示数据回退。
					</CardDescription>
				</CardHeader>
				<CardContent className="flex flex-col gap-3">
					<select
						className="h-9 w-full max-w-xs rounded-md border bg-background px-2 text-sm"
						value={projectId ?? ''}
						aria-label="按项目筛选历史会话"
						onChange={(event) => {
							const params = new URLSearchParams(searchParams);
							if (event.target.value) params.set('project', event.target.value);
							else params.delete('project');
							setSearchParams(params);
						}}
					>
						<option value="">全部项目</option>
						{(projects.data ?? []).map((project) => (
							<option key={project.id} value={project.id}>
								{project.name}
							</option>
						))}
					</select>

					{sessions.isLoading ? (
						<p className="text-sm text-text-tertiary">正在加载历史会话…</p>
					) : sessions.isError ? (
						<QueryErrorState error={sessions.error} onRetry={() => void sessions.refetch()} />
					) : (sessions.data ?? []).length === 0 ? (
						<Empty data-testid="mentor-history-empty">
							<EmptyHeader>
								<EmptyTitle>还没有历史会话</EmptyTitle>
								<EmptyDescription>
									在 <Link to="/mentor">对话工作区</Link> 选择一个项目开始。
								</EmptyDescription>
							</EmptyHeader>
						</Empty>
					) : (
						<div className="flex flex-col divide-y">
							{(sessions.data ?? []).map((session) => (
								<div
									key={session.id}
									className="flex items-center gap-2 rounded-md p-3 hover:bg-muted/50"
								>
									<Link
										to={`/mentor?session=${encodeURIComponent(session.id)}`}
										className="flex min-w-0 flex-1 items-center justify-between gap-3"
									>
										<span className="min-w-0">
											<span className="block truncate text-sm font-medium">
												{session.title}
											</span>
											<span className="block text-xs text-text-tertiary">
												{session.projectName}
											</span>
										</span>
										<span className="flex shrink-0 items-center gap-2">
											{!session.projectAvailable ? (
												<Badge variant="outline">项目已删除</Badge>
											) : null}
											<span className="text-xs text-text-tertiary tabular-nums">
												{session.updatedAt.slice(0, 10)}
											</span>
										</span>
									</Link>
									<Button
										variant="ghost"
										size="sm"
										aria-label={`归档会话 ${session.title}`}
										disabled={archiveSession.isPending}
										onClick={() => {
											void archiveSession
												.mutateAsync(session.id)
												.then(() => toast.success('已归档，可在设置 → 已归档会话中恢复。'))
												.catch((cause) =>
													toast.error(describeApiError(cause) ?? '归档会话失败，请重试。'),
												);
										}}
									>
										<ArchiveIcon />
									</Button>
									<Button
										variant="ghost"
										size="sm"
										aria-label={`永久删除会话 ${session.title}`}
										onClick={() => setDialogSession({ id: session.id, title: session.title })}
									>
										<Trash2Icon />
									</Button>
								</div>
							))}
						</div>
					)}
				</CardContent>
			</Card>
			<ConfirmDialog
				open={dialogSession !== null}
				onOpenChange={(open) => {
					if (!open) setDialogSession(null);
				}}
				title="永久删除会话"
				description={
					dialogSession
						? `「${dialogSession.title}」的消息、引用和只属于该会话的导师练习草稿都会被永久删除，无法恢复。已确认的独立评估、作答与学习证据会保留。`
						: ''
				}
				confirmLabel="永久删除"
				pending={removeSession.isPending}
				onConfirm={async () => {
					if (!dialogSession) return;
					try {
						await removeSession.mutateAsync(dialogSession.id);
						setDialogSession(null);
						toast.success('会话已删除');
					} catch (cause) {
						toast.error(describeApiError(cause) ?? '删除会话失败，请重试。');
					}
				}}
			/>
			<SourceNotice
				domains={[{ domain: 'mentorSessions', name: '导师会话', error: sessions.error }]}
				mockDescription="当前展示的是演示导师会话，不是真实学习记录。"
			/>
		</PageContainer>
	);
}
