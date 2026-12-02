import {
	FileTextIcon,
	GlobeIcon,
	NotebookPenIcon,
	PresentationIcon,
	VideoIcon,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import type { Resource, ResourceType } from '@/domain/learning';
import { formatDate } from '@/lib/format';
import { resourceSummaryBasisLabels, resourceTypeLabels } from '@/lib/labels';

const RESOURCE_ICONS: Record<ResourceType, LucideIcon> = {
	document: FileTextIcon,
	paper: PresentationIcon,
	video: VideoIcon,
	web: GlobeIcon,
	note: NotebookPenIcon,
};

/**
 * 资源列表：资源库与项目资源页签共用。
 *
 * 每个条目都区分「模型生成的摘要」与「来源信息」——页码只在原始资料确实
 * 提供时才出现，没有就写「无可靠页码」，绝不补一个看起来合理的数字。
 */
export type ResourceListProps = {
	resources: Resource[];
	emptyTitle?: string;
	emptyDescription?: string;
	/** 显示模型生成的摘要正文。 */
	showSummary?: boolean;
	/**
	 * 项目名称表（项目 id → 名称）。
	 *
	 * 提供时每个条目会显示这份资料归属哪些学习项目；归属关系取自资源自己
	 * 声明的 `projectIds`。
	 */
	projectNames?: Record<string, string>;
	/** 提供时每个条目显示「编辑」入口。 */
	onEdit?: (resource: Resource) => void;
	/** 提供时每个条目显示「删除」入口。 */
	onDelete?: (resource: Resource) => void;
};

export function ResourceList({
	resources,
	emptyTitle = '还没有资源',
	emptyDescription = '资源会在解析完成之后出现在这里，并保留原始来源信息。',
	showSummary = true,
	projectNames,
	onEdit,
	onDelete,
}: ResourceListProps) {
	if (resources.length === 0) {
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
			{resources.map((resource) => {
				const Icon = RESOURCE_ICONS[resource.type];
				const location = resource.sourceLocation;

				return (
					<Item key={resource.id} variant="outline" size="sm" data-testid="resource-item">
						<ItemMedia variant="icon">
							<Icon className="size-4 text-text-tertiary" />
						</ItemMedia>
						<ItemContent>
							<ItemTitle>
								<Link to={`/library/${resource.id}`} className="hover:underline">
									{resource.title}
								</Link>
							</ItemTitle>
							<ItemDescription>
								{resource.category} · {resource.sourceName} · 更新于{' '}
								{formatDate(resource.updatedAt)}
							</ItemDescription>
							{projectNames && (
								<ItemDescription className="text-xs" data-testid="resource-projects">
									{resource.projectIds.length === 0
										? '未归属学习项目'
										: `归属项目：${resource.projectIds
												.map((id) => projectNames[id] ?? id)
												.join(' · ')}`}
								</ItemDescription>
							)}
							{showSummary && resource.summaryBasis !== 'none' && (
								<ItemDescription className="line-clamp-2">
									<span className="font-medium text-foreground">模型摘要：</span>
									{resource.modelSummary}
									<span className="ml-1 text-text-tertiary">
										（{resourceSummaryBasisLabels[resource.summaryBasis]}）
									</span>
								</ItemDescription>
							)}
						</ItemContent>
						<ItemActions className="shrink-0">
							<Badge variant="outline">{resourceTypeLabels[resource.type]}</Badge>
							{location?.page ? (
								<Badge variant="secondary">第 {location.page} 页</Badge>
							) : (
								<span className="text-xs text-text-tertiary">无可靠页码</span>
							)}
							{onEdit || onDelete ? (
								<span className="flex items-center gap-1">
									{onEdit ? (
										<Button
											type="button"
											size="sm"
											variant="ghost"
											onClick={() => onEdit(resource)}
										>
											编辑
										</Button>
									) : null}
									{onDelete ? (
										<Button
											type="button"
											size="sm"
											variant="ghost"
											onClick={() => onDelete(resource)}
										>
											删除
										</Button>
									) : null}
								</span>
							) : null}
						</ItemActions>
					</Item>
				);
			})}
		</ItemGroup>
	);
}
