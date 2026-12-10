/**
 * 学习数据的读取入口。
 *
 * 页面与产品组件只通过这里的 hook 取数，不直接 import `@/api/domain`，
 * 更不能 import `@/mock`。将来接入真实后端时，只需要替换仓储层的实现，
 * 页面代码保持不变。
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';

import * as learningApi from '@/api/domain/learning';
import type {
	DataDomain,
	DomainAvailability,
	ProjectDraft,
	ProjectPatch,
} from '@/api/domain/learning';
import { useSession } from '@/auth/session';
import type {
	AssessmentDraft,
	AssessmentPatch,
	PlanQueryOptions,
	ChapterDraft,
	ChapterPatch,
	KnowledgeNodeDraft,
	KnowledgeNodePatch,
	LearningProject,
	LearningTask,
	MentorAnswerScope,
	MentorTeachingApproach,
	Resource,
	ResourceDraft,
	ResourcePatch,
	TaskDraft,
	TaskPatch,
	TaskStatus,
} from '@/domain/learning';
import { mergeResourceSelection } from '@/domain/mentor-sources';

/**
 * 查询键集中在这里，失效（invalidate）时不会漏改。
 *
 * **接入后端的领域必须把用户维度写进键里**（BF 5.7.2，本组修正）：
 *
 * - 列表键 `['learning', 'projects', <userId>]`
 * - 详情键 `['learning', 'projects', <userId>, <projectId>]`
 *
 * 用户维度段放在**公共前缀之后、项目 id 之前**，因此列表键仍然是详情键的
 * **前缀**——多处 `invalidateQueries` 依赖这个不变式，才能一次刷新列表与详情。
 *
 * 取值来源按身份模式：`session` 模式取服务端签发的账号标识，`header` 模式取
 * 本地开发身份（见 `@/auth/session`）。**绝不**取客户端手写的自由文本。
 *
 * 未确认身份时把键片段置空并让查询 `enabled: false`——键存在但不会发请求。
 */
export const UNCONFIRMED_IDENTITY = '';

export const learningKeys = {
	projects: (userId: string) => ['learning', 'projects', userId] as const,
	project: (userId: string, projectId: string) =>
		['learning', 'projects', userId, projectId] as const,
	resources: (userId: string) => ['learning', 'resources', userId] as const,
	resource: (userId: string, resourceId: string) =>
		['learning', 'resources', userId, resourceId] as const,
	resourcesByProject: (userId: string, projectId: string) =>
		['learning', 'resources', userId, 'project', projectId] as const,
	webPreviews: (userId: string, projectId: string) =>
		['learning', 'web-previews', userId, 'project', projectId] as const,
	webPreview: (userId: string, candidateId: string) =>
		['learning', 'web-previews', userId, 'candidate', candidateId] as const,
	chapters: (userId: string) => ['learning', 'chapters', userId] as const,
	chapter: (userId: string, chapterId: string) =>
		['learning', 'chapters', userId, chapterId] as const,
	chaptersByProject: (userId: string, projectId: string) =>
		['learning', 'chapters', userId, 'project', projectId] as const,
	knowledgeNodes: (userId: string) => ['learning', 'knowledge-nodes', userId] as const,
	knowledgeNode: (userId: string, nodeId: string) =>
		['learning', 'knowledge-nodes', userId, nodeId] as const,
	knowledgeNodesByProject: (userId: string, projectId: string) =>
		['learning', 'knowledge-nodes', userId, 'project', projectId] as const,
	knowledgeNodesByResource: (userId: string, resourceId: string) =>
		['learning', 'knowledge-nodes', userId, 'resource', resourceId] as const,
	tasks: (userId: string) => ['learning', 'tasks', userId] as const,
	tasksByProject: (userId: string, projectId: string) =>
		['learning', 'tasks', userId, 'project', projectId] as const,
	assessments: (userId: string) => ['learning', 'assessments', userId] as const,
	assessmentsByProject: (userId: string, projectId: string) =>
		['learning', 'assessments', userId, 'project', projectId] as const,
	assessment: (userId: string, assessmentId: string) =>
		['learning', 'assessments', userId, assessmentId] as const,
	assessmentResult: (userId: string, assessmentId: string) =>
		['learning', 'assessments', userId, assessmentId, 'result'] as const,
	/** 活动的公共前缀：失效与身份隔离都按它。 */
	activities: (userId: string) => ['learning', 'activities', userId] as const,
	/** 跨项目活动流。**limit 进入键**：工作台取 20 条、项目列表取 100 条，
	 *  共用键会让先挂载的页面决定另一页的缓存长度。 */
	activitiesFeed: (userId: string, limit: number) =>
		['learning', 'activities', userId, 'limit', limit] as const,
	activitiesByProject: (userId: string, projectId: string, limit: number) =>
		['learning', 'activities', userId, 'project', projectId, 'limit', limit] as const,
	/** 导师会话的公共前缀：失效与身份隔离都按它。 */
	mentorSessions: (userId: string) => ['learning', 'mentor-sessions', userId] as const,
	learningBook: (userId: string, projectId = '') =>
		['learning', 'learning-book', userId, 'project', projectId] as const,
	mentorSession: (userId: string, sessionId: string) =>
		['learning', 'mentor-sessions', userId, sessionId] as const,
	mentorMessages: (userId: string, sessionId: string) =>
		['learning', 'mentor-sessions', userId, sessionId, 'messages'] as const,
	mentorCredential: (userId: string) => ['learning', 'mentor-credential', userId] as const,
	questionBank: (userId: string, projectId: string, nodeId = '') =>
		['learning', 'question-bank', userId, 'project', projectId, 'node', nodeId] as const,
	questionBankItem: (userId: string, itemId: string) =>
		['learning', 'question-bank', userId, 'item', itemId] as const,
	experiments: ['learning', 'experiments'] as const,
	/** 学习计划的公共前缀：失效与身份隔离都按它。 */
	studyPlan: (userId: string) => ['learning', 'study-plan', userId] as const,
	/** 区间查询键：区间与"今天"都进入键，不同视图不会共用缓存。 */
	plan: (userId: string, from: string, to: string, today: string) =>
		['learning', 'study-plan', userId, from, to, today] as const,
	profile: ['learning', 'profile'] as const,
};

/** 全部学习查询的公共前缀：身份变化时按它统一失效。 */
export const LEARNING_KEY_PREFIX = ['learning'] as const;

/** 演示数据在会话内不会自行变化，因此缓存不失效。 */
const LOCAL_STALE_TIME = Number.POSITIVE_INFINITY;

/**
 * `projects` 域的数据是否来自真实后端。
 *
 * 可用性在模块加载时解析并冻结（与 `useDomainAvailability` 同一口径）：
 *
 * - `mock`：演示数据，**与身份无关**，不需要登录即可取数；
 * - `api`：真实后端，必须有服务端确认的身份；身份未确认时查询被 `enabled` 挡住，
 *   **不**会退回去读演示数据；
 * - `not-implemented`：配置要求走真实后端但该领域没有接口，取数会显式抛错
 *   （`ApiNotImplementedError`），页面如实说"尚未接入后端"——同样不回落 mock。
 */
const PROJECTS_AVAILABILITY: DomainAvailability = learningApi.domainAvailability.projects;

/** 只有后端支撑的领域才需要身份。 */
const PROJECTS_NEEDS_IDENTITY = PROJECTS_AVAILABILITY === 'api';

