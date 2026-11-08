import { ArrowLeftIcon, InfoIcon, MonitorIcon, MoonIcon, SunIcon } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import type { ThemePreference } from '@/domain/learning';
import { useAppearance } from '@/hooks/use-appearance';
import {
	useLearningExperiments,
	useLearningProjects,
	useLearningTasks,
	useLearnerProfile,
	useMentorSessions,
	useStudyPlan,
} from '@/hooks/use-learning-data';
import { formatDate, formatDuration } from '@/lib/format';
import { ModulePlaceholder } from '@/pages/workspace/ModulePlaceholder';

/**
 * 第一批交付的模块页面。
 *
 * 导航与路由已经铺开，数据契约也已经就位；这里先给出每个模块的定位、
 * 已有数据与计划提供的能力，完整的列表 / 筛选 / 写入交互会在后续批次补齐。
 * 后续批次实现某个模块时，直接替换同名导出即可，路由不需要改动。
 *
 * 学习项目已经单独成页（`@/pages/projects/`），不再放在这里。
 */

function BackToWorkbench() {
	return (
		<Button variant="outline" size="sm" asChild>
			<Link to="/">
				<ArrowLeftIcon />
				返回工作台
			</Link>
		</Button>
	);
}

/* -------------------------------- 学习计划 -------------------------------- */

export function StudyPlanPage() {
	const { data: plan = [], isLoading } = useStudyPlan();
	const items = plan.reduce((total, day) => total + day.items.length, 0);
	const minutes = plan.reduce(
		(total, day) =>
			total + day.items.reduce((sum, item) => sum + item.estimatedMinutes, 0),
		0,
	);

	return (
		<ModulePlaceholder
			title="学习计划"
			description="以一周为粒度安排学习内容：每天列出当天的项目、任务与预计时长。"
			actions={<BackToWorkbench />}
			meta={[
				{ label: '计划天数', value: isLoading ? '加载中' : `${plan.length} 天` },
				{ label: '安排条目', value: isLoading ? '加载中' : `${items} 条` },
				{ label: '预计投入', value: isLoading ? '加载中' : formatDuration(minutes) },
				{
					label: '每日目标',
					value: '45 分钟（可在设置中调整）',
				},
			]}
			sections={[
				{
					title: '本周 7 天视图',
					description: '横向排列一周，今天高亮显示。',
				},
				{
					title: '当日安排',
					description: '选择某一天后展示当天条目：项目、内容与预计时长。',
				},
				{
					title: '与任务页联动',
					description: '计划条目直接跳转到对应任务与资源。',
				},
			]}
		/>
	);
}

/* -------------------------------- 学习任务 -------------------------------- */

export function LearningTasksPage() {
	const { data: tasks = [], isLoading } = useLearningTasks();
	const pending = tasks.filter((task) => task.status !== 'done');
	const done = tasks.filter((task) => task.status === 'done');
	const projects = new Set(tasks.map((task) => task.projectId));

	return (
		<ModulePlaceholder
			title="学习任务"
			description="跨项目聚合的学习任务：每个任务都归属一个学习项目，也关联到具体知识点。"
			actions={<BackToWorkbench />}
			meta={[
				{ label: '任务总数', value: isLoading ? '加载中' : `${tasks.length} 项` },
				{ label: '待处理', value: isLoading ? '加载中' : `${pending.length} 项` },
				{ label: '已完成', value: isLoading ? '加载中' : `${done.length} 项` },
				{ label: '涉及项目', value: isLoading ? '加载中' : `${projects.size} 个` },
			]}
			sections={[
				{
					title: '跨项目任务列表',
					description: '按截止日期与优先级排序，条目显示所属项目与预计时长。',
				},
				{
					title: '状态与项目双筛选',
					description: '按待处理 / 进行中 / 已完成筛选，并可限定到某一个项目。',
				},
				{
					title: '完成操作',
					description: '直接标记完成，与工作台共享同一份状态，计数同步变化。',
				},
			]}
		/>
	);
}

/* -------------------------------- AI 导师 -------------------------------- */

