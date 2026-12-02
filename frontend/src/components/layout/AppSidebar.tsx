import { ChevronDownIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useSearchParams } from 'react-router-dom';

import { SessionMenu } from '@/components/layout/SessionMenu';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { activeNavEntry, primaryNav, secondaryNav } from '@/components/navigation/nav-config';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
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
	useSidebar,
} from '@/components/ui/sidebar';
import { useMentorSessions } from '@/hooks/use-learning-data';

/**
 * 全局侧边栏。
 *
 * 日常四个入口常驻；管理入口放在「更多」里。会话历史与删除统一由
 * 设置 → 历史会话承接，不在侧栏重复一份会话列表。
 */
export function AppSidebar() {
	const { pathname } = useLocation();
	const active = activeNavEntry(pathname);
	const { setOpenMobile } = useSidebar();
	const [searchParams] = useSearchParams();
	const currentSessionId = searchParams.get('session');
	const [recentOpen, setRecentOpen] = useState(false);
	const recentSessions = useMentorSessions({ limit: 5, enabled: recentOpen });
	const onMentorRoute = pathname === '/mentor' || pathname.startsWith('/mentor/');
	const [moreOpen, setMoreOpen] = useState(onMentorRoute);

	useEffect(() => {
		if (onMentorRoute) setMoreOpen(true);
	}, [onMentorRoute]);

	const closeMobile = () => setOpenMobile(false);

	const entryLink = (entry: (typeof primaryNav)[number]) => (
		<SidebarMenuItem key={entry.to}>
			<SidebarMenuButton asChild isActive={active?.to === entry.to} tooltip={entry.title}>
				<NavLink to={entry.to} end={entry.to === '/'} onClick={closeMobile}>
					<entry.icon />
					<span>{entry.title}</span>
				</NavLink>
			</SidebarMenuButton>
		</SidebarMenuItem>
	);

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
				<SidebarGroup>
					<SidebarGroupLabel>日常</SidebarGroupLabel>
					<SidebarMenu>{primaryNav.map(entryLink)}</SidebarMenu>
				</SidebarGroup>
				<SidebarGroup>
					<SidebarGroupLabel>更多</SidebarGroupLabel>
					<SidebarMenu>
						<SidebarMenuItem>
							<SidebarMenuButton
								onClick={() => setMoreOpen((open) => !open)}
								aria-expanded={moreOpen}
								tooltip="管理功能"
							>
								<ChevronDownIcon
									className={moreOpen ? 'rotate-180 transition-transform' : 'transition-transform'}
								/>
								<span>管理功能</span>
							</SidebarMenuButton>
						</SidebarMenuItem>
						{moreOpen
						? secondaryNav.map((entry) => {
								if (entry.to !== '/mentor') return entryLink(entry);
								return (
									<SidebarMenuItem key={entry.to}>
										<div className="flex items-center gap-1">
											<SidebarMenuButton
												asChild
												isActive={active?.to === entry.to}
												tooltip={entry.title}
												className="min-w-0 flex-1"
											>
												<NavLink to={entry.to} onClick={closeMobile}>
													<entry.icon />
													<span>{entry.title}</span>
												</NavLink>
											</SidebarMenuButton>
											<Popover open={recentOpen} onOpenChange={setRecentOpen}>
												<PopoverTrigger asChild>
													<button
														type="button"
														aria-label="最近会话"
														className="rounded-md p-1 text-text-tertiary hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring group-data-[collapsible=icon]:hidden"
													>
														<ChevronDownIcon className="size-4" />
													</button>
												</PopoverTrigger>
												<PopoverContent side="right" align="start" className="w-72 p-2">
													<div className="flex flex-col gap-1">
														<p className="px-2 text-xs text-text-tertiary">最近会话</p>
														{recentSessions.isLoading ? (
															<p className="px-2 text-xs text-text-tertiary">正在读取…</p>
														) : (recentSessions.data ?? []).length === 0 ? (
															<p className="px-2 text-xs text-text-tertiary">还没有会话</p>
														) : (
															(recentSessions.data ?? []).map((session) => (
																<Link
																	key={session.id}
																	to={`/mentor?session=${encodeURIComponent(session.id)}&project=${encodeURIComponent(
																		session.projectId,
																	)}`}
																	className={`flex flex-col rounded-md p-2 text-left text-sm hover:bg-muted ${
																		currentSessionId === session.id ? 'bg-muted' : ''
																	}`}
																	onClick={() => {
																		setRecentOpen(false);
																		closeMobile();
																	}}
																>
																	<span className="truncate">{session.title}</span>
																	<span className="truncate text-xs text-text-tertiary">
																		{session.projectName}
																	</span>
																</Link>
															))
														)}
														<Link
															to="/mentor/history"
															className="rounded-md px-2 py-1 text-xs underline hover:bg-muted"
															onClick={closeMobile}
														>
															全部历史会话
														</Link>
													</div>
												</PopoverContent>
											</Popover>
										</div>
									</SidebarMenuItem>
								);
							})
						: null}
					</SidebarMenu>
				</SidebarGroup>
			</SidebarContent>

			<SidebarFooter>
				<SessionMenu />
				<ThemeToggle />
			</SidebarFooter>
		</Sidebar>
	);
}
