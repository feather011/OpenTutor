import { QueryClientProvider } from '@tanstack/react-query';
import { type ComponentType, useEffect } from 'react';
import { RouterProvider, createBrowserRouter, type RouteObject } from 'react-router-dom';

import { bootstrapSession } from '@/api/domain/auth';
import { IdentityCacheBoundary } from '@/components/auth/IdentityCacheBoundary';
import { RouteErrorPage } from '@/components/error/RouteErrorPage';
import { AppLayout } from '@/components/layout/AppLayout';
import { AppToaster } from '@/components/layout/AppToaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { queryClient } from '@/lib/query-client';
import { LoginPage } from '@/pages/login/LoginPage';
import { NotFoundPage } from '@/pages/not-found/NotFoundPage';
import { WorkbenchPage } from '@/pages/workbench/WorkbenchPage';

/**
 * 路由级代码分割。
 *
 * 每个页面都是独立 chunk，首屏只下载工作台。`hydrateFallbackElement`
 * 是 React Router 在懒加载路由初始渲染时要求的占位元素，缺了它控制台会出现
 * “No HydrateFallback element provided” 警告。
 */
const pageFallback = <div className="p-6 text-sm text-muted-foreground">正在加载页面…</div>;

function lazyPage(loader: () => Promise<{ Component: ComponentType }>) {
	return {
		hydrateFallbackElement: pageFallback,
		lazy: loader,
	};
}

/**
 * 开发环境专用的路由。
 *
 * `import.meta.env.DEV` 在生产构建里会被替换成 `false`，因此展示页模块在
 * 生产包中既不会被 import，也不会被打包进去。
 */
const devRoutes: RouteObject[] = import.meta.env.DEV
	? [
			{
				path: 'dev/components',
				hydrateFallbackElement: pageFallback,
				lazy: async () => {
					const { ComponentShowcasePage } =
						await import('@/dev/components-showcase/ComponentShowcasePage');
					return { Component: ComponentShowcasePage };
				},
			},
			{
				path: 'dev/exploration',
				...lazyPage(async () => {
					const { ExplorationPreviewPage } =
						await import('@/dev/exploration/ExplorationPreviewPage');
					return { Component: ExplorationPreviewPage };
				}),
			},
		]
	: [];