export function MentorWorkspacePage() {
	const { data: sessions = [], isLoading } = useMentorSessions();

	return (
		<ModulePlaceholder
			title="对话工作区"
			description="AI 导师是项目的协作者：每个会话都属于一个学习项目，聊天只是交互方式，不是产品本身。"
			actions={<BackToWorkbench />}
			meta={[
				{ label: '会话总数', value: isLoading ? '加载中' : `${sessions.length} 个` },
				{
					label: '关联项目',
					value: isLoading
						? '加载中'
						: `${new Set(sessions.map((session) => session.projectId)).size} 个`,
				},
				{
					label: '包含工具调用',
					value: isLoading
						? '加载中'
						: `${sessions.filter((session) => session.messages.some((message) => message.toolCalls?.length)).length} 个`,
				},
				{
					label: '最新活动',
					value: sessions[0] ? formatDate(sessions[0].updatedAt) : '—',
				},
			]}
			sections={[
				{
					title: '三栏布局',
					description: '左侧会话列表、中间消息区、底部输入区；窄屏下会话列表收进抽屉。',
				},
				{
					title: '消息与工具调用',
					description: '工具调用显示名称与状态，可展开查看入参与结果摘要。',
				},
				{
					title: '输入区',
					description: '多行输入、发送与附件入口；发送后消息追加并滚动到底部。',
				},
				{
					title: '会话与项目关联',
					description: '工作区头部显示当前会话所属项目。',
				},
			]}
		/>
	);
}

export function MentorHistoryPage() {
	const { data: sessions = [], isLoading } = useMentorSessions();
	const { data: projects = [] } = useLearningProjects();

	return (
		<ModulePlaceholder
			title="历史会话"
			description="按项目筛选、按时间排序的历史会话列表，打开后进入对话工作区。"
			actions={<BackToWorkbench />}
			meta={[
				{ label: '会话总数', value: isLoading ? '加载中' : `${sessions.length} 个` },
				{ label: '涉及项目', value: isLoading ? '加载中' : `${projects.length} 个` },
				{
					label: '最近更新',
					value: sessions[0] ? formatDate(sessions[0].updatedAt) : '—',
				},
				{
					label: '最早',
					value: sessions.length ? formatDate(sessions[sessions.length - 1].createdAt) : '—',
				},
			]}
			sections={[
				{
					title: '按项目筛选',
					description: '会话列表按所属学习项目分组，可只看某一个项目。',
				},
				{
					title: '按时间排序',
					description: '默认按最近更新排序。',
				},
				{
					title: '打开进入工作区',
					description: '点击会话直接进入对话工作区并选中该会话。',
				},
			]}
		/>
	);
}

/* ------------------------------ 学习实验室 ------------------------------- */

export function LabPage() {
	const { data: experiments = [], isLoading } = useLearningExperiments();

	return (
		<ModulePlaceholder
			title="学习实验室"
			description="交互式实验：可视化模拟、实验笔记本与练习实验室。"
			actions={<BackToWorkbench />}
			meta={[
				{ label: '实验总数', value: isLoading ? '加载中' : `${experiments.length} 个` },
				{
					label: '可运行',
					value: isLoading
						? '加载中'
						: `${experiments.filter((experiment) => experiment.status === 'ready').length} 个`,
				},
				{
					label: '草稿',
					value: isLoading
						? '加载中'
						: `${experiments.filter((experiment) => experiment.status === 'draft').length} 个`,
				},
				{
					label: '尚未实现',
					value: isLoading
						? '加载中'
						: `${experiments.filter((experiment) => !experiment.supported).length} 个`,
				},
			]}
			sections={[
				{
					title: '实验卡片列表',
					description: '卡片显示实验类型、关联项目与状态。',
				},
				{
					title: '按类型筛选',
					description: '交互模拟 / 实验笔记本 / 练习实验室三类筛选。',
				},
				{
					title: '实验详情',
					description: '描述加上有边界的交互容器，容器不会撑破布局。',
				},
			]}
		/>
	);
}