/** `resources` 域的可用性，口径与 projects 相同。 */
const RESOURCES_AVAILABILITY: DomainAvailability = learningApi.domainAvailability.resources;

/** 资源接入后端后，查询需要服务端确认的身份。 */
const RESOURCES_NEEDS_IDENTITY = RESOURCES_AVAILABILITY === 'api';

/** `studyPlan` 域的可用性，口径与其它领域相同。 */
const STUDY_PLAN_AVAILABILITY: DomainAvailability = learningApi.domainAvailability.studyPlan;

/** 学习计划接入后端后，查询需要服务端确认的身份。 */
const STUDY_PLAN_NEEDS_IDENTITY = STUDY_PLAN_AVAILABILITY === 'api';

/** `activities` 域的可用性，口径与其它领域相同。 */
const ACTIVITIES_AVAILABILITY: DomainAvailability = learningApi.domainAvailability.activities;

/** 活动接入后端后，查询需要服务端确认的身份。 */
const ACTIVITIES_NEEDS_IDENTITY = ACTIVITIES_AVAILABILITY === 'api';

/** 与后端默认值一致：不传 limit 时取 20 条。 */
const DEFAULT_ACTIVITY_LIMIT = 20;

/** `assessments` 域的可用性，口径与其它领域相同。 */
const ASSESSMENTS_AVAILABILITY: DomainAvailability = learningApi.domainAvailability.assessments;

/** 评估接入后端后，查询需要服务端确认的身份。 */
const ASSESSMENTS_NEEDS_IDENTITY = ASSESSMENTS_AVAILABILITY === 'api';

/** `knowledge` 域的可用性，口径与 projects / resources / tasks 相同。 */
const KNOWLEDGE_AVAILABILITY: DomainAvailability = learningApi.domainAvailability.knowledge;

/** 知识结构接入后端后，查询需要服务端确认的身份。 */
const KNOWLEDGE_NEEDS_IDENTITY = KNOWLEDGE_AVAILABILITY === 'api';

/** `tasks` 域的可用性，口径与 projects / resources 相同。 */
const TASKS_AVAILABILITY: DomainAvailability = learningApi.domainAvailability.tasks;

/** 任务接入后端后，查询需要服务端确认的身份。 */
const TASKS_NEEDS_IDENTITY = TASKS_AVAILABILITY === 'api';

/**
 * 查询键里的用户维度。
 *
 * 演示数据与用户无关，固定用占位维度，避免身份变化引起无意义的重新取数；
 * 真实后端则必须用服务端签发的账号标识（未确认时占位并由 `enabled` 挡住）。
 */
function identityDimension(userId: string | null, needsIdentity: boolean): string {
	if (!needsIdentity) {
		return UNCONFIRMED_IDENTITY;
	}
	return userId ?? UNCONFIRMED_IDENTITY;
}

export function useLearningProjects() {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.projects(identityDimension(userId, PROJECTS_NEEDS_IDENTITY)),
		queryFn: learningApi.listProjects,
		enabled: !PROJECTS_NEEDS_IDENTITY || Boolean(userId),
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useLearningProject(projectId: string | undefined) {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.project(
			identityDimension(userId, PROJECTS_NEEDS_IDENTITY),
			projectId ?? '',
		),
		queryFn: () => learningApi.getProject(projectId as string),
		enabled: Boolean(projectId) && (!PROJECTS_NEEDS_IDENTITY || Boolean(userId)),
		staleTime: LOCAL_STALE_TIME,
	});
}

/**
 * 按项目过滤的资源。
 *
 * 接入后端后由服务端按 `projectId` 过滤（`GET /api/resources?projectId=`），
 * 而不是拉全量再在客户端筛——项目详情页只关心它自己的资源。
 */
export function useLearningResourcesByProject(projectId: string | undefined) {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.resourcesByProject(
			identityDimension(userId, RESOURCES_NEEDS_IDENTITY),
			projectId ?? '',
		),
		queryFn: () => learningApi.listResourcesByProject(projectId as string),
		enabled: Boolean(projectId) && (!RESOURCES_NEEDS_IDENTITY || Boolean(userId)),
		staleTime: LOCAL_STALE_TIME,
	});
}

/** 按项目过滤的任务。接入后端后由服务端按 `projectId` 过滤。 */
export function useLearningTasksByProject(projectId: string | undefined) {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.tasksByProject(
			identityDimension(userId, TASKS_NEEDS_IDENTITY),
			projectId ?? '',
		),
		queryFn: () => learningApi.listTasksByProject(projectId as string),
		enabled: Boolean(projectId) && (!TASKS_NEEDS_IDENTITY || Boolean(userId)),
		staleTime: LOCAL_STALE_TIME,
	});
}

/** 按项目过滤的评估（服务端过滤）。 */
export function useLearningAssessmentsByProject(projectId: string | undefined) {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.assessmentsByProject(
			identityDimension(userId, ASSESSMENTS_NEEDS_IDENTITY),
			projectId ?? '',
		),
		queryFn: () => learningApi.listAssessmentsByProject(projectId as string),
		enabled: Boolean(projectId) && (!ASSESSMENTS_NEEDS_IDENTITY || Boolean(userId)),
		staleTime: LOCAL_STALE_TIME,
	});
}

/** 评估详情（作答视图，不含正确答案）。 */
export function useAssessmentDetail(assessmentId: string | undefined) {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.assessment(
			identityDimension(userId, ASSESSMENTS_NEEDS_IDENTITY),
			assessmentId ?? '',
		),
		queryFn: () => learningApi.getAssessmentDetail(assessmentId as string),
		enabled: Boolean(assessmentId) && (!ASSESSMENTS_NEEDS_IDENTITY || Boolean(userId)),
		staleTime: LOCAL_STALE_TIME,
	});
}

/**
 * 评估结果。`enabled` 用来避免对草稿发注定返回 409 的请求。
 */
export function useAssessmentResult(assessmentId: string | undefined, enabled: boolean) {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.assessmentResult(
			identityDimension(userId, ASSESSMENTS_NEEDS_IDENTITY),
			assessmentId ?? '',
		),
		queryFn: () => learningApi.getAssessmentResult(assessmentId as string),
		enabled: Boolean(assessmentId) && enabled && (!ASSESSMENTS_NEEDS_IDENTITY || Boolean(userId)),
		staleTime: LOCAL_STALE_TIME,
	});
}

/** 按项目过滤的知识节点。归属由节点所属章节的项目决定（服务端过滤）。 */
export function useLearningKnowledgeNodesByProject(projectId: string | undefined) {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.knowledgeNodesByProject(
			identityDimension(userId, KNOWLEDGE_NEEDS_IDENTITY),
			projectId ?? '',
		),
		queryFn: () => learningApi.listKnowledgeNodesByProject(projectId as string),
		enabled: Boolean(projectId) && (!KNOWLEDGE_NEEDS_IDENTITY || Boolean(userId)),
		staleTime: LOCAL_STALE_TIME,
	});
}

/**
 * 支撑某个资源的知识节点。
 *
 * 资源详情页用它回答「这份资料支撑了哪些知识点」。
 */
