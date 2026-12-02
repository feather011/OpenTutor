import {
	BookmarkIcon,
	CalendarDaysIcon,
	FolderKanbanIcon,
	HouseIcon,
	LibraryIcon,
	ListChecksIcon,
	MessagesSquareIcon,
	NetworkIcon,
	SettingsIcon,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/**
 * 全局导航结构。
 *
 * 这是侧边栏与路由表共用的唯一事实来源：新增一个页面入口时，
 * 先在这里登记，再在 `App.tsx` 注册对应路由，避免出现「导航项指向空页面」。
 *
 * 日常入口只保留四个动作：今天、项目、资料、复习。管理功能压到「更多」。
 * 历史会话从导师页进入，主题与模型从设置页进入；实验室与只读基础设置
 * 保留直达地址，不再占用导航。
 */
export interface NavEntry {
	title: string;
	/** 路由地址。`/` 表示工作台首页。 */
	to: string;
	icon: LucideIcon;
}

export interface NavSection {
	title: string;
	entries: NavEntry[];
}

export const primaryNav: NavEntry[] = [
	{ title: '今天', to: '/', icon: HouseIcon },
	{ title: '项目', to: '/projects', icon: FolderKanbanIcon },
	{ title: '资料', to: '/library', icon: LibraryIcon },
	{ title: '复习', to: '/question-bank', icon: BookmarkIcon },
];

export const secondaryNav: NavEntry[] = [
	{ title: '学习计划', to: '/plan', icon: CalendarDaysIcon },
	{ title: '学习任务', to: '/tasks', icon: ListChecksIcon },
	{ title: '知识结构', to: '/knowledge', icon: NetworkIcon },
	{ title: '学习导师', to: '/mentor', icon: MessagesSquareIcon },
	{ title: '设置', to: '/settings', icon: SettingsIcon },
];

export const navSections: NavSection[] = [
	{ title: '日常', entries: primaryNav },
	{ title: '更多', entries: secondaryNav },
];

/** 所有导航入口的扁平列表，便于做路由一致性检查。 */
export const navEntries: NavEntry[] = navSections.flatMap((section) => section.entries);

/**
 * 判断某个入口是否覆盖当前路径。
 *
 * `/` 只匹配自身，其余入口匹配自身及其子路径——因此 `/projects/p-1/tasks`
 * 仍然落在「项目」下。
 */
export function entryMatchesPath(entry: NavEntry, pathname: string): boolean {
	if (entry.to === '/') {
		return pathname === '/';
	}
	return pathname === entry.to || pathname.startsWith(`${entry.to}/`);
}

/**
 * 找出当前路径所属的导航入口。
 *
 * 多个入口都可能覆盖同一个路径时，取地址最长的一个——即最具体的那一个。
 * 匹配不到时返回 undefined，界面上不高亮任何入口。
 */
export function activeNavEntry(pathname: string): NavEntry | undefined {
	let best: NavEntry | undefined;
	for (const entry of navEntries) {
		if (!entryMatchesPath(entry, pathname)) {
			continue;
		}
		if (!best || entry.to.length > best.to.length) {
			best = entry;
		}
	}
	return best;
}
