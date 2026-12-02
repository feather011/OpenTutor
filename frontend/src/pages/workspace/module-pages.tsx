import { ArrowLeftIcon, InfoIcon, MonitorIcon, MoonIcon, SunIcon } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';

import { QueryErrorState } from '@/components/common/QueryErrorState';
import { PageContainer } from '@/components/layout/PageContainer';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import type { ThemePreference } from '@/domain/learning';
import { useAppearance } from '@/hooks/use-appearance';
import {
	useLearningExperiments,
	useLearningProjects,
	useLearnerProfile,
	useDomainAvailability,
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

/**
 * 派生指标的取值（三态里的「中」与「坏」）。
 *
 * 查询失败时返回 `—`：这个数字是「没查到」，不是「实测为 0」——
 * 显示成 0 会把一次失败伪装成一次真实测量。加载中保留页面原有的加载表达。
 */
function metricValue(isLoading: boolean, isError: boolean, value: string): string {
	if (isError) {
		return '—';
	}
	return isLoading ? '加载中' : value;
}

/**
 * 查询失败时的错误块。
 *
 * 失败态必须**替换**数据区域，不能和空状态并存；重试入口交给
 * `QueryErrorState` 判断（该领域尚未接入后端时不给注定失败的重试按钮）。
 *
 * `error` 的类型是 `Error | null`（不是 `unknown`）：布尔值不是异常，
 * 收窄后这类误用会在编译期暴露。
 */
function ModuleQueryError({
	error,
	onRetry,
}: {
	error: Error | null | undefined;
	onRetry: () => void;
}) {
	return <QueryErrorState error={error} onRetry={onRetry} />;
}

/* -------------------------------- AI 导师 -------------------------------- */

/* ------------------------------ 学习实验室 ------------------------------- */

export function LabPage() {
	const { data: experiments = [], isLoading, isError, error, refetch } = useLearningExperiments();

	return (
		<ModulePlaceholder
			title="学习实验室"
			description="交互式实验：可视化模拟、实验笔记本与练习实验室。"
			actions={<BackToWorkbench />}
			meta={[
				{
					label: '实验总数',
					value: metricValue(isLoading, isError, `${experiments.length} 个`),
				},
				{
					label: '可运行',
					value: metricValue(
						isLoading,
						isError,
						`${experiments.filter((experiment) => experiment.status === 'ready').length} 个`,
					),
				},
				{
					label: '草稿',
					value: metricValue(
						isLoading,
						isError,
						`${experiments.filter((experiment) => experiment.status === 'draft').length} 个`,
					),
				},
				{
					label: '尚未实现',
					value: metricValue(
						isLoading,
						isError,
						`${experiments.filter((experiment) => !experiment.supported).length} 个`,
					),
				},
			]}
			children={
				isError ? (
					<ModuleQueryError error={error} onRetry={() => void refetch()} />
				) : undefined
			}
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
	const {
		data: experiments = [],
		isLoading,
		isError,
		error,
		refetch,
	} = useLearningExperiments();
	const { data: projects = [] } = useLearningProjects();
	const experiment = experiments.find((item) => item.id === experimentId);
	const project = projects.find((item) => item.id === experiment?.projectId);

	// 取数失败：必须走错误态，而不是把失败说成「实验不存在」。
	if (isError) {
		return (
			<ModulePlaceholder
				breadcrumb={[{ label: '学习实验室', to: '/lab' }, { label: '实验详情' }]}
				title="实验详情"
				description="实验信息暂时取不到。"
				actions={<BackToWorkbench />}
				sections={[]}
				children={<ModuleQueryError error={error} onRetry={() => void refetch()} />}
			/>
		);
	}

	// 还在加载：不能让「未找到该实验」的空状态先闪一下。
	if (isLoading) {
		return (
			<ModulePlaceholder
				breadcrumb={[{ label: '学习实验室', to: '/lab' }, { label: '实验详情' }]}
				title="正在加载…"
				description="正在读取实验数据。"
				actions={<BackToWorkbench />}
				sections={[]}
			/>
		);
	}

	// 真的不存在：这是空状态，不是错误。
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
	const { data: profile, isError, error, refetch } = useLearnerProfile();
	const { preference } = useAppearance();
	const profileSource = useDomainAvailability('profile');
	const themeLabel =
		THEME_OPTIONS.find((option) => option.value === preference)?.label ?? '跟随系统';
	const accountNote =
		profileSource === 'api'
			? '账户资料由服务端保存。'
			: profileSource === 'mock'
				? '当前为演示数据，不会保存到账号。'
				: '账户数据尚未接入后端。';

	return (
		<PageContainer
			title="设置"
			description="账户资料、外观与导师模型都从这里进入。"
		>
			<div className="grid gap-4 md:grid-cols-2">
				<Card>
					<CardHeader>
						<CardTitle>账户</CardTitle>
						<CardDescription>用于问候语、时区展示与每日目标。</CardDescription>
					</CardHeader>
					<CardContent className="flex flex-col gap-2 text-sm">
						{isError ? (
							<ModuleQueryError error={error} onRetry={() => void refetch()} />
						) : (
							<>
								<p>显示名：{profile?.displayName ?? '—'}</p>
								<p>时区：{profile?.timezone ?? '—'}</p>
								<p>
									每日目标：
									{profile ? formatDuration(profile.dailyGoalMinutes) : '—'}
								</p>
								<p className="text-xs text-text-tertiary">{accountNote}</p>
							</>
						)}
					</CardContent>
				</Card>

				<Card>
					<CardHeader>
						<CardTitle>外观</CardTitle>
						<CardDescription>当前主题：{themeLabel}</CardDescription>
					</CardHeader>
					<CardContent>
						<Button variant="outline" size="sm" asChild>
							<Link to="/settings/appearance">外观设置</Link>
						</Button>
					</CardContent>
				</Card>

				<Card>
					<CardHeader>
						<CardTitle>导师模型</CardTitle>
						<CardDescription>管理账号级模型凭据，影响所有会话的新消息。</CardDescription>
					</CardHeader>
					<CardContent>
						<Button variant="outline" size="sm" asChild>
							<Link to="/settings/mentor">导师模型</Link>
						</Button>
					</CardContent>
				</Card>

				<Card>
					<CardHeader>
						<CardTitle>历史会话</CardTitle>
						<CardDescription>查看和删除过去的导师会话；旧会话链接继续可用。</CardDescription>
					</CardHeader>
					<CardContent className="flex flex-wrap gap-2">
						<Button variant="outline" size="sm" asChild>
							<Link to="/mentor/history">打开历史会话</Link>
						</Button>
						<Button variant="outline" size="sm" asChild>
							<Link to="/mentor/archived">已归档会话</Link>
						</Button>
					</CardContent>
				</Card>

				<Card>
					<CardHeader>
						<CardTitle>学习实验室</CardTitle>
						<CardDescription>交互实验仍在开发中，保留既有直达入口。</CardDescription>
					</CardHeader>
					<CardContent>
						<Button variant="outline" size="sm" asChild>
							<Link to="/lab">打开学习实验室</Link>
						</Button>
					</CardContent>
				</Card>
			</div>
		</PageContainer>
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
