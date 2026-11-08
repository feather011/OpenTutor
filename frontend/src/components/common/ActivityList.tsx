import {
	BookOpenIcon,
	ClipboardCheckIcon,
	FlaskConicalIcon,
	ListChecksIcon,
	MessagesSquareIcon,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import type { ActivityEvent, ActivityKind, LearningProject } from '@/domain/learning';
import { formatRelativeTime } from '@/lib/format';
import { activityKindLabels } from '@/lib/labels';

const ACTIVITY_ICONS: Record<ActivityKind, LucideIcon> = {
	session: MessagesSquareIcon,
	assessment: ClipboardCheckIcon,
	resource: BookOpenIcon,
	task: ListChecksIcon,
	experiment: FlaskConicalIcon,
};

/**
 * 最近活动列表：工作台与项目概览共用。
 *
 * 每条活动都指向它所属的学习项目，点击即可回到上下文。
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
	emptyDescription = '完成一次任务、评估或导师对话后，这里会出现记录。',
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
				const project = projects.find((item) => item.id === activity.projectId);
				const Icon = ACTIVITY_ICONS[activity.kind];

				return (
					<Item key={activity.id} variant="outline" size="sm" data-testid="activity-item" asChild>
						<Link to={`/projects/${activity.projectId}`}>
							<ItemMedia variant="icon">
								<Icon className="size-4 text-text-tertiary" />
							</ItemMedia>
							<ItemContent>
								<ItemTitle>{activity.title}</ItemTitle>
								<ItemDescription>
									{project?.name ?? activity.projectId} · {activity.detail}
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
						</Link>
					</Item>
				);
			})}
		</ItemGroup>
	);
}