export function useLearningKnowledgeNodesByResource(resourceId: string | undefined) {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.knowledgeNodesByResource(
			identityDimension(userId, KNOWLEDGE_NEEDS_IDENTITY),
			resourceId ?? '',
		),
		queryFn: () => learningApi.listKnowledgeNodesByResource(resourceId as string),
		enabled: Boolean(resourceId) && (!KNOWLEDGE_NEEDS_IDENTITY || Boolean(userId)),
		staleTime: LOCAL_STALE_TIME,
	});
}

/** 按项目过滤的活动记录（服务端过滤，时间倒序）。 */
export function useLearningActivitiesByProject(projectId: string | undefined, limit?: number) {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.activitiesByProject(
			identityDimension(userId, ACTIVITIES_NEEDS_IDENTITY),
			projectId ?? '',
			limit ?? DEFAULT_ACTIVITY_LIMIT,
		),
		queryFn: () => learningApi.listActivitiesByProject(projectId as string, limit),
		enabled: Boolean(projectId) && (!ACTIVITIES_NEEDS_IDENTITY || Boolean(userId)),
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useLearningResources() {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.resources(identityDimension(userId, RESOURCES_NEEDS_IDENTITY)),
		queryFn: () => learningApi.listResources(),
		enabled: !RESOURCES_NEEDS_IDENTITY || Boolean(userId),
		staleTime: LOCAL_STALE_TIME,
	});
}

/** 单个资源。资源详情页用它在找不到时给出明确的空状态。 */
export function useLearningResource(resourceId: string | undefined) {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.resource(
			identityDimension(userId, RESOURCES_NEEDS_IDENTITY),
			resourceId ?? '',
		),
		queryFn: () => learningApi.getResource(resourceId as string),
		enabled: Boolean(resourceId) && (!RESOURCES_NEEDS_IDENTITY || Boolean(userId)),
		staleTime: LOCAL_STALE_TIME,
	});
}

/* ------------------------------ 资源写操作 ------------------------------ */

/**
 * 创建资源。
 *
 * 成功后会失效资源键与项目键：项目的 `resourceIds` 是由关联表派生的，
 * 新资源一旦挂在项目下，项目详情页也要跟着刷新。
 */
export function useCreateResource() {
	return useResourceCreation((draft: ResourceDraft) => learningApi.createResource(draft));
}

export function useImportResource() {
	return useResourceCreation(({ file, projectId }: { file: File; projectId?: string }) =>
		learningApi.importResourceFile(file, projectId),
	);
}

function useResourceCreation<T>(mutationFn: (input: T) => Promise<Resource>) {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn,
		onSuccess: () => {
			const dimension = identityDimension(userId, RESOURCES_NEEDS_IDENTITY);
			void queryClient.invalidateQueries({
				queryKey: learningKeys.resources(dimension),
			});
			void queryClient.invalidateQueries({
				queryKey: learningKeys.projects(identityDimension(userId, PROJECTS_NEEDS_IDENTITY)),
			});
			invalidateActivities(queryClient, userId);
		},
	});
}

/** 更新资源；`projectIds` 提供即全量替换关联。 */
export function useUpdateResource() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: ({ resourceId, patch }: { resourceId: string; patch: ResourcePatch }) =>
			learningApi.updateResource(resourceId, patch),
		onSuccess: () => {
			const dimension = identityDimension(userId, RESOURCES_NEEDS_IDENTITY);
			void queryClient.invalidateQueries({
				queryKey: learningKeys.resources(dimension),
			});
			void queryClient.invalidateQueries({
				queryKey: learningKeys.projects(identityDimension(userId, PROJECTS_NEEDS_IDENTITY)),
			});
			invalidateActivities(queryClient, userId);
		},
	});
}

/** 硬删除资源及其项目关联。 */
export function useDeleteResource() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (resourceId: string) => learningApi.deleteResource(resourceId),
		onSuccess: () => {
			const dimension = identityDimension(userId, RESOURCES_NEEDS_IDENTITY);
			void queryClient.invalidateQueries({
				queryKey: learningKeys.resources(dimension),
			});
			void queryClient.invalidateQueries({
				queryKey: learningKeys.projects(identityDimension(userId, PROJECTS_NEEDS_IDENTITY)),
			});
			// 删除资源会断开知识节点对它的引用，资源详情的「关联知识点」要重新取。
			void queryClient.invalidateQueries({
				queryKey: learningKeys.knowledgeNodes(identityDimension(userId, KNOWLEDGE_NEEDS_IDENTITY)),
			});
			invalidateActivities(queryClient, userId);
		},
	});
}

/* ------------------------------ 网页预览 ------------------------------ */

export function useWebPreviews(projectId: string | undefined, enabled: boolean) {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.webPreviews(
			identityDimension(userId, RESOURCES_NEEDS_IDENTITY),
			projectId ?? '',
		),
		queryFn: () => learningApi.listWebPreviews(projectId),
		enabled: enabled && (!RESOURCES_NEEDS_IDENTITY || Boolean(userId)),
		staleTime: 0,
	});
}

export function useWebPreview(candidateId: string | undefined, enabled: boolean) {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.webPreview(
			identityDimension(userId, RESOURCES_NEEDS_IDENTITY),
			candidateId ?? '',
		),
		queryFn: () => learningApi.getWebPreview(candidateId as string),
		enabled: Boolean(candidateId) && enabled && (!RESOURCES_NEEDS_IDENTITY || Boolean(userId)),
		staleTime: 0,
	});
}

export function useCreateWebPreview() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (input: { url: string; projectId?: string }) =>
			learningApi.createWebPreview(input),
		onSuccess: () => {
			void queryClient.invalidateQueries({
				queryKey: ['learning', 'web-previews', identityDimension(userId, RESOURCES_NEEDS_IDENTITY)],
			});
		},
	});
}

export function useCancelWebPreview() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (candidateId: string) => learningApi.cancelWebPreview(candidateId),
		onSuccess: () => {
			void queryClient.invalidateQueries({
				queryKey: ['learning', 'web-previews', identityDimension(userId, RESOURCES_NEEDS_IDENTITY)],
			});
		},
	});
}

export function useConfirmWebPreview() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (candidateId: string) => learningApi.confirmWebPreview(candidateId),
		onSuccess: () => {
			const dimension = identityDimension(userId, RESOURCES_NEEDS_IDENTITY);
			void queryClient.invalidateQueries({ queryKey: learningKeys.resources(dimension) });
			void queryClient.invalidateQueries({
				queryKey: learningKeys.projects(identityDimension(userId, PROJECTS_NEEDS_IDENTITY)),
			});
			void queryClient.invalidateQueries({
				queryKey: ['learning', 'web-previews', dimension],
			});
			invalidateActivities(queryClient, userId);
		},
	});
}

/**
 * 知识章节。
 *
 * 传入 `projectId` 时由服务端按项目过滤（项目知识结构页签用），不传则
 * 返回当前账号的全部章节（全局知识结构页用）。
 */
export function useLearningChapters(options: { projectId?: string } = {}) {
	const userId = useSession();
	const dimension = identityDimension(userId, KNOWLEDGE_NEEDS_IDENTITY);
	const projectId = options.projectId;
	return useQuery({
		queryKey: projectId
			? learningKeys.chaptersByProject(dimension, projectId)
			: learningKeys.chapters(dimension),
		queryFn: () => learningApi.listChapters(projectId ? { projectId } : {}),
		enabled: !KNOWLEDGE_NEEDS_IDENTITY || Boolean(userId),
		staleTime: LOCAL_STALE_TIME,
	});
}