const router = createBrowserRouter([
	// 登录页不套应用外壳：未登录时侧边栏没有意义。
	{ path: '/login', element: <LoginPage /> },
	{
		path: '/',
		element: <AppLayout />,
		errorElement: <RouteErrorPage />,
		children: [
			{ index: true, element: <WorkbenchPage /> },

			// 我的学习
			{
				path: 'projects',
				...lazyPage(async () => {
					const { ProjectsPage } = await import('@/pages/projects/ProjectsPage');
					return { Component: ProjectsPage };
				}),
			},
			{
				path: 'projects/:projectId',
				...lazyPage(async () => {
					const { ProjectDetailPage } = await import('@/pages/projects/ProjectDetailPage');
					return { Component: ProjectDetailPage };
				}),
			},
			{
				path: 'projects/:projectId/resources',
				...lazyPage(async () => {
					const { ProjectDetailPage } = await import('@/pages/projects/ProjectDetailPage');
					return { Component: ProjectDetailPage };
				}),
			},
			{
				path: 'projects/:projectId/knowledge',
				...lazyPage(async () => {
					const { ProjectDetailPage } = await import('@/pages/projects/ProjectDetailPage');
					return { Component: ProjectDetailPage };
				}),
			},
			{
				path: 'projects/:projectId/tasks',
				...lazyPage(async () => {
					const { ProjectDetailPage } = await import('@/pages/projects/ProjectDetailPage');
					return { Component: ProjectDetailPage };
				}),
			},
			{
				path: 'projects/:projectId/assessments',
				...lazyPage(async () => {
					const { ProjectDetailPage } = await import('@/pages/projects/ProjectDetailPage');
					return { Component: ProjectDetailPage };
				}),
			},
			{
				path: 'projects/:projectId/learning-path',
				...lazyPage(async () => {
					const { ProjectDetailPage } = await import('@/pages/projects/ProjectDetailPage');
					return { Component: ProjectDetailPage };
				}),
			},
			{
				path: 'projects/:projectId/book',
				...lazyPage(async () => {
					const { ProjectDetailPage } = await import('@/pages/projects/ProjectDetailPage');
					return { Component: ProjectDetailPage };
				}),
			},
			{
				path: 'assessments/:assessmentId',
				...lazyPage(async () => {
					const { AssessmentPage } = await import('@/pages/assessment/AssessmentPage');
					return { Component: AssessmentPage };
				}),
			},
			{
				path: 'plan',
				...lazyPage(async () => {
					const { PlanPage } = await import('@/pages/plan/PlanPage');
					return { Component: PlanPage };
				}),
			},
			{
				path: 'tasks',
				...lazyPage(async () => {
					const { TasksPage } = await import('@/pages/tasks/TasksPage');
					return { Component: TasksPage };
				}),
			},

			// 知识与资源
			{
				path: 'library',
				...lazyPage(async () => {
					const { ResourceLibraryPage } = await import('@/pages/library/ResourceLibraryPage');
					return { Component: ResourceLibraryPage };
				}),
			},
			{
				path: 'library/:resourceId',
				...lazyPage(async () => {
					const { ResourceDetailPage } = await import('@/pages/library/ResourceDetailPage');
					return { Component: ResourceDetailPage };
				}),
			},
			{
				path: 'knowledge',
				...lazyPage(async () => {
					const { KnowledgePage } = await import('@/pages/knowledge/KnowledgePage');
					return { Component: KnowledgePage };
				}),
			},
			{
				path: 'read/:resourceId',
				...lazyPage(async () => {
					const { ReadingPage } = await import('@/pages/reading/ReadingPage');
					return { Component: ReadingPage };
				}),
			},
			{
				path: 'question-bank',
				...lazyPage(async () => {
					const { QuestionBankPage } = await import('@/pages/question-bank/QuestionBankPage');
					return { Component: QuestionBankPage };
				}),
			},
			{
				path: 'question-bank/:itemId',
				...lazyPage(async () => {
					const { QuestionBankItemPage } =
						await import('@/pages/question-bank/QuestionBankItemPage');
					return { Component: QuestionBankItemPage };
				}),
			},

			// AI 导师
			{
				path: 'mentor',
				...lazyPage(async () => {
					const { MentorWorkspacePage } = await import('@/pages/mentor/MentorWorkspacePage');
					return { Component: MentorWorkspacePage };
				}),
			},
			{
				path: 'mentor/history',
				...lazyPage(async () => {
					const { MentorHistoryPage } = await import('@/pages/mentor/MentorHistoryPage');
					return { Component: MentorHistoryPage };
				}),
			},
			{
				path: 'mentor/archived',
				...lazyPage(async () => {
					const { MentorArchivedPage } = await import('@/pages/mentor/MentorArchivedPage');
					return { Component: MentorArchivedPage };
				}),
			},

			// 学习实验室
			{
				path: 'lab',
				...lazyPage(async () => {
					const { LabPage } = await import('@/pages/workspace/module-pages');
					return { Component: LabPage };
				}),
			},
			{
				path: 'lab/:experimentId',
				...lazyPage(async () => {
					const { ExperimentDetailPage } = await import('@/pages/workspace/module-pages');
					return { Component: ExperimentDetailPage };
				}),
			},

			// 设置
			{
				path: 'settings',
				...lazyPage(async () => {
					const { SettingsPage } = await import('@/pages/workspace/module-pages');
					return { Component: SettingsPage };
				}),
			},
			{
				path: 'settings/appearance',
				...lazyPage(async () => {
					const { AppearanceSettingsPage } = await import('@/pages/workspace/module-pages');
					return { Component: AppearanceSettingsPage };
				}),
			},
			{
				path: 'settings/mentor',
				...lazyPage(async () => {
					const { MentorSettingsPage } = await import('@/pages/mentor/MentorSettingsPage');
					return { Component: MentorSettingsPage };
				}),
			},

			...devRoutes,
			{ path: '*', element: <NotFoundPage /> },
		],
	},
]);

/**
 * 应用启动时向服务端确认会话（spec：The frontend identity is confirmed by the service）。
 *
 * `header` 模式下 `bootstrapSession()` 直接返回，不发任何请求。确认失败不阻塞界面：
 * 网络问题会由具体查询如实报出来，这里静默即可。
 */
function IdentityBootstrap() {
	useEffect(() => {
		void bootstrapSession().catch(() => undefined);
	}, []);

	return null;
}

export default function App() {
	return (
		<QueryClientProvider client={queryClient}>
			<IdentityBootstrap />
			<IdentityCacheBoundary />
			<TooltipProvider>
				<RouterProvider router={router} />
				<AppToaster />
			</TooltipProvider>
		</QueryClientProvider>
	);
}
