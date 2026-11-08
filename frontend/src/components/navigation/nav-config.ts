import {
	CalendarDaysIcon,
	FlaskConicalIcon,
	FolderKanbanIcon,
	HistoryIcon,
	HouseIcon,
	LibraryIcon,
	ListChecksIcon,
	MessagesSquareIcon,
	NetworkIcon,
	PaletteIcon,
	SettingsIcon,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/**
 * 全局导航结构。
 *
 * 这是侧边栏与路由表共用的唯一事实来源：新增一个页面入口时，
 * 先在这里登记，再在 `App.tsx` 注册对应路由，避免出现「导航项指向空页面」。
 *
 * 分区按产品语义划分，而不是按技术模块划分：
 *
 * - 工作台：日常入口；
 * - 我的学习：学习项目、计划、任务——项目是容器，计划与任务跨项目聚合；
 * - 知识与资源：资源库与知识结构；
 * - AI 导师：对话工作区与历史会话，会话归属于学习项目；
 * - 学习实验室：交互式实验；
 * - 设置：个人与外观。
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

export const navSections: NavSection[] = [
	{
		title: '工作台',
		entries: [{ title: '今日概览', to: '/', icon: HouseIcon }],
	},
	{
		title: '我的学习',
		entries: [
			{ title: '学习项目', to: '/projects', icon: FolderKanbanIcon },
			{ title: '学习计划', to: '/plan', icon: CalendarDaysIcon },
			{ title: '学习任务', to: '/tasks', icon: ListChecksIcon },
		],
	},
	{
		title: '知识与资源',
		entries: [
			{ title: '资源库', to: '/library', icon: LibraryIcon },
			{ title: '知识结构', to: '/knowledge', icon: NetworkIcon },
		],
	},
	{
		title: 'AI 导师',
		entries: [
			{ title: '对话工作区', to: '/mentor', icon: MessagesSquareIcon },
			{ title: '历史会话', to: '/mentor/history', icon: HistoryIcon },
		],
	},
	{
		title: '学习实验室',
		entries: [{ title: '学习实验室', to: '/lab', icon: FlaskConicalIcon }],
	},
	{
		title: '设置',
		entries: [
			{ title: '基础设置', to: '/settings', icon: SettingsIcon },
			{ title: '外观设置', to: '/settings/appearance', icon: PaletteIcon },
		],
	},
];

/** 所有导航入口的扁平列表，便于做路由一致性检查。 */
export const navEntries: NavEntry[] = navSections.flatMap((section) => section.entries);

/**
 * 判断某个入口是否覆盖当前路径。
 *
 * `/` 只匹配自身，其余入口匹配自身及其子路径——因此 `/projects/p-1/tasks`
 * 仍然落在「学习项目」下。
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
 * 多个入口都可能覆盖同一个路径（例如 `/mentor/history` 同时属于「对话工作区」
 * 与「历史会话」），此时取地址最长��个——即最具体的那一个。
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