/**
 * 知识节点。
 *
 * 传入 `projectId` 时由服务端按项目过滤（项目知识结构页签用），不传则
 * 返回当前账号的全部节点（全局知识结构页用）。
 */
export function useLearningKnowledgeNodes(options: { projectId?: string; enabled?: boolean } = {}) {
	const userId = useSession();
	const dimension = identityDimension(userId, KNOWLEDGE_NEEDS_IDENTITY);
	const projectId = options.projectId;
	return useQuery({
		queryKey: projectId
			? learningKeys.knowledgeNodesByProject(dimension, projectId)
			: learningKeys.knowledgeNodes(dimension),
		queryFn: () =>
			projectId
				? learningApi.listKnowledgeNodesByProject(projectId)
				: learningApi.listKnowledgeNodes(),
		enabled: options.enabled !== false && (!KNOWLEDGE_NEEDS_IDENTITY || Boolean(userId)),
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useLearningTasks() {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.tasks(identityDimension(userId, TASKS_NEEDS_IDENTITY)),
		queryFn: () => learningApi.listTasks(),
		enabled: !TASKS_NEEDS_IDENTITY || Boolean(userId),
		staleTime: LOCAL_STALE_TIME,
	});
}

/** 未完成任务；工作台的待办区与任务页的待处理筛选共用这一份数据。 */
export function usePendingLearningTasks() {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.tasks(identityDimension(userId, TASKS_NEEDS_IDENTITY)),
		queryFn: () => learningApi.listTasks(),
		select: (tasks) => tasks.filter((task) => task.status !== 'done'),
		enabled: !TASKS_NEEDS_IDENTITY || Boolean(userId),
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useLearningAssessments() {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.assessments(identityDimension(userId, ASSESSMENTS_NEEDS_IDENTITY)),
		queryFn: () => learningApi.listAssessments(),
		enabled: !ASSESSMENTS_NEEDS_IDENTITY || Boolean(userId),
		staleTime: LOCAL_STALE_TIME,
	});
}

/**
 * 当前账号的活动（跨项目，按发生时间倒序）。
 *
 * `limit` 用于只需要"最近几条"的位置（工作台取 6、项目卡片需要更多项目各取一条）。
 */
export function useLearningActivities(options: { limit?: number } = {}) {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.activitiesFeed(
			identityDimension(userId, ACTIVITIES_NEEDS_IDENTITY),
			options.limit ?? DEFAULT_ACTIVITY_LIMIT,
		),
		queryFn: () => learningApi.listActivities({ limit: options.limit }),
		enabled: !ACTIVITIES_NEEDS_IDENTITY || Boolean(userId),
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useMentorSessions(
	options: {
		projectId?: string;
		limit?: number;
		enabled?: boolean;
		status?: 'active' | 'archived';
	} = {},
) {
	const userId = useSession();
	return useQuery({
		queryKey: [
			...learningKeys.mentorSessions(identityDimension(userId, true)),
			'list',
			options.projectId ?? '',
			options.limit ?? 20,
			options.status ?? 'active',
		] as const,
		queryFn: () => learningApi.listMentorSessions(options),
		enabled: Boolean(userId) && (options.enabled ?? true),
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useMentorSession(sessionId: string | undefined) {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.mentorSession(identityDimension(userId, true), sessionId ?? ''),
		queryFn: () => learningApi.getMentorSession(sessionId as string),
		enabled: Boolean(userId && sessionId),
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useMentorMessages(sessionId: string | undefined) {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.mentorMessages(identityDimension(userId, true), sessionId ?? ''),
		queryFn: () => learningApi.listMentorMessages(sessionId as string),
		enabled: Boolean(userId && sessionId),
		// A refreshed page can land on a run that is still streaming. Poll until
		// the persisted status leaves streaming, without pretending it is idle.
		refetchInterval: (query) => (query.state.data?.running ? 2000 : false),
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useMentorMessagesPage() {
	return useMutation({
		mutationFn: ({ sessionId, before }: { sessionId: string; before: string }) =>
			learningApi.listMentorMessages(sessionId, { before }),
	});
}

/**
 * 替换会话选中的资料。
 *
 * 选中项直接影响导师下一轮能读到什么，所以成功后同时更新会话详情与列表，
 * 不让界面在"刚改完"和"刷新后"显示不同的资料。
 */
export function useSetMentorSessionResources() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: ({ sessionId, resourceIds }: { sessionId: string; resourceIds: string[] }) =>
			learningApi.setMentorSessionResources(sessionId, resourceIds),
		onSuccess: (session) => {
			const identity = identityDimension(userId, true);
			queryClient.setQueryData(learningKeys.mentorSession(identity, session.id), session);
			void queryClient.invalidateQueries({
				queryKey: learningKeys.mentorSessions(identity),
			});
		},
	});
}

/**
 * 从资源详情进入导师：复用该项目最近的会话，把这份资料加入选中项。
 *
 * 不新建会话是刻意的——同一项目的资料讨论应该落在同一个上下文里；
 * 只有项目还没有会话时才创建。
 */
export function useAskMentorAboutResource() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: async ({ projectId, resourceId }: { projectId: string; resourceId: string }) => {
			const sessions = await learningApi.listMentorSessions({
				projectId,
				limit: 1,
			});
			const session = sessions[0] ?? (await learningApi.createMentorSession(projectId));
			// 旧选择里可能有已删除或已解除关联的资料；它们会让后端拒绝整次更新，
			// 所以先按项目当前可选的资料过滤，再加入这份资料。
			const selectable = await learningApi.listResourcesByProject(projectId);
			const resourceIds = mergeResourceSelection(
				session.selectedResourceIds,
				selectable.map((resource) => resource.id),
				resourceId,
			);
			return learningApi.setMentorSessionResources(session.id, resourceIds);
		},
		onSuccess: (session) => {
			const identity = identityDimension(userId, true);
			queryClient.setQueryData(learningKeys.mentorSession(identity, session.id), session);
			void queryClient.invalidateQueries({
				queryKey: learningKeys.mentorSessions(identity),
			});
		},
	});
}

/**
 * 展开引用时读取的那一段原文；只有用户真的打开引用才请求。
 *
 * 缓存键带账号与项目：引用只在一个会话项目里有意义，换账号或换项目后
 * 不能复用上一份原文，否则会显示不属于当前上下文的段落。
 */
export function useResourceSegment(
	resourceId: string | undefined,
	paragraphId: string | undefined,
	projectId: string | undefined,
	options: { enabled?: boolean } = {},
) {
	const userId = useSession();
	return useQuery({
		queryKey: [
			...learningKeys.resource(
				identityDimension(userId, RESOURCES_NEEDS_IDENTITY),
				resourceId ?? '',
			),
			'segment',
			projectId ?? '',
			paragraphId ?? '',
		] as const,
		queryFn: () =>
			learningApi.getResourceSegment(
				resourceId as string,
				paragraphId as string,
				projectId as string,
			),
		enabled:
			(options.enabled ?? true) &&
			Boolean(resourceId && paragraphId && projectId) &&
			(!RESOURCES_NEEDS_IDENTITY || Boolean(userId)),
		// 原文可能被重新导入，展开时以服务端当前字节为准。
		staleTime: 0,
		retry: false,
	});
}

