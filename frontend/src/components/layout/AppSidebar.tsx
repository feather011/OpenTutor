import { NavLink, useLocation } from 'react-router-dom';

import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { activeNavEntry, navSections } from '@/components/navigation/nav-config';
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarGroupLabel,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarTrigger,
} from '@/components/ui/sidebar';

/**
 * 全局侧边栏。
 *
 * 导航按产品语义分成六组。活动态由当前路径推出：进入某个分组的子页面时，
 * 该分组的入口保持高亮；未匹配到任何路由（例如 404）时不高亮任何入口。
 */
export function AppSidebar() {
	const { pathname } = useLocation();
	const active = activeNavEntry(pathname);

	return (
		<Sidebar collapsible="icon">
			<SidebarHeader>
				<div className="flex h-8 items-center gap-1">
					<span className="font-heading min-w-0 flex-1 truncate px-1 text-sm font-medium group-data-[collapsible=icon]:hidden">
						OpenTutor
					</span>
					<SidebarTrigger className="shrink-0 group-data-[collapsible=icon]:mx-auto" />
				</div>
			</SidebarHeader>

			<SidebarContent>
				{navSections.map((section) => (
					<SidebarGroup key={section.title}>
						<SidebarGroupLabel>{section.title}</SidebarGroupLabel>
						<SidebarMenu>
							{section.entries.map((entry) => (
								<SidebarMenuItem key={entry.to}>
									<SidebarMenuButton
										asChild
										isActive={active?.to === entry.to}
										tooltip={entry.title}
									>
										<NavLink to={entry.to} end={entry.to === '/'}>
											<entry.icon />
											<span>{entry.title}</span>
										</NavLink>
									</SidebarMenuButton>
								</SidebarMenuItem>
							))}
						</SidebarMenu>
					</SidebarGroup>
				))}
			</SidebarContent>

			<SidebarFooter>
				<ThemeToggle />
			</SidebarFooter>
		</Sidebar>
	);
}
