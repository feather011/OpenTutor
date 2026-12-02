import {
	BookOpenIcon,
	ClipboardCheckIcon,
	FlaskConicalIcon,
	FolderKanbanIcon,
	ListChecksIcon,
	MessagesSquareIcon,
	NetworkIcon,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import {
	Item,
	ItemContent,
	ItemDescription,
	ItemGroup,
	ItemMedia,
	ItemTitle,
} from '@/components/ui/item';
import type { ActivityEvent, ActivityKind, LearningProject } from '@/domain/learning';
import { formatRelativeTime } from '@/lib/format';
import { activityKindLabels } from '@/lib/labels';

const ACTIVITY_ICONS: Record<ActivityKind, LucideIcon> = {
	project: FolderKanbanIcon,
	resource: BookOpenIcon,
	task: ListChecksIcon,
	knowledge: NetworkIcon,
	assessment: ClipboardCheckIcon,
	session: MessagesSquareIcon,
	experiment: FlaskConicalIcon,
};

/**
 * 最近活动列表：工作台与项目概览共用。
 *
 * 两条展示约定：
 *
 * - 项目仍在账号里时，整行可点击回到项目；
 * - 项目已被删除（或操作本身没有项目上下文）时，用**发生时的项目名快照**渲染
 *   普通行，不渲染链接——链接会指向一个不存在的页面。
 */
export type ActivityListProps = {
	activities: ActivityEvent[];
	projects: LearningProject[];
	emptyTitle?: string;
	emptyDescription?: string;
};

export function ActivityList({
	activities,
	projects,
	emptyTitle = '还没有学习活动',
	emptyDescription = '完成一次任务或评估后，这里会出现记录。',
}: ActivityListProps) {
	if (activities.length === 0) {
		return (
			<Empty className="py-8">
				<EmptyHeader>
					<EmptyTitle>{emptyTitle}</EmptyTitle>
					<EmptyDescription>{emptyDescription}</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}

	return (
		<ItemGroup data-size="sm">
			{activities.map((activity) => {
				const project =
					activity.projectId === null
						? undefined
						: projects.find((item) => item.id === activity.projectId);
				const snapshot = activity.projectName?.trim();
				// 没有项目上下文（例如未挂项目的资源操作）与「项目已删除」是两件事。
				const projectLabel =
					project?.name ??
					(activity.projectId === null ? '未归属项目' : snapshot || '项目已删除');
				const Icon = ACTIVITY_ICONS[activity.kind];

				const content = (
					<>
						<ItemMedia variant="icon">
							<Icon className="size-4 text-text-tertiary" />
						</ItemMedia>
						<ItemContent>
							<ItemTitle>{activity.title}</ItemTitle>
							<ItemDescription>
								{projectLabel} · {activity.detail}
								{activity.outcome ? ` · ${activity.outcome}` : ''}
							</ItemDescription>
						</ItemContent>
						<div className="ml-auto flex shrink-0 flex-col items-end gap-0.5">
							<span className="text-xs text-text-tertiary tabular-nums">
								{formatRelativeTime(activity.occurredAt)}
							</span>
							<span className="text-xs text-text-tertiary">
								{activityKindLabels[activity.kind]}
							</span>
						</div>
					</>
				);

				return project ? (
					<Item
						key={activity.id}
						variant="outline"
						size="sm"
						data-testid="activity-item"
						asChild
					>
						<Link to={`/projects/${project.id}`}>{content}</Link>
					</Item>
				) : (
					<Item
						key={activity.id}
						variant="outline"
						size="sm"
						data-testid="activity-item"
					>
						{content}
					</Item>
				);
			})}
		</ItemGroup>
	);
}
