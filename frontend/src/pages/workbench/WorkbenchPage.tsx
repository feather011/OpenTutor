import { ArrowRightIcon, BookOpenIcon, CalendarCheckIcon, UploadIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { useSession } from '@/auth/session';
import { QueryErrorState } from '@/components/common/QueryErrorState';
import { SourceNotice } from '@/components/common/SourceNotice';
import { PageContainer } from '@/components/layout/PageContainer';
import { ResourceImportButton } from '@/components/resource/ResourceImportButton';
import { WebResourceImportButton } from '@/components/resource/WebResourceImportButton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
	useLearningProjects,
	useLearningResource,
	useLearningResources,
	useQuestionBankItems,
} from '@/hooks/use-learning-data';
import { todayKey } from '@/lib/calendar-date';
import { clearRecentReading, readRecentReading, type RecentReading } from '@/lib/reading-recent';
import { reviewCycle } from '@/lib/review-cycle';

/**
 * 今天。
 *
 * 首屏只回答两个问题：接着读哪份资料、今天该复习哪些题。统计与活动日志
 * 留在项目概览；这里不放与下一步无关的数字。
 */
export function WorkbenchPage() {
	const userId = useSession();
	const projects = useLearningProjects();
	const resources = useLearningResources();
	const items = useQuestionBankItems(undefined);
	const [recent, setRecent] = useState<RecentReading | null>(() => readRecentReading(userId));
	const resourceQuery = useLearningResource(recent?.resourceId);

	useEffect(() => {
		const refresh = () => setRecent(readRecentReading(userId));
		refresh();
		window.addEventListener('focus', refresh);
		document.addEventListener('visibilitychange', refresh);
		return () => {
			window.removeEventListener('focus', refresh);
			document.removeEventListener('visibilitychange', refresh);
		};
	}, [userId]);

	useEffect(() => {
		if (!recent || resourceQuery.isLoading) return;
		const resource = resourceQuery.data;
		if (resource === null || (resource && !resource.projectIds.includes(recent.projectId))) {
			clearRecentReading(userId, recent.resourceId);
			setRecent(null);
		}
	}, [recent, resourceQuery.data, resourceQuery.isLoading, userId]);

	const today = todayKey();
	const dueReviews = useMemo(
		() =>
			(items.data ?? [])
				.filter(
					(item) =>
						item.review &&
						reviewCycle(item.review.plannedDate, item.attempts, today) === 'due',
				)
				.sort((left, right) =>
					(left.review?.plannedDate ?? '').localeCompare(right.review?.plannedDate ?? ''),
				),
		[items.data, today],
	);
	const projectName = (projectId: string) =>
		projects.data?.find((project) => project.id === projectId)?.name ?? '项目';
	const hasResources = (resources.data?.length ?? 0) > 0;

	return (
		<PageContainer title="今天" description="接着读，或者把今天到期的复习做完。">
			<div className="flex flex-col gap-5">
				<Card data-testid="continue-reading">
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							<BookOpenIcon className="size-5" />
							继续阅读
						</CardTitle>
						<CardDescription>从上次停下的位置接着读。</CardDescription>
					</CardHeader>
					<CardContent className="flex flex-col gap-3">
						{recent ? (
							resourceQuery.isLoading ? (
								<p className="text-sm text-text-tertiary">正在读取上次的资料…</p>
							) : resourceQuery.isError ? (
								<QueryErrorState
									error={resourceQuery.error}
									onRetry={() => void resourceQuery.refetch()}
								/>
							) : resourceQuery.data ? (
								<>
									<div className="flex flex-col gap-1">
										<p className="text-base font-medium">{resourceQuery.data.title}</p>
										<p className="text-sm text-text-tertiary">
											{projectName(recent.projectId)}
										</p>
									</div>
									<Button className="w-fit" asChild>
										<Link to={`/read/${recent.resourceId}?projectId=${recent.projectId}`}>
											继续阅读
											<ArrowRightIcon />
										</Link>
									</Button>
								</>
							) : null
						) : resources.isLoading ? (
							<p className="text-sm text-text-tertiary">正在读取资料库…</p>
						) : resources.isError ? (
							<QueryErrorState
								error={resources.error}
								onRetry={() => void resources.refetch()}
							/>
						) : hasResources ? (
							<>
								<p className="text-sm text-text-tertiary">
									还没有阅读记录。打开一份资料，从第一段开始。
								</p>
								<Button className="w-fit" asChild>
									<Link to="/library">
										打开资料库
										<ArrowRightIcon />
									</Link>
								</Button>
							</>
						) : (
							<>
								<p className="text-sm text-text-tertiary">
									先导入一份笔记或教材，之后就能在这里接着读。
								</p>
								<div className="w-fit">
									<div className="flex flex-wrap gap-2">
										<ResourceImportButton />
										<WebResourceImportButton />
									</div>
								</div>
							</>
						)}
					</CardContent>
				</Card>

				<Card data-testid="today-review">
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							<CalendarCheckIcon className="size-5" />
							今天复习
							<Badge variant="secondary">{items.isLoading ? '—' : dueReviews.length}</Badge>
						</CardTitle>
						<CardDescription>计划日或之后做一次，就算完成这一轮。</CardDescription>
					</CardHeader>
					<CardContent className="flex flex-col gap-3">
						{items.isLoading ? (
							<p className="text-sm text-text-tertiary">正在读取复习安排…</p>
						) : items.isError ? (
							<QueryErrorState error={items.error} onRetry={() => void items.refetch()} />
						) : dueReviews.length === 0 ? (
							<>
								<p className="text-sm text-text-tertiary">今天没有到期的复习。</p>
								<Button variant="outline" size="sm" className="w-fit" asChild>
									<Link to="/question-bank">稍后复习</Link>
								</Button>
							</>
						) : (
							<>
								<div className="flex flex-col gap-2">
									{dueReviews.map((item) => (
										<div
											key={item.id}
											data-testid="home-review-item"
											className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"
										>
											<div className="min-w-0">
												<p className="truncate text-sm font-medium">{item.prompt}</p>
												<p className="text-xs text-text-tertiary">
													{projectName(item.projectId)} · 计划{' '}
													{item.review?.plannedDate}
												</p>
											</div>
											<Button size="sm" asChild>
												<Link to={`/question-bank/${item.id}`}>开始复练</Link>
											</Button>
										</div>
									))}
								</div>
								<Button variant="ghost" size="sm" className="w-fit" asChild>
									<Link to="/question-bank">全部复习</Link>
								</Button>
							</>
						)}
					</CardContent>
				</Card>

				<div className="flex flex-wrap gap-2">
					<Button variant="outline" size="sm" asChild>
						<Link to="/projects">学习项目</Link>
					</Button>
					<Button variant="outline" size="sm" asChild>
						<Link to="/library">
							<UploadIcon />
							资料库
						</Link>
					</Button>
					<Button variant="outline" size="sm" asChild>
						<Link to="/mentor">学习导师</Link>
					</Button>
				</div>

				<SourceNotice
					domains={[
						{ domain: 'resources', name: '资料', error: resources.error },
						{ domain: 'assessments', name: '复习', error: items.error },
					]}
					mockDescription="当前展示的是演示资料与复习数据，不会计入真实学习记录。"
				/>
			</div>
		</PageContainer>
	);
}