export function useResourceText(resourceId: string | undefined, projectId: string | undefined) {
	const userId = useSession();
	return useQuery({
		queryKey: [
			...learningKeys.resource(
				identityDimension(userId, RESOURCES_NEEDS_IDENTITY),
				resourceId ?? '',
			),
			'text',
			projectId ?? '',
		] as const,
		queryFn: () => learningApi.getResourceText(resourceId as string, projectId as string),
		enabled: Boolean(resourceId && projectId) && (!RESOURCES_NEEDS_IDENTITY || Boolean(userId)),
		staleTime: LOCAL_STALE_TIME,
		retry: false,
	});
}

export function useStartQuickPractice() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: ({
			resourceId,
			projectId,
			clientRequestId,
		}: {
			resourceId: string;
			projectId: string;
			clientRequestId: string;
		}) => learningApi.startQuickPractice(resourceId, projectId, clientRequestId),
		onSuccess: () => {
			void queryClient.invalidateQueries({
				queryKey: learningKeys.assessments(
					identityDimension(userId, ASSESSMENTS_NEEDS_IDENTITY),
				),
			});
		},
	});
}

export function useGenerateMentorExerciseDraft() {
	return useMutation({
		mutationFn: (sessionId: string) => learningApi.generateMentorExerciseDraft(sessionId),
	});
}

/** 确认会真正创建评估；成功后失效评估列表与导师消息，避免界面显示旧状态。 */
export function useConfirmMentorExerciseDraft() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (draftId: string) => learningApi.confirmMentorExerciseDraft(draftId),
		onSuccess: () => {
			const identity = identityDimension(userId, ASSESSMENTS_NEEDS_IDENTITY);
			void queryClient.invalidateQueries({
				queryKey: learningKeys.assessments(identity),
			});
		},
	});
}

export function useQuestionBankItems(projectId: string | undefined, nodeId?: string) {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.questionBank(
			identityDimension(userId, ASSESSMENTS_NEEDS_IDENTITY),
			projectId ?? '',
			nodeId ?? '',
		),
		queryFn: () => learningApi.listQuestionBankItems(projectId, nodeId),
		enabled: !ASSESSMENTS_NEEDS_IDENTITY || Boolean(userId),
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useQuestionBankItem(itemId: string | undefined) {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.questionBankItem(
			identityDimension(userId, ASSESSMENTS_NEEDS_IDENTITY),
			itemId ?? '',
		),
		queryFn: () => learningApi.getQuestionBankItem(itemId as string),
		enabled: Boolean(itemId) && (!ASSESSMENTS_NEEDS_IDENTITY || Boolean(userId)),
		staleTime: LOCAL_STALE_TIME,
	});
}

function invalidateQuestionBank(
	queryClient: ReturnType<typeof useQueryClient>,
	userId: string | null,
): void {
	const identity = identityDimension(userId, ASSESSMENTS_NEEDS_IDENTITY);
	void queryClient.invalidateQueries({
		queryKey: ['learning', 'question-bank', identity],
	});
	void queryClient.invalidateQueries({
		queryKey: learningKeys.studyPlan(identity),
	});
}

export function usePreviewQuestionBankImport() {
	return useMutation({
		mutationFn: ({ projectId, file }: { projectId: string; file: Blob }) =>
			learningApi.previewQuestionBankImport(projectId, file),
	});
}

export function useConfirmQuestionBankImport() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: ({ projectId, file }: { projectId: string; file: Blob }) =>
			learningApi.confirmQuestionBankImport(projectId, file),
		onSuccess: () => invalidateQuestionBank(queryClient, userId),
	});
}

export function useSetQuestionBankItemNodes(itemId: string) {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (knowledgeNodeIds: string[]) =>
			learningApi.setQuestionBankItemNodes(itemId, knowledgeNodeIds),
		onSuccess: () => {
			void queryClient.invalidateQueries({
				queryKey: learningKeys.questionBankItem(
					identityDimension(userId, ASSESSMENTS_NEEDS_IDENTITY),
					itemId,
				),
			});
			invalidateQuestionBank(queryClient, userId);
		},
	});
}

export function useCollectQuestion() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: ({ assessmentId, questionId }: { assessmentId: string; questionId: string }) =>
			learningApi.collectQuestion(assessmentId, questionId),
		onSuccess: () => invalidateQuestionBank(queryClient, userId),
	});
}

export function usePracticeAttempt(itemId: string) {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (selectedIndex: number) => learningApi.submitPracticeAttempt(itemId, selectedIndex),
		onSuccess: () => {
			void queryClient.invalidateQueries({
				queryKey: learningKeys.questionBankItem(
					identityDimension(userId, ASSESSMENTS_NEEDS_IDENTITY),
					itemId,
				),
			});
			invalidateQuestionBank(queryClient, userId);
		},
	});
}

export function useAddReviewItem() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: ({ bankItemId, plannedDate }: { bankItemId: string; plannedDate?: string }) =>
			learningApi.addReviewItem(bankItemId, plannedDate),
		onSuccess: () => invalidateQuestionBank(queryClient, userId),
	});
}

export function useRescheduleReviewItem() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: ({ reviewId, plannedDate }: { reviewId: string; plannedDate: string }) =>
			learningApi.rescheduleReviewItem(reviewId, plannedDate),
		onSuccess: () => invalidateQuestionBank(queryClient, userId),
	});
}

function invalidateMentorSessions(
	queryClient: ReturnType<typeof useQueryClient>,
	userId: string | null,
): void {
	void queryClient.invalidateQueries({
		queryKey: learningKeys.mentorSessions(identityDimension(userId, true)),
	});
}

export function useArchiveMentorSession() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (sessionId: string) => learningApi.archiveMentorSession(sessionId),
		onSuccess: () => invalidateMentorSessions(queryClient, userId),
	});
}

export function useRestoreMentorSession() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (sessionId: string) => learningApi.restoreMentorSession(sessionId),
		onSuccess: () => invalidateMentorSessions(queryClient, userId),
	});
}

export function useDeleteMentorSession() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (sessionId: string) => learningApi.deleteMentorSession(sessionId),
		onSuccess: (_value, sessionId) => {
			const identity = identityDimension(userId, true);
			void queryClient.invalidateQueries({
				queryKey: learningKeys.mentorSessions(identity),
			});
			queryClient.removeQueries({
				queryKey: learningKeys.mentorSession(identity, sessionId),
			});
			queryClient.removeQueries({
				queryKey: learningKeys.mentorMessages(identity, sessionId),
			});
		},
	});
}

export function useMentorProviders() {
	const userId = useSession();
	return useQuery({
		queryKey: [
			...learningKeys.mentorCredential(identityDimension(userId, true)),
			'providers',
		] as const,
		queryFn: learningApi.listMentorProviders,
		enabled: Boolean(userId),
		// Provider 列表来自当前 Runtime 的能力（真实 AgentScope / Fake / 未安装），
		// 后端重启或切换 Runtime 后会变化，不能沿用无限缓存，否则界面会一直显示旧列表。
		staleTime: 0,
	});
}

export function useMentorModels(provider: string | undefined) {
	const userId = useSession();
	return useQuery({
		queryKey: [
			...learningKeys.mentorCredential(identityDimension(userId, true)),
			'models',
			provider ?? '',
		] as const,
		queryFn: () => learningApi.listMentorModels(provider as string),
		enabled: Boolean(userId && provider),
		// AgentScope 的模型目录随版本发布，本地会话内不会变。
		staleTime: LOCAL_STALE_TIME,
	});
}

