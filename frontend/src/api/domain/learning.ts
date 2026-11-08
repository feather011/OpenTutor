/**
 * 学习领域仓储层。
 *
 * 这是整个前端里**唯一**知道数据从哪来的地方。当前实现直接读取演示数据集，
 * 将来接入真实后端时也只需要替换本文件——页面与产品组件通过 `@/hooks/*`
 * 取数，不感知数据来源。
 *
 * 约定：
 *
 * - 本文件不发任何网络请求，也不包含任何请求地址；
 * - 函数一律返回 Promise，保持与真实 API 一致的异步签名；
 * - 演示数据集在模块内复制一份，任务完成等写操作只改这份副本，
 *   因此「工作台」与「任务页」看到的是同一份状态。
 */

import type {
	ActivityEvent,
	Assessment,
	Experiment,
	KnowledgeChapter,
	KnowledgeNode,
	LearnerProfile,
	LearningProject,
	LearningTask,
	MentorSession,
	Resource,
	StudyPlanDay,
} from '@/domain/learning';
import { mockLearningData } from '@/mock/learning-data';

interface LearningStore {
	projects: LearningProject[];
	resources: Resource[];
	chapters: KnowledgeChapter[];
	knowledgeNodes: KnowledgeNode[];
	tasks: LearningTask[];
	assessments: Assessment[];
	mentorSessions: MentorSession[];
	experiments: Experiment[];
	activities: ActivityEvent[];
	studyPlan: StudyPlanDay[];
	profile: LearnerProfile;
}

/**
 * 演示数据集的可写副本。
 *
 * 用 `structuredClone` 深拷贝，使原始样本数据保持只读——后续任何写操作
 * 都不会污染 `@/mock/learning-data`。
 */
const store: LearningStore = structuredClone(mockLearningData) as LearningStore;

/** 模拟一次网络往返的时延，让加载态在界面上真实可见。 */
function resolve<T>(value: T): Promise<T> {
	return Promise.resolve(value);
}

/* ------------------------------- 学习项目 ------------------------------- */

export function listProjects(): Promise<LearningProject[]> {
	return resolve([...store.projects]);
}

/**
 * 单个项目。
 *
 * 找不到时返回 `null` 而不是 `undefined`：TanStack Query 拒绝 `undefined` 作为
 * 查询结果（会抛 "Query data cannot be undefined"），`null` 才是合法的「查无此项」。
 */
export function getProject(projectId: string): Promise<LearningProject | null> {
	return resolve(store.projects.find((project) => project.id === projectId) ?? null);
}

/** 只返回指定状态的项目，用于「进行中的项目」这类筛选。 */
export function listProjectsByStatus(status: LearningProject['status']): Promise<LearningProject[]> {
	return resolve(store.projects.filter((project) => project.status === status));
}

/** 创建 / 更新项目时需要填写的字段。 */
export interface ProjectDraft {
	name: string;
	subject: string;
	goal: string;
	description: string;
	status?: LearningProject['status'];
}

/** 本地新建项目的序号，保证 id 唯一且可读。 */
let localProjectCounter = 0;

/**
 * 创建学习项目。
 *
 * 新项目没有任何学习证据，因此进度记为 0，`basis` 标为 `estimated` 并在
 * summary 里写明「暂无学习证据」——不能让它看起来像一次真实的进度测量。
 */
export function createProject(draft: ProjectDraft): Promise<LearningProject> {
	const now = new Date().toISOString();
	localProjectCounter += 1;

	const project: LearningProject = {
		id: `p-local-${localProjectCounter}`,
		name: draft.name.trim(),
		goal: draft.goal.trim(),
		description: draft.description.trim(),
		subject: draft.subject,
		status: draft.status ?? 'active',
		createdAt: now,
		updatedAt: now,
		progress: {
			percent: 0,
			basis: 'estimated',
			updatedAt: now,
			evidenceCount: 0,
			summary: '暂无学习证据：项目刚创建，还没有评估记录或已完成任务，进度按 0 计入。',
		},
		resourceIds: [],
		knowledgeNodeIds: [],
		taskIds: [],
		assessmentIds: [],
		mentorSessionIds: [],
	};

	store.projects = [project, ...store.projects];
	return resolve(project);
}

