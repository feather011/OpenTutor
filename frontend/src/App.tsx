import { QueryClientProvider } from '@tanstack/react-query';
import type { ComponentType } from 'react';
import { RouterProvider, createBrowserRouter, type RouteObject } from 'react-router-dom';

import { RouteErrorPage } from '@/components/error/RouteErrorPage';
import { AppLayout } from '@/components/layout/AppLayout';
import { AppToaster } from '@/components/layout/AppToaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { queryClient } from '@/lib/query-client';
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
					const { ComponentShowcasePage } = await import(
						'@/dev/components-showcase/ComponentShowcasePage'
					);
					return { Component: ComponentShowcasePage };
				},
			},
		]
	: [];

const router = createBrowserRouter([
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
				path: 'plan',
				...lazyPage(async () => {
					const { StudyPlanPage } = await import('@/pages/workspace/module-pages');
					return { Component: StudyPlanPage };
				}),
			},
			{
				path: 'tasks',
				...lazyPage(async () => {
					const { LearningTasksPage } = await import('@/pages/workspace/module-pages');
					return { Component: LearningTasksPage };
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

			// AI 导师
			{
				path: 'mentor',
				...lazyPage(async () => {
					const { MentorWorkspacePage } = await import('@/pages/workspace/module-pages');
					return { Component: MentorWorkspacePage };
				}),
			},
			{
				path: 'mentor/history',
				...lazyPage(async () => {
					const { MentorHistoryPage } = await import('@/pages/workspace/module-pages');
					return { Component: MentorHistoryPage };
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

			...devRoutes,
			{ path: '*', element: <NotFoundPage /> },
		],
	},
]);

export default function App() {
	return (
		<QueryClientProvider client={queryClient}>
			<TooltipProvider>
				<RouterProvider router={router} />
				<AppToaster />
			</TooltipProvider>
		</QueryClientProvider>
	);
}