export function useMentorCredentials() {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.mentorCredential(identityDimension(userId, true)),
		queryFn: learningApi.listMentorCredentials,
		enabled: Boolean(userId),
		staleTime: LOCAL_STALE_TIME,
	});
}

function invalidateMentorCredentialQueries(
	queryClient: ReturnType<typeof useQueryClient>,
	userId: string | null,
): void {
	// 只失效凭据：切换 active 不应重取会话消息，否则会打断正在进行的流式渲染。
	void queryClient.invalidateQueries({
		queryKey: ['learning', 'mentor-credential', userId ?? ''],
	});
}

export function invalidateMentorQueries(
	queryClient: ReturnType<typeof useQueryClient>,
	userId: string | null,
): void {
	void queryClient.invalidateQueries({
		queryKey: ['learning', 'mentor-sessions', userId ?? ''],
	});
	void queryClient.invalidateQueries({
		queryKey: ['learning', 'mentor-credential', userId ?? ''],
	});
}

export function useCreateMentorSession() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: ({ projectId, title }: { projectId: string; title?: string }) =>
			learningApi.createMentorSession(projectId, title),
		onSuccess: () => invalidateMentorQueries(queryClient, userId),
	});
}

export function useCreateMentorCredential() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: ({
			credential,
			model,
			name,
			parameters,
		}: {
			credential: Record<string, unknown>;
			model: string;
			name?: string;
			parameters?: Record<string, unknown>;
		}) => learningApi.createMentorCredential(credential, model, name, parameters ?? {}),
		onSuccess: () => invalidateMentorCredentialQueries(queryClient, userId),
	});
}

export function useUpdateMentorCredential() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: ({
			credentialId,
			credential,
			model,
			name,
			parameters,
		}: {
			credentialId: string;
			credential: Record<string, unknown>;
			model: string;
			name?: string;
			parameters?: Record<string, unknown>;
		}) =>
			learningApi.updateMentorCredential(credentialId, credential, model, name, parameters ?? {}),
		onSuccess: () => invalidateMentorCredentialQueries(queryClient, userId),
	});
}

export function useActivateMentorCredential() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (credentialId: string) => learningApi.activateMentorCredential(credentialId),
		onSuccess: () => invalidateMentorCredentialQueries(queryClient, userId),
	});
}

export function useTestMentorCredential() {
	return useMutation({
		mutationFn: ({
			credential,
			model,
			parameters,
		}: {
			credential: Record<string, unknown>;
			model: string;
			parameters?: Record<string, unknown>;
		}) => learningApi.testMentorCredential(credential, model, parameters ?? {}),
	});
}

export function useDeleteMentorCredential() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (credentialId: string) => learningApi.deleteMentorCredential(credentialId),
		onSuccess: () => invalidateMentorCredentialQueries(queryClient, userId),
	});
}

type MentorStreamHandler = (event: import('@/domain/learning').MentorStreamEvent) => void;

export function useMentorStream(sessionId: string | undefined, onEvent: MentorStreamHandler) {
	const queryClient = useQueryClient();
	const userId = useSession();
	const [running, setRunning] = useState(false);
	const [runningSessionId, setRunningSessionId] = useState<string | undefined>(undefined);
	const controller = useRef<AbortController | null>(null);
	const runSessionRef = useRef<string | undefined>(undefined);

	const send = useCallback(
		async (
			content: string,
			clientMessageId?: string,
			answerScope: MentorAnswerScope = 'general',
			focus?: import('@/domain/learning').MentorFocus,
			teachingApproach: MentorTeachingApproach = 'auto',
		) => {
			if (!sessionId) {
				return;
			}
			const abort = new AbortController();
			controller.current = abort;
			runSessionRef.current = sessionId;
			setRunning(true);
			setRunningSessionId(sessionId);
			try {
				for await (const event of learningApi.streamMentorMessage(sessionId, content, {
					clientMessageId,
					signal: abort.signal,
					answerScope,
					teachingApproach,
					focus,
				})) {
					onEvent(event);
				}
			} finally {
				setRunning(false);
				controller.current = null;
				void queryClient.invalidateQueries({
					queryKey: learningKeys.mentorMessages(userId ?? '', sessionId),
				});
				invalidateMentorQueries(queryClient, userId);
			}
		},
		[onEvent, queryClient, sessionId, userId],
	);

	const retry = useCallback(
		async (messageId: string) => {
			if (!sessionId) {
				return;
			}
			const abort = new AbortController();
			controller.current = abort;
			runSessionRef.current = sessionId;
			setRunning(true);
			setRunningSessionId(sessionId);
			try {
				for await (const event of learningApi.retryMentorMessage(sessionId, messageId, {
					signal: abort.signal,
				})) {
					onEvent(event);
				}
			} finally {
				setRunning(false);
				setRunningSessionId(undefined);
				runSessionRef.current = undefined;
				controller.current = null;
				void queryClient.invalidateQueries({
					queryKey: learningKeys.mentorMessages(userId ?? '', sessionId),
				});
				invalidateMentorQueries(queryClient, userId);
			}
		},
		[onEvent, queryClient, sessionId, userId],
	);

	const stop = useCallback(async () => {
		// 运行可能属于切换前的会话：停止请求必须发给启动它的那个会话。
		const target = runSessionRef.current ?? sessionId;
		if (!target) {
			return;
		}
		await learningApi.interruptMentorSession(target);
		controller.current?.abort();
	}, [sessionId]);

	return { send, retry, stop, running, runningSessionId };
}

export function useLearningExperiments() {
	return useQuery({
		queryKey: learningKeys.experiments,
		queryFn: learningApi.listExperiments,
		staleTime: LOCAL_STALE_TIME,
	});
}

/**
 * 学习计划：区间内的安排、摘要与未安排候选。
 *
 * `today` 由调用方传本地日期，服务端据此计算"已到日期"。
 */
export function usePlan(options: PlanQueryOptions) {
	const userId = useSession();
	return useQuery({
		queryKey: learningKeys.plan(
			identityDimension(userId, STUDY_PLAN_NEEDS_IDENTITY),
			options.from,
			options.to,
			options.today ?? '',
		),
		queryFn: () => learningApi.listPlan(options),
		enabled: !STUDY_PLAN_NEEDS_IDENTITY || Boolean(userId),
		staleTime: LOCAL_STALE_TIME,
	});
}

/** 计划写操作成功后的失效范围：只有计划本身。 */
function invalidatePlan(
	queryClient: ReturnType<typeof useQueryClient>,
	userId: string | null,
): void {
	void queryClient.invalidateQueries({
		queryKey: learningKeys.studyPlan(identityDimension(userId, STUDY_PLAN_NEEDS_IDENTITY)),
	});
}

/** 安排任务。 */
export function useScheduleTask() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: ({ taskId, plannedDate }: { taskId: string; plannedDate: string }) =>
			learningApi.scheduleTask(taskId, plannedDate),
		onSuccess: () => invalidatePlan(queryClient, userId),
	});
}

/** 移动安排日期。 */
export function useMovePlanEntry() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: ({ entryId, plannedDate }: { entryId: string; plannedDate: string }) =>
			learningApi.movePlanEntry(entryId, plannedDate),
		onSuccess: () => invalidatePlan(queryClient, userId),
	});
}