/**
 * 更新学习项目的基本信息与状态。
 *
 * 刻意不改动 `progress`：改名或改状态并不会产生新的学习证据，进度数值
 * 仍然来自原有的证据说明。
 */
export function updateProject(
	projectId: string,
	patch: Partial<
		Pick<LearningProject, 'name' | 'subject' | 'goal' | 'description' | 'status'>
	>,
): Promise<LearningProject | undefined> {
	const index = store.projects.findIndex((project) => project.id === projectId);
	if (index === -1) {
		return resolve(undefined);
	}

	const current = store.projects[index];
	const next: LearningProject = {
		...current,
		...patch,
		name: patch.name !== undefined ? patch.name.trim() : current.name,
		goal: patch.goal !== undefined ? patch.goal.trim() : current.goal,
		description: patch.description !== undefined ? patch.description.trim() : current.description,
		updatedAt: new Date().toISOString(),
	};

	store.projects = [
		...store.projects.slice(0, index),
		next,
		...store.projects.slice(index + 1),
	];
	return resolve(next);
}

/* --------------------------------- 资源 --------------------------------- */

export function listResources(): Promise<Resource[]> {
	return resolve([...store.resources]);
}

/**
 * 单个资源。找不到时返回 `null`（而不是 `undefined`），原因同 `getProject`：
 * TanStack Query 不接受 `undefined` 作为查询结果。
 */
export function getResource(resourceId: string): Promise<Resource | null> {
	return resolve(store.resources.find((resource) => resource.id === resourceId) ?? null);
}

/**
 * 某个学习项目下的资源。
 *
 * 归属关系以**资源自己声明的 `projectIds` 为准**：`Resource.projectIds` 是
 * 唯一的权威来源，一份资料可以被多个项目共享。项目侧的
 * `LearningProject.resourceIds` 只是同一份关系的镜像，不参与查询，
 * 因此不会出现两处写法分叉。
 */
export function listResourcesByProject(projectId: string): Promise<Resource[]> {
	return resolve(store.resources.filter((resource) => resource.projectIds.includes(projectId)));
}

/* ------------------------------- 知识结构 ------------------------------- */

export function listChapters(): Promise<KnowledgeChapter[]> {
	return resolve([...store.chapters]);
}

export function listKnowledgeNodes(): Promise<KnowledgeNode[]> {
	return resolve([...store.knowledgeNodes]);
}

/**
 * 某个学习项目下的知识节点。
 *
 * 与资源不同，一个知识节点只归属一个项目，因此项目侧的
 * `knowledgeNodeIds` 就是这条关系的权威来源（资源可以被多个项目共享，
 * 知识点不行）。
 */
export function listKnowledgeNodesByProject(projectId: string): Promise<KnowledgeNode[]> {
	return resolve(
		store.knowledgeNodes.filter((node) =>
			store.projects
				.find((project) => project.id === projectId)
				?.knowledgeNodeIds.includes(node.id),
		),
	);
}

/**
 * 支撑某个资源的所有知识节点。
 *
 * 资源详情页用它反向回答「这份资料支撑了哪些知识点」——资源的正向关系
 * 记在 `KnowledgeNode.resourceIds` 上，这里只是把它反过来查一遍。
 */
export function listKnowledgeNodesByResource(resourceId: string): Promise<KnowledgeNode[]> {
	return resolve(store.knowledgeNodes.filter((node) => node.resourceIds.includes(resourceId)));
}

export function getKnowledgeNode(nodeId: string): Promise<KnowledgeNode | undefined> {
	return resolve(store.knowledgeNodes.find((node) => node.id === nodeId));
}

