/**
 * 项目内部页签的定义。
 *
 * 页签是项目这个容器的内部维度，因此集中在这里：路由、导航组件与页面
 * 都引用同一份定义，不会出现「导航写了一个 key、路由不认识」的情况。
 */
export const PROJECT_TAB_KEYS = [
	'overview',
	'resources',
	'knowledge',
	'tasks',
	'assessments',
	'learning-path',
	'book',
] as const;

export type ProjectTabKey = (typeof PROJECT_TAB_KEYS)[number];

export const projectTabLabels: Record<ProjectTabKey, string> = {
	overview: '概览',
	resources: '资源',
	knowledge: '知识结构',
	tasks: '任务',
	assessments: '评估',
	'learning-path': '学习路径',
	book: '学习书',
};

/** 从路径尾段推断当前页签；无法识别时回落到概览。 */
export function resolveProjectTab(pathname: string): ProjectTabKey {
	const segment = pathname.split('/').filter(Boolean).pop() ?? '';
	return (PROJECT_TAB_KEYS as readonly string[]).includes(segment)
		? (segment as ProjectTabKey)
		: 'overview';
}

/** 页签对应的路由；概览没有后缀，保持 URL 简洁。 */
export function projectTabPath(projectId: string, tab: ProjectTabKey): string {
	return tab === 'overview' ? `/projects/${projectId}` : `/projects/${projectId}/${tab}`;
}