export function ExperimentDetailPage() {
	const { experimentId = '' } = useParams();
	const { data: experiments = [] } = useLearningExperiments();
	const { data: projects = [] } = useLearningProjects();
	const experiment = experiments.find((item) => item.id === experimentId);
	const project = projects.find((item) => item.id === experiment?.projectId);

	if (!experiment) {
		return (
			<ModulePlaceholder
				breadcrumb={[{ label: '学习实验室', to: '/lab' }, { label: '实验不存在' }]}
				title="未找到该实验"
				description="链接指向的实验不在当前数据集中。"
				actions={<BackToWorkbench />}
				sections={[]}
			/>
		);
	}

	return (
		<ModulePlaceholder
			breadcrumb={[{ label: '学习实验室', to: '/lab' }, { label: experiment.name }]}
			title={experiment.name}
			description={experiment.description}
			actions={<BackToWorkbench />}
			meta={[
				{ label: '实验类型', value: experiment.type },
				{ label: '关联项目', value: project?.name ?? '跨项目实验' },
				{ label: '状态', value: experiment.status },
				{ label: '更新时间', value: formatDate(experiment.updatedAt) },
			]}
			sections={
				experiment.supported
					? [
							{
								title: '交互容器',
								description: '实验的可交互部分将在此渲染，并被限制在页面容器内。',
								status: '待实施',
							},
						]
					: [
							{
								title: '该活动类型尚未实现',
								description:
									'这类实验需要真实数据源或运行时支持，目前只保留说明文字，而不是一个空白容器。',
								status: '尚未实现',
							},
						]
			}
			notice={
				<Card>
					<CardHeader>
						<CardTitle>
							<InfoIcon className="mr-1.5 inline size-4" />
							实验说明
						</CardTitle>
						<CardDescription>{experiment.description}</CardDescription>
					</CardHeader>
				</Card>
			}
		/>
	);
}

/* --------------------------------- 设置 --------------------------------- */

export function SettingsPage() {
	const { data: profile } = useLearnerProfile();

	return (
		<ModulePlaceholder
			title="基础设置"
			description="显示名、时区与每日学习目标。保存后工作台的问候语会立即更新。"
			actions={<BackToWorkbench />}
			meta={[
				{ label: '显示名', value: profile?.displayName ?? '—' },
				{ label: '时区', value: profile?.timezone ?? '—' },
				{
					label: '每日目标',
					value: profile ? formatDuration(profile.dailyGoalMinutes) : '—',
				},
				{ label: '编辑状态', value: '当前为只读，编辑表单待实施' },
			]}
			sections={[
				{
					title: '显示名',
					description: '用于工作台问候语与导师对话中的称呼。',
				},
				{
					title: '时区',
					description: '决定学习计划与活动时间的展示方式。',
				},
				{
					title: '每日学习目标',
					description: '正整数分钟数，非法值会被拒绝并提示错误。',
				},
			]}
		/>
	);
}

const THEME_OPTIONS: Array<{
	value: ThemePreference;
	label: string;
	description: string;
	icon: typeof SunIcon;
}> = [
	{ value: 'light', label: '浅色', description: '始终使用浅色调色板。', icon: SunIcon },
	{ value: 'dark', label: '深色', description: '始终使用深色调色板。', icon: MoonIcon },
	{
		value: 'system',
		label: '跟随系统',
		description: '系统切换主题时，界面实时跟随。',
		icon: MonitorIcon,
	},
];

export function AppearanceSettingsPage() {
	const { preference, setPreference } = useAppearance();

	return (
		<ModulePlaceholder
			title="外观设置"
			description="主题选择会立即生效，并在刷新后保持；首屏绘制之前就会应用，不会闪烁。"
			actions={<BackToWorkbench />}
			meta={[
				{
					label: '当前主题',
					value: THEME_OPTIONS.find((option) => option.value === preference)?.label ?? '跟随系统',
				},
				{ label: '生效方式', value: '立即生效，无需刷新' },
				{ label: '持久化', value: '保存在浏览器本地' },
				{ label: '首屏应用', value: '是' },
			]}
			notice={
				<Card>
					<CardHeader>
						<CardTitle>选择主题</CardTitle>
						<CardDescription>与侧边栏底部的外观按钮是同一份设置。</CardDescription>
					</CardHeader>
					<CardContent>
						<ItemGroup data-size="sm">
							{THEME_OPTIONS.map((option) => {
								const OptionIcon = option.icon;
								const selected = preference === option.value;
								return (
									<Item key={option.value} variant="outline" size="sm">
										<ItemMedia variant="icon">
											<OptionIcon className="size-4 text-text-tertiary" />
										</ItemMedia>
										<ItemContent>
											<ItemTitle>{option.label}</ItemTitle>
											<ItemDescription>{option.description}</ItemDescription>
										</ItemContent>
										<div className="ml-auto shrink-0">
											<Button
												size="sm"
												variant={selected ? 'default' : 'outline'}
												onClick={() => setPreference(option.value)}
											>
												{selected ? '当前' : '切换'}
											</Button>
										</div>
									</Item>
								);
							})}
						</ItemGroup>
					</CardContent>
				</Card>
			}
		/>
	);
}