/** 取消安排；任务保留。 */
export function useUnschedulePlanEntry() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (entryId: string) => learningApi.unschedulePlanEntry(entryId),
		onSuccess: () => invalidatePlan(queryClient, userId),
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
	const userId = useSession();

	return useMutation({
		mutationFn: (taskId: string) => learningApi.completeTask(taskId),
		onSuccess: (task: LearningTask | undefined) => {
			if (!task) {
				return;
			}
			void queryClient.invalidateQueries({
				queryKey: learningKeys.tasks(identityDimension(userId, TASKS_NEEDS_IDENTITY)),
			});
			invalidateActivities(queryClient, userId);
			// 项目键必须与查询侧用同一个身份维度：任务走 api、项目走 mock 时，
			// 两个维度的键并不相同，写死 `userId` 会让项目计数停在旧值。
			void queryClient.invalidateQueries({
				queryKey: learningKeys.projects(identityDimension(userId, PROJECTS_NEEDS_IDENTITY)),
			});
			// 计划条目的完成状态与摘要都读任务侧，任务完成必然改变两者。
			invalidatePlan(queryClient, userId);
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
	const userId = useSession();

	return useMutation({
		mutationFn: ({ taskId, status }: { taskId: string; status: TaskStatus }) =>
			learningApi.setTaskStatus(taskId, status),
		onSuccess: (task: LearningTask | undefined) => {
			if (!task) {
				return;
			}
			void queryClient.invalidateQueries({
				queryKey: learningKeys.tasks(identityDimension(userId, TASKS_NEEDS_IDENTITY)),
			});
			invalidateActivities(queryClient, userId);
			// 项目键必须与查询侧用同一个身份维度：任务走 api、项目走 mock 时，
			// 两个维度的键并不相同，写死 `userId` 会让项目计数停在旧值。
			void queryClient.invalidateQueries({
				queryKey: learningKeys.projects(identityDimension(userId, PROJECTS_NEEDS_IDENTITY)),
			});
			// 计划条目显示的是任务状态；重新打开后它也要回到未完成。
			invalidatePlan(queryClient, userId);
		},
	});
}

/**
 * 让活动流失效。
 *
 * 任何成功的业务写入都可能产生一条活动，因此每个 mutation 的 `onSuccess`
 * 都要调用它；三处展示（工作台 / 项目概览 / 项目卡片）读的是同一份缓存。
 */
function invalidateActivities(
	queryClient: ReturnType<typeof useQueryClient>,
	userId: string | null,
): void {
	void queryClient.invalidateQueries({
		queryKey: learningKeys.activities(identityDimension(userId, ACTIVITIES_NEEDS_IDENTITY)),
	});
}

/* ------------------------------ 评估写操作 ------------------------------ */

/**
 * 评估写操作成功后的失效范围。
 *
 * 评估的变化会同时影响：评估本身、知识点（掌握度与证据由已完成评估派生）、
 * 项目（`assessmentIds` 与证据计数）。
 */
function invalidateAssessmentQueries(
	queryClient: ReturnType<typeof useQueryClient>,
	userId: string | null,
): void {
	invalidateActivities(queryClient, userId);
	void queryClient.invalidateQueries({
		queryKey: learningKeys.assessments(identityDimension(userId, ASSESSMENTS_NEEDS_IDENTITY)),
	});
	void queryClient.invalidateQueries({
		queryKey: learningKeys.knowledgeNodes(identityDimension(userId, KNOWLEDGE_NEEDS_IDENTITY)),
	});
	void queryClient.invalidateQueries({
		queryKey: learningKeys.projects(identityDimension(userId, PROJECTS_NEEDS_IDENTITY)),
	});
}

/** 创建评估（草稿）。 */
export function useCreateAssessment() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (draft: AssessmentDraft) => learningApi.createAssessment(draft),
		onSuccess: () => invalidateAssessmentQueries(queryClient, userId),
	});
}

/** 更新评估（仅草稿）。 */
export function useUpdateAssessment() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: ({ assessmentId, patch }: { assessmentId: string; patch: AssessmentPatch }) =>
			learningApi.updateAssessment(assessmentId, patch),
		onSuccess: () => invalidateAssessmentQueries(queryClient, userId),
	});
}

/** 删除评估及其作答。 */
export function useDeleteAssessment() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (assessmentId: string) => learningApi.deleteAssessment(assessmentId),
		onSuccess: () => invalidateAssessmentQueries(queryClient, userId),
	});
}

/**
 * 提交作答。
 *
 * 提交会改变掌握度与学习证据，因此成功后除评估键外还要失效知识点与项目键。
 */
export function useSubmitAssessment() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: ({
			assessmentId,
			answers,
		}: {
			assessmentId: string;
			answers: { questionId: string; selectedIndex: number }[];
		}) => learningApi.submitAssessment(assessmentId, answers),
		onSuccess: () => invalidateAssessmentQueries(queryClient, userId),
	});
}

/* ---------------------------- 知识结构写操作 ---------------------------- */

/**
 * 知识结构写操作成功后的失效范围。
 *
 * 章节与节点的变化会同时影响四类读数，缺一不可：
 *
 * - 章节 / 节点本身；
 * - 项目：`knowledgeNodeIds` 与关系可用性由节点派生；
 * - 资源：资源详情的「关联知识点」读的是节点侧的关系。
 */
function invalidateKnowledgeQueries(
	queryClient: ReturnType<typeof useQueryClient>,
	userId: string | null,
): void {
	invalidateActivities(queryClient, userId);
	const knowledgeDimension = identityDimension(userId, KNOWLEDGE_NEEDS_IDENTITY);
	void queryClient.invalidateQueries({
		queryKey: learningKeys.chapters(knowledgeDimension),
	});
	void queryClient.invalidateQueries({
		queryKey: learningKeys.knowledgeNodes(knowledgeDimension),
	});
	// 删除知识点 / 章节会断开评估与知识点的关联，评估列表的覆盖范围随之变化。
	void queryClient.invalidateQueries({
		queryKey: learningKeys.assessments(identityDimension(userId, ASSESSMENTS_NEEDS_IDENTITY)),
	});
	void queryClient.invalidateQueries({
		queryKey: learningKeys.projects(identityDimension(userId, PROJECTS_NEEDS_IDENTITY)),
	});
	void queryClient.invalidateQueries({
		queryKey: learningKeys.resources(identityDimension(userId, RESOURCES_NEEDS_IDENTITY)),
	});
}

/** 创建章节。 */
export function useCreateChapter() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (draft: ChapterDraft) => learningApi.createChapter(draft),
		onSuccess: () => invalidateKnowledgeQueries(queryClient, userId),
	});
}

/** 更新章节（标题 / 说明 / 排序）。 */
export function useUpdateChapter() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: ({ chapterId, patch }: { chapterId: string; patch: ChapterPatch }) =>
			learningApi.updateChapter(chapterId, patch),
		onSuccess: () => invalidateKnowledgeQueries(queryClient, userId),
	});
}

/** 删除章节及其知识点；资源本身保留。 */
export function useDeleteChapter() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (chapterId: string) => learningApi.deleteChapter(chapterId),
		onSuccess: () => invalidateKnowledgeQueries(queryClient, userId),
	});
}

