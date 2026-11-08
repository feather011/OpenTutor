import {
	BellIcon,
	CheckIcon,
	ChevronDownIcon,
	CopyIcon,
	MoreHorizontalIcon,
	SettingsIcon,
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from '@/components/ui/dialog';
import {
	Drawer,
	DrawerClose,
	DrawerContent,
	DrawerDescription,
	DrawerFooter,
	DrawerHeader,
	DrawerTitle,
	DrawerTrigger,
} from '@/components/ui/drawer';
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuShortcut,
	DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
	Popover,
	PopoverContent,
	PopoverDescription,
	PopoverHeader,
	PopoverTitle,
	PopoverTrigger,
} from '@/components/ui/popover';
import {
	Sheet,
	SheetClose,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle,
	SheetTrigger,
} from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Toggle } from '@/components/ui/toggle';
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from '@/components/ui/tooltip';
import { ShowcaseCard } from '@/dev/components-showcase/ShowcaseCard';

export function InteractionSection() {
	const [lastAction, setLastAction] = useState('（尚未操作）');

	return (
		<div className="flex flex-col gap-4">
			<ShowcaseCard
				id="dialog"
				name="Dialog"
				note="点击打开居中弹窗；可用 Esc、右上角关闭按钮或底部按钮关闭。"
			>
				<Dialog>
					<DialogTrigger asChild>
						<Button variant="outline">打开对话框</Button>
					</DialogTrigger>
					<DialogContent>
						<DialogHeader>
							<DialogTitle>新建学习项目</DialogTitle>
							<DialogDescription>
							测试用弹窗：确认遮罩、焦点锁定与 Esc 关闭是否正常。
							</DialogDescription>
						</DialogHeader>
						<div className="grid gap-2">
							<Label htmlFor="showcase-dialog-name">项目名称</Label>
							<Input id="showcase-dialog-name" placeholder="例如：线性代数" />
						</div>
						<DialogFooter>
							<DialogClose asChild>
								<Button variant="outline">取消</Button>
							</DialogClose>
							<DialogClose asChild>
								<Button>创建</Button>
							</DialogClose>
						</DialogFooter>
					</DialogContent>
				</Dialog>
			</ShowcaseCard>

			<ShowcaseCard
				id="sheet"
				name="Sheet"
				note="从右侧滑出的面板；与 Dialog 同源（Radix Dialog），移动端常用来承载导航。"
			>
				<Sheet>
					<SheetTrigger asChild>
						<Button variant="outline">打开侧边面板</Button>
					</SheetTrigger>
					<SheetContent>
						<SheetHeader>
							<SheetTitle>面板标题</SheetTitle>
							<SheetDescription>右侧滑出面板，用于详情或设置。</SheetDescription>
						</SheetHeader>
						<div className="px-4 text-sm text-muted-foreground">
							面板内容区域。可通过 Esc 或下方按钮关闭。
						</div>
						<SheetFooter>
							<SheetClose asChild>
								<Button variant="outline">关闭</Button>
							</SheetClose>
						</SheetFooter>
					</SheetContent>
				</Sheet>
			</ShowcaseCard>

			<ShowcaseCard
				id="drawer"
				name="Drawer"
				note="基于 vaul 的底部抽屉，支持拖拽把手下滑关闭。"
			>
				<Drawer>
					<DrawerTrigger asChild>
						<Button variant="outline">打开抽屉</Button>
					</DrawerTrigger>
					<DrawerContent>
						<DrawerHeader>
							<DrawerTitle>底部抽屉</DrawerTitle>
							<DrawerDescription>拖拽顶部把手或点击按钮关闭。</DrawerDescription>
						</DrawerHeader>
						<div className="px-4 pb-2 text-sm text-muted-foreground">
							抽屉内容区域。
						</div>
						<DrawerFooter>
							<DrawerClose asChild>
								<Button variant="outline">关闭</Button>
							</DrawerClose>
						</DrawerFooter>
					</DrawerContent>
				</Drawer>
			</ShowcaseCard>

			<ShowcaseCard id="popover" name="Popover" note="点击触发器弹出浮动卡片。">
				<Popover>
					<PopoverTrigger asChild>
						<Button variant="outline">
							<SettingsIcon />
							打开浮层
						</Button>
					</PopoverTrigger>
					<PopoverContent className="w-64">
						<PopoverHeader>
							<PopoverTitle>学习提醒</PopoverTitle>
							<PopoverDescription>每天 20:00 提醒复习当日内容。</PopoverDescription>
						</PopoverHeader>
						<div className="mt-3 flex items-center justify-between">
							<Label htmlFor="showcase-popover-switch">启用</Label>
							<input
								id="showcase-popover-switch"
								type="checkbox"
								className="size-4 accent-primary"
							/>
						</div>
					</PopoverContent>
				</Popover>
			</ShowcaseCard>

			<ShowcaseCard id="tooltip" name="Tooltip" note="悬停或键盘聚焦后显示。">
				<TooltipProvider delayDuration={100}>
					<div className="flex flex-wrap items-center gap-2">
						<Tooltip>
							<TooltipTrigger asChild>
								<Button variant="outline" size="icon" aria-label="复制">
									<CopyIcon />
								</Button>
							</TooltipTrigger>
							<TooltipContent>复制到剪贴板</TooltipContent>
						</Tooltip>
						<Tooltip>
							<TooltipTrigger asChild>
								<Button variant="outline" size="icon" aria-label="通知">
									<BellIcon />
								</Button>
							</TooltipTrigger>
							<TooltipContent>查看提醒</TooltipContent>
						</Tooltip>
					</div>
				</TooltipProvider>
			</ShowcaseCard>

			<ShowcaseCard
				id="dropdown-menu"
				name="Dropdown Menu"
				note="点击展开菜单，支持键盘上下选择与 Esc 关闭。"
			>
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button variant="outline">
							<MoreHorizontalIcon />
							打开菜单
							<ChevronDownIcon />
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="start" className="w-48">
						<DropdownMenuLabel>学习项目</DropdownMenuLabel>
						<DropdownMenuItem onSelect={() => setLastAction('选择了「重命名」')}>
							重命名
							<DropdownMenuShortcut>⌘R</DropdownMenuShortcut>
						</DropdownMenuItem>
						<DropdownMenuItem onSelect={() => setLastAction('选择了「导出」')}>
							导出
						</DropdownMenuItem>
						<DropdownMenuSeparator />
						<DropdownMenuItem
							variant="destructive"
							onSelect={() => setLastAction('选择了「删除」')}
						>
							删除
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
				<p className="text-xs text-muted-foreground" data-testid="dropdown-result">
					最后一次操作：{lastAction}
				</p>
			</ShowcaseCard>

			<ShowcaseCard id="collapsible" name="Collapsible" note="点击标题展开/收起内容。">
				<Collapsible className="max-w-md">
					<CollapsibleTrigger asChild>
						<Button variant="ghost" className="w-full justify-between">
							查看学习记录
							<ChevronDownIcon />
						</Button>
					</CollapsibleTrigger>
					<CollapsibleContent>
						<div className="rounded-lg border bg-muted/40 p-3 text-sm">
							2026-11-07：完成「极限的定义」练习 12 题，正确 10 题。
						</div>
					</CollapsibleContent>
				</Collapsible>
			</ShowcaseCard>

			<ShowcaseCard id="tabs" name="Tabs" note="点击标签切换面板内容。">
				<Tabs defaultValue="overview">
					<TabsList>
						<TabsTrigger value="overview">概览</TabsTrigger>
						<TabsTrigger value="progress">进度</TabsTrigger>
						<TabsTrigger value="notes">笔记</TabsTrigger>
					</TabsList>
					<TabsContent value="overview" className="text-sm text-muted-foreground">
						概览面板内容。
					</TabsContent>
					<TabsContent value="progress" className="text-sm text-muted-foreground">
						进度面板内容。
					</TabsContent>
					<TabsContent value="notes" className="text-sm text-muted-foreground">
						笔记面板内容。
					</TabsContent>
				</Tabs>
			</ShowcaseCard>

			<ShowcaseCard id="toggle" name="Toggle" note="可切换按压状态（aria-pressed）。">
				<div className="flex flex-wrap items-center gap-2">
					<Toggle aria-label="加粗">加粗</Toggle>
					<Toggle variant="outline" defaultPressed aria-label="斜体">
						斜体
					</Toggle>
					<Toggle variant="outline" size="sm" aria-label="下划线">
						下划线
					</Toggle>
				</div>
			</ShowcaseCard>

			<ShowcaseCard
				id="sonner"
				name="Sonner (Toaster)"
				note="右下角弹出的 toast 通知；主题跟随系统而非本页的深色切换。"
			>
				<div className="flex flex-wrap items-center gap-2">
					<Button variant="outline" onClick={() => toast('普通通知')}>
						显示通知
					</Button>
					<Button
						variant="outline"
						onClick={() => toast.success('保存成功', { description: '学习进度已同步' })}
					>
						成功通知
					</Button>
					<Button variant="outline" onClick={() => toast.error('保存失败')}>
						错误通知
					</Button>
				</div>
				<p className="text-xs text-muted-foreground">
					<CheckIcon className="inline size-3" /> Toaster 挂载在页面外层，任意位置可调用。
				</p>
			</ShowcaseCard>
		</div>
	);
}
