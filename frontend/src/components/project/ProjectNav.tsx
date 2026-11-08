import { useNavigate } from 'react-router-dom';

import {
	PROJECT_TAB_KEYS,
	projectTabLabels,
	projectTabPath,
	type ProjectTabKey,
} from '@/components/project/project-tabs';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

/**
 * 项目内部导航。
 *
 * 项目是学习的容器，资源、知识结构、任务、评估都是它内部的几个维度，
 * 因此用页签而不是侧边栏来切换——侧边栏保持稳定，不会随着项目膨胀。
 *
 * 页签状态写在 URL 里（`/projects/:id/tasks`），刷新与分享都能回到同一位置。
 */
export type ProjectNavProps = {
	projectId: string;
	activeTab: ProjectTabKey;
	/** 各页签的记录数，显示在标签后面，方便判断该去哪里。 */
	counts?: Partial<Record<ProjectTabKey, number>>;
};

export function ProjectNav({ projectId, activeTab, counts }: ProjectNavProps) {
	const navigate = useNavigate();

	return (
		<Tabs
			value={activeTab}
			onValueChange={(value) => navigate(projectTabPath(projectId, value as ProjectTabKey))}
		>
			<TabsList className="w-full justify-start overflow-x-auto">
				{PROJECT_TAB_KEYS.map((key) => (
					<TabsTrigger key={key} value={key} className="flex-none">
						{projectTabLabels[key]}
						{counts?.[key] !== undefined && (
							<span className="text-xs text-text-tertiary tabular-nums">{counts[key]}</span>
						)}
					</TabsTrigger>
				))}
			</TabsList>
		</Tabs>
	);
}
