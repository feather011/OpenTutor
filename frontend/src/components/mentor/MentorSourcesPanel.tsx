import { ChevronDownIcon, XIcon } from 'lucide-react';
import { useId, useState } from 'react';

import { describeApiError } from '@/api/domain/learning';
import { Button } from '@/components/ui/button';
import { staleResourceIds } from '@/domain/mentor-sources';
import {
	useLearningResourcesByProject,
	useSetMentorSessionResources,
} from '@/hooks/use-learning-data';

interface Props {
	sessionId: string;
	projectId: string;
	selectedResourceIds: string[];
}

/**
 * 「本轮选中的资料」。
 *
 * 选中是会话状态：导师只能用这些资料回答下一个问题，刷新后仍然保留。
 * 只有归属当前项目、属于当前账号的资料能被选中（服务端同样校验）。
 */
export function MentorSourcesPanel({ sessionId, projectId, selectedResourceIds }: Props) {
	const resources = useLearningResourcesByProject(projectId);
	const setResources = useSetMentorSessionResources();
	const [error, setError] = useState<string | null>(null);
	const [expanded, setExpanded] = useState(false);
	const panelId = useId();

	const all = resources.data ?? [];
	const byId = new Map(all.map((resource) => [resource.id, resource]));
	const stale = new Set(staleResourceIds(selectedResourceIds, resources.data));
	const selected = selectedResourceIds.map((id) => ({
		id,
		title: byId.get(id)?.title,
		stale: stale.has(id),
	}));
	const available = all.filter((resource) => !selectedResourceIds.includes(resource.id));

	const update = async (resourceIds: string[]) => {
		setError(null);
		try {
			await setResources.mutateAsync({
				sessionId,
				resourceIds: resourceIds.filter((id) => !stale.has(id)),
			});
		} catch (cause) {
			setError(describeApiError(cause) ?? '更新资料失败，请重试。');
		}
	};

	return (
		<div className="flex min-w-0 flex-col gap-2" data-testid="mentor-sources">
			<button
				type="button"
				className="inline-flex h-8 w-fit max-w-full items-center gap-2 rounded-full bg-muted/45 px-3 text-xs text-text-secondary transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				aria-expanded={expanded}
				aria-controls={panelId}
				data-testid="mentor-sources-toggle"
				onClick={() => setExpanded((value) => !value)}
			>
				<span className="truncate">本轮资料 · {selected.length} 份</span>
				<ChevronDownIcon
					className={`size-3 shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`}
				/>
			</button>
			<div id={panelId} hidden={!expanded} className="flex min-w-0 flex-col gap-2">
				<div className="flex flex-wrap items-center gap-1.5">
				{selected.length === 0 ? (
					<span className="text-xs text-text-tertiary">还没有选择资料。</span>
				) : (
					selected.map((resource) => (
						<span
							key={resource.id}
							className="flex items-center gap-1 rounded-full border bg-muted/50 py-0.5 pl-2 pr-1 text-xs"
						>
							<span
								className={`max-w-[180px] truncate ${
									resource.stale ? 'text-destructive' : ''
								}`}
								title={resource.stale ? '这份资料已删除或不再属于本项目' : undefined}
							>
								{resource.stale ? '已失效的资料' : (resource.title ?? '已选资料')}
							</span>
							<button
								type="button"
								aria-label={`移除 ${
									resource.stale ? '已失效的资料' : (resource.title ?? resource.id)
								}`}
								className="rounded-full p-0.5 hover:bg-background"
								disabled={setResources.isPending}
								onClick={() =>
									void update(selectedResourceIds.filter((id) => id !== resource.id))
								}
							>
								<XIcon className="size-3" />
							</button>
						</span>
					))
				)}
				{resources.isError ? (
					<Button variant="ghost" size="sm" onClick={() => void resources.refetch()}>
						重试读取资料
					</Button>
				) : null}
			</div>
			{available.length > 0 ? (
				<select
					aria-label="添加资料"
					className="h-8 max-w-[280px] rounded-md border bg-background px-2 text-xs"
					value=""
					disabled={setResources.isPending}
					onChange={(event) => {
						const id = event.target.value;
						if (id) void update([...selectedResourceIds, id]);
					}}
				>
					<option value="">添加项目资料…</option>
					{available.map((resource) => (
						<option key={resource.id} value={resource.id}>
							{resource.title}
						</option>
					))}
				</select>
			) : null}
			{stale.size > 0 ? (
				<p className="text-xs text-destructive">
					有资料已删除或移出本项目。下次更新选择时会一并清理失效资料。
				</p>
			) : null}
			{setResources.isPending ? (
				<span className="text-xs text-text-tertiary">正在更新选择…</span>
			) : null}
			{error ? (
				<span role="alert" className="text-xs text-destructive">
					{error}
				</span>
			) : null}
			</div>
		</div>
	);
}
