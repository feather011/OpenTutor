import { CircleDashedIcon, InfoIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { Breadcrumb } from '@/components/layout/Breadcrumb';
import type { BreadcrumbItem } from '@/components/layout/Breadcrumb';
import { PageContainer } from '@/components/layout/PageContainer';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';

/** 模块里的一块规划中的能力。 */
export interface PlannedSection {
	title: string;
	description: string;
	/** 指向该部分的路由；存在时标题可点击。 */
	to?: string;
	/** 覆盖默认的「待实施」标记。 */
	status?: string;
}

/** 页头下方的关键信息条目。 */
export interface MetaEntry {
	label: string;
	value: ReactNode;
}

type ModulePlaceholderProps = {
	breadcrumb?: BreadcrumbItem[];
	title: ReactNode;
	description: ReactNode;
	actions?: ReactNode;
	meta?: MetaEntry[];
	/**
	 * 该模块计划提供的能力。
	 *
	 * 只有「模块尚未落地、这里只是占位」时才需要列出。已经能交互的模块
	 * （例如外观设置的主题切换）应当省略它——否则同一份内容会在清单与
	 * 真实控件里各出现一次，读者会以为上面那份点不了。
	 */
	sections?: PlannedSection[];
	notice?: ReactNode;
	children?: ReactNode;
};

/**
 * 模块页骨架。
 *
 * 导航结构在第一批已经铺开，但部分模块的完整交互属于后续批次。这个骨架
 * 让每个入口都能落到一张有内容的页面：页头说明模块定位，页身列出该模块
 * 计划提供的能力与当前已有数据，而不是一个空壳或 404。
 */
export function ModulePlaceholder({
	breadcrumb,
	title,
	description,
	actions,
	meta,
	sections,
	notice,
	children,
}: ModulePlaceholderProps) {
	return (
		<PageContainer
			title={title}
			description={description}
			actions={actions}
			breadcrumb={breadcrumb ? <Breadcrumb items={breadcrumb} /> : undefined}
		>
			<div className="flex min-h-0 flex-1 flex-col gap-5">
				{meta && meta.length > 0 && (
					<ItemGroup className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-size="sm">
						{meta.map((entry) => (
							<Item key={entry.label} variant="outline" size="sm">
								<ItemMedia variant="icon">
									<InfoIcon className="size-4 text-text-tertiary" />
								</ItemMedia>
								<ItemContent>
									<ItemTitle className="text-text-tertiary text-xs font-normal">
										{entry.label}
									</ItemTitle>
									<ItemDescription className="line-clamp-1 text-sm font-medium text-foreground">
										{entry.value}
									</ItemDescription>
								</ItemContent>
							</Item>
						))}
					</ItemGroup>
				)}

				{children}

				{sections && sections.length > 0 && (
					<Card>
						<CardHeader>
							<CardTitle>该模块将提供的能力</CardTitle>
							<CardDescription>
								导航入口已经可用；下列交互会在后续实施批次中补齐，届时入口会指向真实功能。
							</CardDescription>
						</CardHeader>
						<CardContent>
							<ItemGroup data-size="sm">
								{sections.map((section) => (
									<Item key={section.title} variant="outline" size="sm">
										<ItemMedia variant="icon">
											<CircleDashedIcon className="size-4 text-text-tertiary" />
										</ItemMedia>
										<ItemContent>
											<ItemTitle>
												{section.to ? (
													<Link to={section.to} className="hover:underline">
														{section.title}
													</Link>
												) : (
													section.title
												)}
											</ItemTitle>
											<ItemDescription>{section.description}</ItemDescription>
										</ItemContent>
										<div className="ml-auto shrink-0">
											<Badge variant="outline">{section.status ?? '待实施'}</Badge>
										</div>
									</Item>
								))}
							</ItemGroup>
						</CardContent>
					</Card>
				)}

				{notice ?? (
					<Alert>
						<CircleDashedIcon />
						<AlertTitle>该页面处于分批实施中</AlertTitle>
						<AlertDescription>
							本页面由第一批实施交付：路由、导航与数据契约已经就位，完整的列表、筛选与写入交互将在后续批次补齐。
						</AlertDescription>
					</Alert>
				)}
			</div>
		</PageContainer>
	);
}
