/**
 * 学习数据的读取入口。
 *
 * 页面与产品组件只通过这里的 hook 取数，不直接 import `@/api/domain`，
 * 更不能 import `@/mock`。将来接入真实后端时，只需要替换仓储层的实现，
 * 页面代码保持不变。
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import * as learningApi from '@/api/domain/learning';
import type { ProjectDraft } from '@/api/domain/learning';
import type { LearningProject, LearningTask, TaskStatus } from '@/domain/learning';

/** 查询键集中在这里，失效（invalidate）时不会漏改。 */
export const learningKeys = {
	projects: ['learning', 'projects'] as const,
	project: (projectId: string) => ['learning', 'projects', projectId] as const,
	resources: ['learning', 'resources'] as const,
	resource: (resourceId: string) => ['learning', 'resources', resourceId] as const,
	chapters: ['learning', 'chapters'] as const,
	knowledgeNodes: ['learning', 'knowledge-nodes'] as const,
	knowledgeNodesByProject: (projectId: string) =>
		['learning', 'knowledge-nodes', 'project', projectId] as const,
	knowledgeNodesByResource: (resourceId: string) =>
		['learning', 'knowledge-nodes', 'resource', resourceId] as const,
	tasks: ['learning', 'tasks'] as const,
	assessments: ['learning', 'assessments'] as const,
	activities: ['learning', 'activities'] as const,
	mentorSessions: ['learning', 'mentor-sessions'] as const,
	experiments: ['learning', 'experiments'] as const,
	studyPlan: ['learning', 'study-plan'] as const,
	profile: ['learning', 'profile'] as const,
};

/** 演示数据在会话内不会自行变化，因此缓存不失效。 */
const LOCAL_STALE_TIME = Number.POSITIVE_INFINITY;