/* --------------------------------- 任务 --------------------------------- */

export function listTasks(): Promise<LearningTask[]> {
	return resolve([...store.tasks]);
}

export function listTasksByProject(projectId: string): Promise<LearningTask[]> {
	return resolve(store.tasks.filter((task) => task.projectId === projectId));
}

/** 未完成的任务：工作台的「待办」与任务页的「待处理」筛选都用它。 */
export function listPendingTasks(): Promise<LearningTask[]> {
	return resolve(store.tasks.filter((task) => task.status !== 'done'));
}

/**
 * 修改任务状态。
 *
 * 任务从非完成切到完成时追加一条活动记录，因此工作台与项目概览的
 * 「最近活动」会同步反映这次操作；重复提交不会产生第二条记录。
 */
export function setTaskStatus(
	taskId: string,
	status: LearningTask['status'],
): Promise<LearningTask | undefined> {
	const index = store.tasks.findIndex((task) => task.id === taskId);
	if (index === -1) {
		return resolve(undefined);
	}

	const current = store.tasks[index];
	const completedAt = status === 'done' ? new Date().toISOString() : undefined;
	const next: LearningTask = { ...current, status, completedAt };

	store.tasks = [...store.tasks.slice(0, index), next, ...store.tasks.slice(index + 1)];

	if (status === 'done' && current.status !== 'done') {
		store.activities = [
			{
				id: `act-local-${next.id}`,
				projectId: next.projectId,
				kind: 'task',
				title: `完成「${next.title}」`,
				detail: `任务 ${next.id} 已被标记为完成。`,
				occurredAt: completedAt as string,
				outcome: `预计投入 ${next.estimatedMinutes} 分钟`,
				relatedId: next.id,
			},
			...store.activities,
		];
	}

	return resolve(next);
}

/**
 * 标记任务完成。
 *
 * 这是任务写操作的入口，实现上与 `setTaskStatus(taskId, 'done')` 一致，
 * 但保留独立的名字，调用方的意图更明确。
 */
export function completeTask(taskId: string): Promise<LearningTask | undefined> {
	return setTaskStatus(taskId, 'done');
}

/* -------------------------------- 评估记录 ------------------------------- */

export function listAssessments(): Promise<Assessment[]> {
	return resolve([...store.assessments]);
}

export function listAssessmentsByProject(projectId: string): Promise<Assessment[]> {
	return resolve(store.assessments.filter((assessment) => assessment.projectId === projectId));
}

/* --------------------------------- 活动 --------------------------------- */

export function listActivities(): Promise<ActivityEvent[]> {
	return resolve([...store.activities].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)));
}

export function listActivitiesByProject(projectId: string): Promise<ActivityEvent[]> {
	return resolve(
		store.activities
			.filter((activity) => activity.projectId === projectId)
			.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
	);
}

/* ------------------------------- 导师会话 ------------------------------- */

export function listMentorSessions(): Promise<MentorSession[]> {
	return resolve([...store.mentorSessions]);
}

export function getMentorSession(sessionId: string): Promise<MentorSession | undefined> {
	return resolve(store.mentorSessions.find((session) => session.id === sessionId));
}

/* --------------------------------- 实验 --------------------------------- */

export function listExperiments(): Promise<Experiment[]> {
	return resolve([...store.experiments]);
}

export function getExperiment(experimentId: string): Promise<Experiment | undefined> {
	return resolve(store.experiments.find((experiment) => experiment.id === experimentId));
}

/* ------------------------------- 学习计划 ------------------------------- */

export function getStudyPlan(): Promise<StudyPlanDay[]> {
	return resolve([...store.studyPlan]);
}

/* -------------------------------- 个人设置 ------------------------------- */

export function getLearnerProfile(): Promise<LearnerProfile> {
	return resolve({ ...store.profile });
}