/** 创建知识点。 */
export function useCreateKnowledgeNode() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (draft: KnowledgeNodeDraft) => learningApi.createKnowledgeNode(draft),
		onSuccess: () => invalidateKnowledgeQueries(queryClient, userId),
	});
}

/** 更新知识点；两类关系提供即全量替换。 */
export function useUpdateKnowledgeNode() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: ({ nodeId, patch }: { nodeId: string; patch: KnowledgeNodePatch }) =>
			learningApi.updateKnowledgeNode(nodeId, patch),
		onSuccess: () => invalidateKnowledgeQueries(queryClient, userId),
	});
}

/** 删除知识点；资源本身保留。 */
export function useDeleteKnowledgeNode() {
	const queryClient = useQueryClient();
	const userId = useSession();
	return useMutation({
		mutationFn: (nodeId: string) => learningApi.deleteKnowledgeNode(nodeId),
		onSuccess: () => invalidateKnowledgeQueries(queryClient, userId),
	});
}

/* ------------------------------ 任务写操作 ------------------------------ */

/**
 * 创建任务。
 *
 * 成功后失效任务键与项目键：任务的完成计数会同时改变工作台与项目详情。
 */
export function useCreateTask() {
	const queryClient = useQueryClient();
	const userId = useSession();

	return useMutation({
		mutationFn: (draft: TaskDraft) => learningApi.createTask(draft),
		onSuccess: () => {
			const dimension = identityDimension(userId, TASKS_NEEDS_IDENTITY);
			void queryClient.invalidateQueries({
				queryKey: learningKeys.tasks(dimension),
			});
			void queryClient.invalidateQueries({
				queryKey: learningKeys.projects(identityDimension(userId, PROJECTS_NEEDS_IDENTITY)),
			});
			invalidateActivities(queryClient, userId);
			// 新任务会出现在计划的"未安排候选"里。
			invalidatePlan(queryClient, userId);
		},
	});
}

/** 更新任务；`dueDate: null` 表示清空截止日期。 */
export function useUpdateTask() {
	const queryClient = useQueryClient();
	const userId = useSession();

	return useMutation({
		mutationFn: ({ taskId, patch }: { taskId: string; patch: TaskPatch }) =>
			learningApi.updateTask(taskId, patch),
		onSuccess: () => {
			const dimension = identityDimension(userId, TASKS_NEEDS_IDENTITY);
			void queryClient.invalidateQueries({
				queryKey: learningKeys.tasks(dimension),
			});
			void queryClient.invalidateQueries({
				queryKey: learningKeys.projects(identityDimension(userId, PROJECTS_NEEDS_IDENTITY)),
			});
			invalidateActivities(queryClient, userId);
			// 计划条目展示标题、优先级、截止日期与预计时长，全部读任务侧。
			invalidatePlan(queryClient, userId);
		},
	});
}

/** 硬删除任务。 */
export function useDeleteTask() {
	const queryClient = useQueryClient();
	const userId = useSession();

	return useMutation({
		mutationFn: (taskId: string) => learningApi.deleteTask(taskId),
		onSuccess: () => {
			const dimension = identityDimension(userId, TASKS_NEEDS_IDENTITY);
			void queryClient.invalidateQueries({
				queryKey: learningKeys.tasks(dimension),
			});
			void queryClient.invalidateQueries({
				queryKey: learningKeys.projects(identityDimension(userId, PROJECTS_NEEDS_IDENTITY)),
			});
			invalidateActivities(queryClient, userId);
			// 删除任务会一并删除它唯一的安排（服务端级联）。
			invalidatePlan(queryClient, userId);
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
	const userId = useSession();

	return useMutation({
		mutationFn: (draft: ProjectDraft) => learningApi.createProject(draft),
		onSuccess: () => {
			void queryClient.invalidateQueries({
				queryKey: learningKeys.projects(identityDimension(userId, PROJECTS_NEEDS_IDENTITY)),
			});
			invalidateActivities(queryClient, userId);
		},
	});
}

/**
 * 读取某个领域当前的**可用性**（`mock` / `api` / `not-implemented`）。
 *
 * 三种取值分别意味着：
 *
 * - `mock`：该领域走演示数据集，界面必须说清楚是演示数据；
 * - `api`：该领域有真实后端接口，取到的是真实记录；
 * - `not-implemented`：配置要求走真实后端，但**这个领域还没有后端接口**，
 *   取数会显式失败。界面必须说「尚未接入后端」，不得标成「真实数据」——
 *   把没有接口的领域说成真实数据，和把真实数据说成演示数据一样，都是撒谎。
 *
 * 可用性在**模块加载时**解析并冻结（见 `@/api/domain/learning` 的
 * `domainAvailability`），运行期不会变化，因此这个 hook 不订阅任何查询、
 * 也不会引起额外重渲染。
 */
export function useDomainAvailability(domain: DataDomain): DomainAvailability {
	return learningApi.domainAvailability[domain];
}

/**
 * 更新学习项目。
 *
 * `learningKeys.projects` 是项目详情查询键的前缀，失效它会同时刷新
 * 列表页与详情页。
 */
export function useUpdateLearningProject() {
	const queryClient = useQueryClient();
	const userId = useSession();

	return useMutation({
		mutationFn: ({ projectId, patch }: { projectId: string; patch: ProjectPatch }) =>
			learningApi.updateProject(projectId, patch),
		onSuccess: (project: LearningProject | undefined) => {
			if (!project) {
				return;
			}
			void queryClient.invalidateQueries({
				queryKey: learningKeys.projects(identityDimension(userId, PROJECTS_NEEDS_IDENTITY)),
			});
			invalidateActivities(queryClient, userId);
			// 计划条目展示项目名；项目改名后计划页不能继续显示旧名字。
			invalidatePlan(queryClient, userId);
		},
	});
}

/**
 * 删除学习项目。
 *
 * 成功后同时失效项目键、资源键与任务键：
 *
 * - 项目的 `resourceIds` 与资源的 `projectIds` 是同一份关系的两侧，删除项目会
 *   改变两者——资源本身保留，只解除关联；
 * - 项目下的**任务会一并删除**（服务端级联），因此任务缓存也必须失效，
 *   否则工作台与任务页还会显示已经不存在于后端的任务。
 */
export function useDeleteProject() {
	const queryClient = useQueryClient();
	const userId = useSession();

	return useMutation({
		mutationFn: (projectId: string) => learningApi.deleteProject(projectId),
		onSuccess: () => {
			void queryClient.invalidateQueries({
				queryKey: learningKeys.projects(identityDimension(userId, PROJECTS_NEEDS_IDENTITY)),
			});
			void queryClient.invalidateQueries({
				queryKey: learningKeys.resources(identityDimension(userId, RESOURCES_NEEDS_IDENTITY)),
			});
			void queryClient.invalidateQueries({
				queryKey: learningKeys.tasks(identityDimension(userId, TASKS_NEEDS_IDENTITY)),
			});
			// 项目的章节、节点与评估随项目一起删除，两类缓存都必须失效。
			invalidateKnowledgeQueries(queryClient, userId);
			void queryClient.invalidateQueries({
				queryKey: learningKeys.assessments(identityDimension(userId, ASSESSMENTS_NEEDS_IDENTITY)),
			});
			// 项目下任务的安排随任务一起消失，计划页不能留下指向已删任务的条目。
			invalidatePlan(queryClient, userId);
		},
	});
}
