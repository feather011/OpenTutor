import {
	CalendarDaysIcon,
	CheckCircle2Icon,
	ClockIcon,
	HourglassIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { QueryErrorState } from '@/components/common/QueryErrorState';
import { SourceNotice } from '@/components/common/SourceNotice';
import { StatTile } from '@/components/common/StatTile';
import { PageContainer } from '@/components/layout/PageContainer';
import { MoveEntryDialog } from '@/components/plan/MoveEntryDialog';
import { ScheduleTaskDialog } from '@/components/plan/ScheduleTaskDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { ItemGroup } from '@/components/ui/item';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { PlanEntry, TaskStatus } from '@/domain/learning';
import {
	useCompleteLearningTask,
	usePlan,
	useSetLearningTaskStatus,
	useUnschedulePlanEntry,
} from '@/hooks/use-learning-data';
import {
	addDays,
	formatDateKey,
	parseDateKey,
	toDateKey,
	todayKey,
	weekDaysOf,
	weekStartOf,
	weekdayOf,
} from '@/pages/plan/date-utils';
import { PlanEntryRow } from '@/pages/plan/PlanEntryRow';

type PlanViewMode = 'day' | 'week';

/**
 * 学习计划页（`/plan`）。
 *
 * 计划只做一件事：把**已有任务**放到日期上。状态、标题、优先级、截止日期、
 * 预计时长都读任务侧，这里不复制任何一份；勾选完成就是完成那个任务。
 *
 * URL 保存 `view`（日 / 周）和 `date`（YYYY-MM-DD），刷新、分享与前进后退都能回到同一屏。
 */
export function PlanPage() {
	const [searchParams, setSearchParams] = useSearchParams();
	const today = todayKey();

	const view: PlanViewMode = searchParams.get('view') === 'week' ? 'week' : 'day';
	const dateParam = searchParams.get('date');
	const selectedDate = dateParam && parseDateKey(dateParam) ? dateParam : today;

	const from = view === 'day' ? selectedDate : weekStartOf(selectedDate);
	const to = view === 'day' ? selectedDate : addDays(weekStartOf(selectedDate), 6);

	const { data: plan, isLoading, isError, error, refetch } = usePlan({ from, to, today });

	const completeTask = useCompleteLearningTask();
	const setStatus = useSetLearningTaskStatus();
	const unschedule = useUnschedulePlanEntry();

	const [scheduleOpen, setScheduleOpen] = useState(false);
	const [datePickerOpen, setDatePickerOpen] = useState(false);
	const [movingEntry, setMovingEntry] = useState<PlanEntry | null>(null);
	const [pendingRemove, setPendingRemove] = useState<PlanEntry | null>(null);

	const entries = plan?.entries ?? [];
	const summary = plan?.summary;
	const candidates = plan?.unscheduledTasks ?? [];

	const updateParams = (next: { view?: PlanViewMode; date?: string }) => {
		const params = new URLSearchParams(searchParams);
		if (next.view) {
			params.set('view', next.view);
		}
		if (next.date) {
			params.set('date', next.date);
		}
		setSearchParams(params);
	};

	const navigate = (days: number) => {
		updateParams({ date: addDays(selectedDate, days) });
	};

	const weekDays = weekDaysOf(selectedDate);

	const dayEntries = entries.filter((entry) => entry.plannedDate === selectedDate);

	const dayGroups = new Map<string, { name: string; items: PlanEntry[] }>();
	for (const entry of dayEntries) {
		const group = dayGroups.get(entry.projectId) ?? { name: entry.projectName, items: [] };
		group.items.push(entry);
		dayGroups.set(entry.projectId, group);
	}

	const entriesOfDay = (date: string) => entries.filter((entry) => entry.plannedDate === date);

	const metric = (value: string | number): string | number =>
		isLoading || isError ? '—' : value;

	const handleComplete = (taskId: string) =>
		completeTask.mutate(taskId, {
			onError: () => toast.error('完成任务失败，请重试。'),
		});
	const handleStatusChange = (taskId: string, status: TaskStatus) =>
		setStatus.mutate(
			{ taskId, status },
			{ onError: () => toast.error('更新任务状态失败，请重试。') },
		);

	const confirmRemove = async (): Promise<void> => {
		if (!pendingRemove) {
			return;
		}
		try {
			await unschedule.mutateAsync(pendingRemove.id);
			toast.success('已从计划移除；任务仍然保留');
			setPendingRemove(null);
		} catch {
			toast.error('移除失败，请稍后重试。');
		}
	};

	const rangeTitle =
		view === 'day'
			? `${formatDateKey(selectedDate)} ${weekdayOf(selectedDate)}`
			: `${formatDateKey(from)} – ${formatDateKey(to)}`;

	return (
		<PageContainer
			title="学习计划"
			description="把已有任务安排到具体日期。任务是状态与内容的唯一来源；计划只决定哪天做。"
			actions={
				<Button onClick={() => setScheduleOpen(true)} data-testid="plan-schedule-button">
					安排任务
				</Button>
			}
		>
			<div className="flex min-h-0 flex-1 flex-col gap-4">
				<Card size="sm">
					<CardContent className="flex flex-col gap-3">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<div className="flex flex-wrap items-center gap-1.5">
								<Button
									size="sm"
									variant="outline"
									onClick={() => navigate(view === 'day' ? -1 : -7)}
									aria-label={view === 'day' ? '前一天' : '上一周'}
								>
									‹
								</Button>
								<span className="min-w-32 text-center text-sm font-medium tabular-nums">
									{rangeTitle}
								</span>
								<Button
									size="sm"
									variant="outline"
									onClick={() => navigate(view === 'day' ? 1 : 7)}
									aria-label={view === 'day' ? '后一天' : '下一周'}
								>
									›
								</Button>
								<Button
									size="sm"
									variant="ghost"
									onClick={() => updateParams({ date: today })}
								>
									今天
								</Button>
								<Popover open={datePickerOpen} onOpenChange={setDatePickerOpen}>
									<PopoverTrigger asChild>
										<Button
											size="sm"
											variant="outline"
											aria-label="选择日期"
											data-testid="plan-date-picker-button"
										>
											<CalendarDaysIcon className="size-3.5" aria-hidden />
										</Button>
									</PopoverTrigger>
									<PopoverContent align="start" data-testid="plan-date-picker">
										<Calendar
											mode="single"
											selected={parseDateKey(selectedDate) ?? undefined}
											onSelect={(date) => {
												if (!date) {
													return;
												}
												updateParams({ date: toDateKey(date) });
												setDatePickerOpen(false);
											}}
										/>
									</PopoverContent>
								</Popover>
							</div>
							<div className="flex items-center gap-1" role="group" aria-label="视图">
								<Button
									size="sm"
									variant={view === 'day' ? 'default' : 'outline'}
									onClick={() => updateParams({ view: 'day' })}
									data-testid="plan-view-day"
								>
									日视图
								</Button>
								<Button
									size="sm"
									variant={view === 'week' ? 'default' : 'outline'}
									onClick={() => updateParams({ view: 'week' })}
									data-testid="plan-view-week"
								>
									周视图
								</Button>
							</div>
						</div>

						<div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
							<div data-testid="plan-stat-due">
								<StatTile
									label="到期安排"
									value={metric(summary ? summary.duePlanned : '—')}
									hint={
										summary && summary.completionRate !== null
											? `完成率 ${summary.completionRate}%`
											: '完成率 —（还没有到期安排）'
									}
									icon={CalendarDaysIcon}
								/>
							</div>
							<div data-testid="plan-stat-completed">
								<StatTile
									label="已完成"
									value={metric(summary ? summary.dueCompleted : '—')}
									hint={`其中 ${summary ? summary.overdue : '—'} 项逾期未完成`}
									icon={CheckCircle2Icon}
								/>
							</div>
							<div data-testid="plan-stat-minutes">
								<StatTile
									label="预计时长"
									value={metric(summary ? `${summary.duePlannedMinutes} 分钟` : '—')}
									hint="用户填写的预计值，不是实测"
									icon={ClockIcon}
								/>
							</div>
							<div data-testid="plan-stat-future">
								<StatTile
									label="未来安排"
									value={metric(summary ? summary.futurePlanned : '—')}
									hint="今天之后、区间之内"
									icon={HourglassIcon}
								/>
							</div>
						</div>
					</CardContent>
				</Card>

				{isLoading ? (
					<p className="text-sm text-text-tertiary" data-testid="plan-loading">
						正在加载学习计划…
					</p>
				) : isError ? (
					<QueryErrorState error={error} onRetry={() => void refetch()} />
				) : view === 'day' ? (
					<Card>
						<CardHeader className="border-b">
							<CardTitle>
								{formatDateKey(selectedDate)} {weekdayOf(selectedDate)}
								{selectedDate === today ? (
									<Badge variant="secondary" className="ml-2">
										今天
									</Badge>
								) : null}
							</CardTitle>
							<CardDescription>
								{dayEntries.length === 0
									? '这一天还没有安排。'
									: `安排 ${dayEntries.length} 项，其中已完成 ${
											dayEntries.filter((entry) => entry.status === 'done').length
										} 项。`}
							</CardDescription>
						</CardHeader>
						<CardContent>
							{dayEntries.length === 0 ? (
								<Empty className="py-8" data-testid="plan-day-empty">
									<EmptyHeader>
										<EmptyTitle>这一天还没有安排</EmptyTitle>
										<EmptyDescription>
											从「安排任务」里选一个任务放到这一天；已经安排过的任务不会重复出现。
										</EmptyDescription>
									</EmptyHeader>
								</Empty>
							) : (
								<div className="flex flex-col gap-4">
									{[...dayGroups.entries()].map(([projectId, group]) => (
										<div key={projectId} className="flex flex-col gap-2">
											<span
												className="text-xs font-medium text-text-tertiary"
												data-testid="plan-day-group"
											>
												{group.name}
											</span>
											<ItemGroup data-size="sm">
												{group.items.map((entry) => (
													<PlanEntryRow
														key={entry.id}
														entry={entry}
														onComplete={handleComplete}
														onStatusChange={handleStatusChange}
														onMove={setMovingEntry}
														onRemove={setPendingRemove}
														pendingTaskId={
															completeTask.isPending
																? completeTask.variables
																: undefined
														}
													/>
												))}
											</ItemGroup>
										</div>
									))}
								</div>
							)}
						</CardContent>
					</Card>
				) : (
					<Card>
						<CardHeader className="border-b">
							<CardTitle>本周安排</CardTitle>
							<CardDescription>点某一天进入日视图，在那里完成、移动或移除。</CardDescription>
						</CardHeader>
						<CardContent className="overflow-x-auto">
							<div className="grid min-w-[840px] grid-cols-7 gap-2" data-testid="plan-week">
								{weekDays.map((date) => {
									const dayItems = entriesOfDay(date);
									const doneCount = dayItems.filter((entry) => entry.status === 'done').length;
									return (
										<div
											key={date}
											className={`flex min-h-40 flex-col gap-1 rounded-lg border p-2 ${
												date === today ? 'border-primary/50 bg-primary/5' : ''
											}`}
										>
											<button
												type="button"
												className="flex flex-col items-start rounded px-1 text-left hover:bg-muted/40"
												onClick={() => updateParams({ view: 'day', date })}
												aria-label={`查看 ${date} 的安排`}
											>
												<span className="text-xs font-medium">{weekdayOf(date)}</span>
												<span className="text-xs text-text-tertiary tabular-nums">
													{formatDateKey(date)}
												</span>
												<span className="text-xs text-text-tertiary tabular-nums">
													{dayItems.length} 项 · 已完成 {doneCount}
												</span>
											</button>
											{dayItems.map((entry) => (
												<button
													key={entry.id}
													type="button"
													className={`truncate rounded px-1 text-left text-xs ${
														entry.status === 'done'
															? 'text-text-tertiary line-through'
															: 'text-foreground'
													} hover:bg-muted/40`}
													title={`${entry.projectName} · ${entry.title}`}
													onClick={() => updateParams({ view: 'day', date })}
												>
													{entry.title}
												</button>
											))}
										</div>
									);
								})}
							</div>
						</CardContent>
					</Card>
				)}

				{plan && plan.reviewEntries.length > 0 ? (
					<Card data-testid="plan-reviews">
						<CardHeader className="border-b">
							<CardTitle>待复习</CardTitle>
							<CardDescription>
								题库里的错题；打开后进入复练，任务安排与摘要不受影响。
							</CardDescription>
						</CardHeader>
						<CardContent className="flex flex-col gap-2">
							{plan.reviewEntries.map((review) => (
								<div
									key={review.id}
									className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm"
									data-testid="plan-review-entry"
								>
									<span className="font-medium">{review.title}</span>
									<Badge variant="secondary">{review.plannedDate}</Badge>
									<span className="text-xs text-text-tertiary">
										已复练 {review.attemptCount} 次
									</span>
									<Link
										to={`/question-bank/${review.bankItemId}`}
										className="ml-auto text-sm underline"
									>
										复练
									</Link>
								</div>
							))}
						</CardContent>
					</Card>
				) : null}

				<SourceNotice
					domains={[{ domain: 'studyPlan', name: '学习计划', error }]}
					mockDescription="安排、完成情况与摘要都来自演示数据集，不是真实学习记录。"
				/>
			</div>

			<ScheduleTaskDialog
				open={scheduleOpen}
				onOpenChange={setScheduleOpen}
				candidates={candidates}
				defaultDate={selectedDate}
			/>

			<MoveEntryDialog
				open={movingEntry !== null}
				onOpenChange={(open) => {
					if (!open) {
						setMovingEntry(null);
					}
				}}
				entry={movingEntry}
			/>

			<ConfirmDialog
				open={pendingRemove !== null}
				onOpenChange={(open) => {
					if (!open) {
						setPendingRemove(null);
					}
				}}
				title="从计划移除"
				description={
					pendingRemove
						? `确定把「${pendingRemove.title}」从 ${pendingRemove.plannedDate} 的计划里移除吗？任务本身会保留，状态不变。`
						: ''
				}
				onConfirm={confirmRemove}
				confirmLabel="确认移除"
				pending={unschedule.isPending}
			/>
		</PageContainer>
	);
}
