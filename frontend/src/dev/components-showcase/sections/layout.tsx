import { HouseIcon, InboxIcon, PlusIcon, SettingsIcon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from '@/components/ui/card';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import {
	Item,
	ItemActions,
	ItemContent,
	ItemDescription,
	ItemGroup,
	ItemMedia,
	ItemSeparator,
	ItemTitle,
} from '@/components/ui/item';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable';
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarGroupLabel,
	SidebarHeader,
	SidebarInset,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarProvider,
	SidebarTrigger,
} from '@/components/ui/sidebar';
import { ShowcaseCard } from '@/dev/components-showcase/ShowcaseCard';

export function LayoutSection() {
	return (
		<div className="flex flex-col gap-4">
			<ShowcaseCard id="card" name="Card" note="标题、描述、右上角操作、正文与页脚。">
				<div className="grid max-w-2xl gap-3 sm:grid-cols-2">
					<Card>
						<CardHeader>
							<CardTitle>学习项目</CardTitle>
							<CardDescription>带 CardAction 的完整结构</CardDescription>
							<CardAction>
								<Button variant="ghost" size="icon" aria-label="设置">
									<SettingsIcon />
								</Button>
							</CardAction>
						</CardHeader>
						<CardContent className="text-sm text-muted-foreground">
							正文区域，承载项目摘要或统计信息。
						</CardContent>
						<CardFooter className="text-xs text-muted-foreground">最近更新：今天</CardFooter>
					</Card>
					<Card>
						<CardHeader>
							<CardTitle>简化卡片</CardTitle>
						</CardHeader>
						<CardContent className="text-sm text-muted-foreground">
							只有标题与正文的最小结构。
						</CardContent>
					</Card>
				</div>
			</ShowcaseCard>

			<ShowcaseCard id="item" name="Item" note="列表项：图标、标题、描述、右侧操作与分隔线。">
				<ItemGroup className="max-w-xl">
					<Item variant="outline">
						<ItemMedia variant="icon">
							<HouseIcon />
						</ItemMedia>
						<ItemContent>
							<ItemTitle>线性代数</ItemTitle>
							<ItemDescription>进度 62%，下次复习 2 天后。</ItemDescription>
						</ItemContent>
						<ItemActions>
							<Button variant="outline" size="sm">
								继续
							</Button>
						</ItemActions>
					</Item>
					<ItemSeparator />
					<Item variant="muted" size="sm">
						<ItemMedia variant="icon">
							<InboxIcon />
						</ItemMedia>
						<ItemContent>
							<ItemTitle>未分类资源</ItemTitle>
							<ItemDescription>12 个待整理的文档。</ItemDescription>
						</ItemContent>
					</Item>
				</ItemGroup>
			</ShowcaseCard>

			<ShowcaseCard id="empty" name="Empty" note="空状态：图标、标题、描述与操作区。">
				<Empty className="max-w-xl rounded-lg border">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<InboxIcon />
						</EmptyMedia>
						<EmptyTitle>还没有学习项目</EmptyTitle>
						<EmptyDescription>创建第一个项目后，这里会显示进度与待办。</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<Button size="sm">
							<PlusIcon />
							新建项目
						</Button>
					</EmptyContent>
				</Empty>
			</ShowcaseCard>

			<ShowcaseCard
				id="resizable"
				name="Resizable"
				note="可拖拽分隔条调整左右面板宽度（基于 react-resizable-panels）。"
			>
				<ResizablePanelGroup
					orientation="horizontal"
					className="h-32 max-w-xl overflow-hidden rounded-lg border"
				>
					<ResizablePanel defaultSize={40}>
						<div className="flex h-full items-center justify-center text-sm text-muted-foreground">
							左面板
						</div>
					</ResizablePanel>
					<ResizableHandle withHandle />
					<ResizablePanel defaultSize={60}>
						<div className="flex h-full items-center justify-center text-sm text-muted-foreground">
							右面板
						</div>
					</ResizablePanel>
				</ResizablePanelGroup>
			</ShowcaseCard>

			<ShowcaseCard
				id="sidebar"
				name="Sidebar"
				note="在页面内嵌一个独立 SidebarProvider，验证折叠按钮与菜单项渲染（与外壳使用的是同一套组件）。"
			>
				<div className="h-64 max-w-xl overflow-hidden rounded-lg border">
					<SidebarProvider>
						<Sidebar collapsible="icon" className="border-r">
							<SidebarHeader>
								<div className="flex h-8 items-center gap-1">
									<span className="min-w-0 flex-1 truncate px-1 text-sm font-medium group-data-[collapsible=icon]:hidden">
										示例导航
									</span>
									<SidebarTrigger className="shrink-0" />
								</div>
							</SidebarHeader>
							<SidebarContent>
								<SidebarGroup>
									<SidebarGroupLabel>分组</SidebarGroupLabel>
									<SidebarMenu>
										<SidebarMenuItem>
											<SidebarMenuButton isActive>
												<HouseIcon />
												<span>当前项</span>
											</SidebarMenuButton>
										</SidebarMenuItem>
										<SidebarMenuItem>
											<SidebarMenuButton>
												<InboxIcon />
												<span>其他项</span>
											</SidebarMenuButton>
										</SidebarMenuItem>
									</SidebarMenu>
								</SidebarGroup>
							</SidebarContent>
							<SidebarFooter>
								<p className="px-2 text-xs text-muted-foreground">独立侧边栏实例</p>
							</SidebarFooter>
						</Sidebar>
						<SidebarInset>
							<div className="flex h-full items-center justify-center text-sm text-muted-foreground">
								内容区
							</div>
						</SidebarInset>
					</SidebarProvider>
				</div>
			</ShowcaseCard>
		</div>
	);
}