export function useLearningProjects() {
	return useQuery({
		queryKey: learningKeys.projects,
		queryFn: learningApi.listProjects,
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useLearningProject(projectId: string | undefined) {
	return useQuery({
		queryKey: learningKeys.project(projectId ?? ''),
		queryFn: () => learningApi.getProject(projectId as string),
		enabled: Boolean(projectId),
		staleTime: LOCAL_STALE_TIME,
	});
}

/**
 * 按项目过滤的资源。
 *
 * 与仓储层的 `listResourcesByProject` 保持同一口径：以资源的 `projectIds`
 * 为归属依据。
 */
export function useLearningResourcesByProject(projectId: string | undefined) {
	return useQuery({
		queryKey: learningKeys.resources,
		queryFn: learningApi.listResources,
		select: (resources) =>
			resources.filter((resource) => resource.projectIds.includes(projectId ?? '')),
		enabled: Boolean(projectId),
		staleTime: LOCAL_STALE_TIME,
	});
}

/** 按项目过滤的任务。 */
export function useLearningTasksByProject(projectId: string | undefined) {
	return useQuery({
		queryKey: learningKeys.tasks,
		queryFn: learningApi.listTasks,
		select: (tasks) => tasks.filter((task) => task.projectId === projectId),
		enabled: Boolean(projectId),
		staleTime: LOCAL_STALE_TIME,
	});
}

/** 按项目过滤的评估记录。 */
export function useLearningAssessmentsByProject(projectId: string | undefined) {
	return useQuery({
		queryKey: learningKeys.assessments,
		queryFn: learningApi.listAssessments,
		select: (assessments) =>
			assessments.filter((assessment) => assessment.projectId === projectId),
		enabled: Boolean(projectId),
		staleTime: LOCAL_STALE_TIME,
	});
}

/** 按项目过滤的知识节点。归属以项目自己的知识节点清单为准。 */
export function useLearningKnowledgeNodesByProject(projectId: string | undefined) {
	return useQuery({
		queryKey: learningKeys.knowledgeNodesByProject(projectId ?? ''),
		queryFn: () => learningApi.listKnowledgeNodesByProject(projectId as string),
		enabled: Boolean(projectId),
		staleTime: LOCAL_STALE_TIME,
	});
}

/**
 * 支撑某个资源的知识节点。
 *
 * 资源详情页用它回答「这份资料支撑了哪些知识点」。
 */
export function useLearningKnowledgeNodesByResource(resourceId: string | undefined) {
	return useQuery({
		queryKey: learningKeys.knowledgeNodesByResource(resourceId ?? ''),
		queryFn: () => learningApi.listKnowledgeNodesByResource(resourceId as string),
		enabled: Boolean(resourceId),
		staleTime: LOCAL_STALE_TIME,
	});
}

/** 按项目过滤的活动记录（时间倒序）。 */
export function useLearningActivitiesByProject(projectId: string | undefined) {
	return useQuery({
		queryKey: learningKeys.activities,
		queryFn: learningApi.listActivities,
		select: (activities) =>
			activities.filter((activity) => activity.projectId === projectId),
		enabled: Boolean(projectId),
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useLearningResources() {
	return useQuery({
		queryKey: learningKeys.resources,
		queryFn: learningApi.listResources,
		staleTime: LOCAL_STALE_TIME,
	});
}

/** 单个资源。资源详情页用它在找不到时给出明确的空状态。 */
export function useLearningResource(resourceId: string | undefined) {
	return useQuery({
		queryKey: learningKeys.resource(resourceId ?? ''),
		queryFn: () => learningApi.getResource(resourceId as string),
		enabled: Boolean(resourceId),
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useLearningChapters() {
	return useQuery({
		queryKey: learningKeys.chapters,
		queryFn: learningApi.listChapters,
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useLearningKnowledgeNodes() {
	return useQuery({
		queryKey: learningKeys.knowledgeNodes,
		queryFn: learningApi.listKnowledgeNodes,
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useLearningTasks() {
	return useQuery({
		queryKey: learningKeys.tasks,
		queryFn: learningApi.listTasks,
		staleTime: LOCAL_STALE_TIME,
	});
}

/** 未完成任务；工作台的待办区与任务页的待处理筛选共用这一份数据。 */
export function usePendingLearningTasks() {
	return useQuery({
		queryKey: learningKeys.tasks,
		queryFn: learningApi.listTasks,
		select: (tasks) => tasks.filter((task) => task.status !== 'done'),
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useLearningAssessments() {
	return useQuery({
		queryKey: learningKeys.assessments,
		queryFn: learningApi.listAssessments,
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useLearningActivities() {
	return useQuery({
		queryKey: learningKeys.activities,
		queryFn: learningApi.listActivities,
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useMentorSessions() {
	return useQuery({
		queryKey: learningKeys.mentorSessions,
		queryFn: learningApi.listMentorSessions,
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useLearningExperiments() {
	return useQuery({
		queryKey: learningKeys.experiments,
		queryFn: learningApi.listExperiments,
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useStudyPlan() {
	return useQuery({
		queryKey: learningKeys.studyPlan,
		queryFn: learningApi.getStudyPlan,
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useLearnerProfile() {
	return useQuery({
		queryKey: learningKeys.profile,
		queryFn: learningApi.getLearnerProfile,
		staleTime: LOCAL_STALE_TIME,
	});
}

/**
 * 完成任务。
 *
 * 写入后让任务、活动与项目三个查询同时失效，这样工作台与任务页读到的
 * 都是同一份新状态，计数不会互相矛盾。
 */
export function useCompleteLearningTask() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: (taskId: string) => learningApi.completeTask(taskId),
		onSuccess: (task: LearningTask | undefined) => {
			if (!task) {
				return;
			}
			void queryClient.invalidateQueries({ queryKey: learningKeys.tasks });
			void queryClient.invalidateQueries({ queryKey: learningKeys.activities });
			void queryClient.invalidateQueries({ queryKey: learningKeys.projects });
		},
	});
}

/**
 * 修改任务状态。
 *
 * 失效范围与完成任务一致：任务、活动、项目三处计数都要跟着变。
 */
export function useSetLearningTaskStatus() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: ({ taskId, status }: { taskId: string; status: TaskStatus }) =>
			learningApi.setTaskStatus(taskId, status),
		onSuccess: (task: LearningTask | undefined) => {
			if (!task) {
				return;
			}
			void queryClient.invalidateQueries({ queryKey: learningKeys.tasks });
			void queryClient.invalidateQueries({ queryKey: learningKeys.activities });
			void queryClient.invalidateQueries({ queryKey: learningKeys.projects });
		},
	});
}

/**
 * 创建学习项目。
 *
 * 项目列表与工作台读的是同一个查询键，失效后两处同时更新。
 */
export function useCreateLearningProject() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: (draft: ProjectDraft) => learningApi.createProject(draft),
		onSuccess: () => {
			void queryClient.invalidateQueries({ queryKey: learningKeys.projects });
		},
	});
}

/**
 * 更新学习项目。
 *
 * `learningKeys.projects` 是项目详情查询键的前缀，失效它会同时刷新
 * 列表页与详情页。
 */
export function useUpdateLearningProject() {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: ({
			projectId,
			patch,
		}: {
			projectId: string;
			patch: Partial<
				Pick<LearningProject, 'name' | 'subject' | 'goal' | 'description' | 'status'>
			>;
		}) => learningApi.updateProject(projectId, patch),
		onSuccess: (project: LearningProject | undefined) => {
			if (!project) {
				return;
			}
			void queryClient.invalidateQueries({ queryKey: learningKeys.projects });
		},
	});
}
