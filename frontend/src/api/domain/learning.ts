/**
 * 学习领域仓储层（**公共出口 + 数据源分派**）。
 *
 * 页面、组件与 hooks 统一从 `@/api/domain/learning` 取数，不感知数据来源。
 * 本文件做两件事：
 *
 * 1. **导出公共 API**：导出名与签名保持不变，上层调用方一行都不用改；
 * 2. **按领域分派**：每个导出函数先判定自己所属的 `DataDomain`，再决定走
 *    Mock 实现还是真实 API 实现。
 *
 * 分派规则（design.md D9 / D10）由 `source.ts` 的 `resolveSource(domain)` 独家决定，
 * 本文件只负责执行：
 *
 * | 模式 | 行为 |
 * | --- | --- |
 * | `mock` | 所有领域都走 Mock 实现 |
 * | `api` | 所有领域都走真实 API；**尚无 API 实现的领域显式抛错** |
 * | `hybrid` | 逐领域独立选择：命中的领域走 API，其余走 Mock |
 *
 * 两条硬规则：
 *
 * - **API 模式绝不回落 Mock**。"后端还没实现这个领域"是一个必须被看见的事实，
 *   悄悄换成演示数据会让人以为自己测的是真实后端。取而代之的是抛出
 *   `ApiNotImplementedError`（`code` 为 `api_not_implemented`），它明确指出
 *   是哪个领域缺失；
 * - **两种实现必须同形**。Mock 与 API 共用领域类型层（`@/domain/learning`）的
 *   `LearningProject` / `ProjectDraft` / `ProjectPatch`，因此换数据源不会丢字段，
 *   也不会改变"资源不存在"这类既有语义。
 *
 * 因此在 api 模式下，**尚无后端接口的领域**的来源标注是「尚未接入后端」，
 * 不是「真实数据」——把没有接口的领域说成真实数据，和把真实数据说成演示数据
 * 一样，都是撒谎。可用性由 `domainAvailability` 给出。
 *
 * 本目录下的两个实现文件（`learning.mock.ts` / `learning.api.ts`）是**内部**模块：
 * 页面、组件与 hooks 不得直接引用它们，否则分派就失效了。
 */

import { ApiRequestError } from './errors';
import * as api from './learning.api';
import * as mock from './learning.mock';
import {
	DATA_DOMAINS,
	resolveSource,
	type DataDomain,
	type DomainAvailability,
	type ResolvedSource,
} from './source';
import type {
	ActivityEvent,
	ActivityQueryOptions,
	Assessment,
	QuestionBankReview,
	QuestionBankItem,
	QuestionBankAttempt,
	QuestionImportPreview,
	QuestionImportResult,
	AssessmentDetail,
	AssessmentDraft,
	AssessmentPatch,
	AssessmentQueryOptions,
	AssessmentResult,
	ChapterDraft,
	ChapterPatch,
	Experiment,
	KnowledgeChapter,
	KnowledgeNode,
	KnowledgeNodeDraft,
	KnowledgeNodePatch,
	KnowledgeQueryOptions,
	LearnerProfile,
	LearningProject,
	LearningTask,
	MentorAnswerScope,
	MentorCredential,
	MentorExerciseDraft,
	MentorCredentialList,
	MentorCredentialTestResult,
	MentorMessagePage,
	MentorModelCard,
	MentorProviderSchema,
	MentorSessionSummary,
	MentorStreamEvent,
	MentorTeachingApproach,
	PlanEntry,
	PlanQueryOptions,
	PlanView,
	ProjectDraft,
	ProjectPatch,
	QuickPracticeResult,
	Resource,
	WebPreview,
	ResourceDraft,
	ResourceSegment,
	ResourceText,
	MentorFocus,
	ResourcePatch,
	ResourceQueryOptions,
	TaskDraft,
	TaskPatch,
	TaskQueryOptions,
} from '@/domain/learning';

/* -------------------------------- 错误 -------------------------------- */

/**
 * 该领域尚无 API 实现。
 *
 * 抛出它意味着「配置要求走真实 API，但这个领域还没有对应的后端接口」，
 * 而不是「数据源不可用」或「网络失败」。调用方可以据此区分：
 * 该领域还没接后端（`api_not_implemented`），还是后端报错了（`ApiRequestError`）。
 */
export class ApiNotImplementedError extends Error {
	/** 错误码，便于调用方按 code 判断而不必解析文本。 */
	readonly code = 'api_not_implemented';

	/** 缺少 API 实现的领域。 */
	readonly domain: DataDomain;

	constructor(domain: DataDomain) {
		super(
			`领域「${domain}」尚无 API 实现：当前后端提供 projects / resources / tasks / ` +
				`knowledge / assessments 五个领域的接口，其余领域在 api / hybrid 模式下` +
				`不会回落到 Mock 数据。`,
		);
		this.name = 'ApiNotImplementedError';
		this.domain = domain;
	}
}

/** 后端返回的业务错误，或请求根本没到达后端。上层按 `code` 判断原因。 */
export { ApiRequestError } from './learning.api';

/**
 * 取一个用户可见的提示；拿不到时返回 `null`。
 *
 * 「已知」错误指本层的 `ApiRequestError`：它的 `message` 大多是面向人的措辞
 * （后端的业务错误、传输层失败），可以直接展示。返回 `null` 的情形有**三类**：
 *
 * - 不是 `ApiRequestError` 的异常（代码缺陷、第三方库抛错）——此时界面应当给
 *   一句通用兜底提示，而不是把异常文本原样抛给用户；
 * - `code` 为 `invalid_response` 的已知错误——它的 `message` 是开发者口径
 *   （「后端响应不符合契约：…」），会泄露内部字段名，用户也无从处理；
 * - 已知错误但 `message` 为空——没有措辞可展示，同样交给调用方落通用提示。
 *
 * 另有一类已知错误**不返回** `null`、但也**不**返回原始措辞：`code` 为
 * `http_error` 时，它的 `message` 里嵌着原始响应体，函数改给一句只带状态码的
 * 提示（拿不到状态码时退化成一句不带状态码的提示）。
 *
 * 完整策略见 `./errors` 的定义。
 */
export { describeApiError } from './errors';

/* ------------------------------ 分派原语 ------------------------------- */

/**
 * 按领域分派到 Mock 实现或 API 实现。
 *
 * 这是**唯一**的分派点：所有导出函数都必须经过它，因此"某个函数忘了判断
 * 数据源"或"某个函数偷偷回落 Mock"都不可能发生。
 *
 * - `apiImpl` 省略 = 该领域还没有 API 实现。API 模式下抛
 *   `ApiNotImplementedError`，**不回落 Mock**；
 * - 两种实现返回同一种类型，由泛型 `T` 在编译期约束。
 */
function dispatch<T>(domain: DataDomain, mockImpl: () => T, apiImpl?: () => T): T {
	if (resolveSource(domain) === 'api') {
		if (!apiImpl) {
			throw new ApiNotImplementedError(domain);
		}
		return apiImpl();
	}
	return mockImpl();
}

/* ------------------------------ 领域可用性快照 ------------------------------ */

/**
 * **已经有后端接口**的领域。
 *
 * 这张表必须与本文件 `dispatch` 的 api 实现**一一对应**：表里有、但 `dispatch`
 * 没传 api 实现的领域，取数会抛 `ApiNotImplementedError`；`dispatch` 传了
 * api 实现、但表里没有的领域，界面会把它标成「尚未接入后端」——两句都是谎话。
 *
 * 后端新增领域接口时**必须**同时登记到这里；忘记登记会被 `learning.test.ts`
 * 的漂移护栏用例拦下（它用实际分派行为反推这张表）。
 *
 * `Object.freeze`：这是模块内部的唯一一份清单，调用方改不动它。
 */
export const API_BACKED_DOMAINS: readonly DataDomain[] = Object.freeze<DataDomain[]>([
	'projects',
	'resources',
	'tasks',
	'knowledge',
	'assessments',
	'activities',
	'studyPlan',
	'mentorSessions',
	'learningBook',
]);

/**
 * 每个领域当前的**可用性**（`mock` / `api` / `not-implemented`）。
 *
 * 比「数据源」多一档：`resolveSource(domain) === 'api'` 只说明「配置要求走真实
 * 后端」，不说明「这个领域真的有后端接口」。没有后端接口的领域在 api / hybrid
 * 模式下取数会显式失败，界面必须如实说「尚未接入后端」，不能先显示成「真实数据」。
 *
 * 判定规则：
 *
 * - `resolveSource(domain) === 'mock'` → `'mock'`；
 * - 否则该领域在 `API_BACKED_DOMAINS` 里 → `'api'`；
 * - 否则 → `'not-implemented'`。
 *
 * 与数据源快照一样在**模块加载时**算好并 `Object.freeze`，运行期不变，
 * 因此调用方不会读到"这个领域走 mock、那个领域走 api"的漂移结果。
 */
export const domainAvailability: Readonly<Record<DataDomain, DomainAvailability>> = Object.freeze(
	DATA_DOMAINS.reduce<Record<DataDomain, DomainAvailability>>(
		(accumulator, domain) => {
			accumulator[domain] =
				resolveSource(domain) === 'mock'
					? 'mock'
					: API_BACKED_DOMAINS.includes(domain)
						? 'api'
						: 'not-implemented';
			return accumulator;
		},
		{} as Record<DataDomain, DomainAvailability>,
	),
);

/* ------------------------------- 学习项目 ------------------------------- */

/**
 * 列出当前用户的全部学习项目。
 *
 * `api` 模式下走真实后端（只返回当前身份自己的项目），`mock` 模式下走演示数据集。
 */
export async function listProjects(): Promise<LearningProject[]> {
	return dispatch('projects', mock.listProjects, api.listProjects);
}

/**
 * 单个项目。
 *
 * 不存在（或不属于当前用户）时返回 `null` 而不是 `undefined`：TanStack Query
 * 拒绝 `undefined` 作为查询结果。两种实现语义一致。
 */
export async function getProject(projectId: string): Promise<LearningProject | null> {
	return dispatch(
		'projects',
		() => mock.getProject(projectId),
		() => api.getProject(projectId),
	);
}

/** 只返回指定状态的项目，用于「进行中的项目」这类筛选。 */
export async function listProjectsByStatus(
	status: LearningProject['status'],
): Promise<LearningProject[]> {
	return dispatch(
		'projects',
		() => mock.listProjectsByStatus(status),
		() => api.listProjectsByStatus(status),
	);
}

/**
 * 创建学习项目。
 *
 * 新项目没有任何学习证据，因此进度记为 0；`basis` 随数据源而定——Mock 产出
 * 的是演示数据，标为 `mock`，真实后端标为 `estimated`。
 * 归属用户不由客户端提交——服务端从身份请求头确定。
 */
export async function createProject(draft: ProjectDraft): Promise<LearningProject> {
	return dispatch(
		'projects',
		() => mock.createProject(draft),
		() => api.createProject(draft),
	);
}

/**
 * 更新学习项目的基本信息与状态。
 *
 * 目标不存在时返回 `undefined`（"更新不存在的项目没有结果"），
 * 两种实现语义一致。
 */
export async function updateProject(
	projectId: string,
	patch: ProjectPatch,
): Promise<LearningProject | undefined> {
	return dispatch(
		'projects',
		() => mock.updateProject(projectId, patch),
		() => api.updateProject(projectId, patch),
	);
}

/**
 * 删除学习项目。
 *
 * 只删除项目与它的项目关联；**关联的资源本身保留**（资源可以独立存在）。
 * 不存在或不属于当前账号时后端返回 404。
 */
export async function deleteProject(projectId: string): Promise<void> {
	return dispatch(
		'projects',
		() => mock.deleteProject(projectId),
		() => api.deleteProject(projectId),
	);
}

/* --------------------------------- 资源 --------------------------------- */

export async function listResources(options: ResourceQueryOptions = {}): Promise<Resource[]> {
	return dispatch(
		'resources',
		() => mock.listResources(options),
		() => api.listResources(options),
	);
}

/** 单个资源。找不到时返回 `null`。 */
export async function getResource(resourceId: string): Promise<Resource | null> {
	return dispatch(
		'resources',
		() => mock.getResource(resourceId),
		() => api.getResource(resourceId),
	);
}

export async function importResourceFile(file: File, projectId?: string): Promise<Resource> {
	if (resolveSource('resources') !== 'api') {
		throw new ApiRequestError('请切换到真实数据模式后导入资料。', {
			status: 0,
			code: 'resource_files_unavailable',
		});
	}
	return api.importResourceFile(file, projectId);
}

export async function downloadResourceFile(resourceId: string): Promise<Blob> {
	if (resolveSource('resources') !== 'api') {
		throw new ApiRequestError('演示资源没有可下载的原文件。', {
			status: 0,
			code: 'resource_files_unavailable',
		});
	}
	return api.downloadResourceFile(resourceId);
}

/**
 * 某个学习项目下的资源。
 *
 * 归属关系以**资源自己声明的 `projectIds` 为准**，项目侧的 `resourceIds`
 * 只是同一份关系的镜像。
 */
export async function listResourcesByProject(projectId: string): Promise<Resource[]> {
	return dispatch(
		'resources',
		() => mock.listResourcesByProject(projectId),
		() => api.listResources({ projectId }),
	);
}

/**
 * 创建资源。
 *
 * 归属用户由服务端从会话解析，请求体里**不**包含用户标识。
 * 只有标题必填；关联项目以 `projectIds` 传入。
 */
export async function createResource(draft: ResourceDraft): Promise<Resource> {
	return dispatch(
		'resources',
		() => mock.createResource(draft),
		() => api.createResource(draft),
	);
}

/**
 * 更新资源。
 *
 * `projectIds` **提供即全量替换**关联（空数组表示解除全部关联），不提供则保持原样。
 */
export async function updateResource(resourceId: string, patch: ResourcePatch): Promise<Resource> {
	return dispatch(
		'resources',
		() => mock.updateResource(resourceId, patch),
		() => api.updateResource(resourceId, patch),
	);
}

/** 硬删除资源及其项目关联。 */
export async function deleteResource(resourceId: string): Promise<void> {
	return dispatch(
		'resources',
		() => mock.deleteResource(resourceId),
		() => api.deleteResource(resourceId),
	);
}

/* ------------------------------ 网页导入 ------------------------------ */

function requireWebImportApi(): void {
	if (resolveSource('resources') !== 'api') {
		throw new ApiRequestError('添加网页需要连接真实数据服务。', {
			status: 0,
			code: 'web_import_unavailable',
		});
	}
}

export async function createWebPreview(input: {
	url: string;
	projectId?: string;
}): Promise<WebPreview> {
	requireWebImportApi();
	return api.createWebPreview(input);
}

export async function listWebPreviews(projectId?: string): Promise<WebPreview[]> {
	requireWebImportApi();
	return api.listWebPreviews(projectId);
}

export async function getWebPreview(candidateId: string): Promise<WebPreview> {
	requireWebImportApi();
	return api.getWebPreview(candidateId);
}

export async function confirmWebPreview(candidateId: string): Promise<Resource> {
	requireWebImportApi();
	return api.confirmWebPreview(candidateId);
}

export async function cancelWebPreview(candidateId: string): Promise<void> {
	requireWebImportApi();
	return api.cancelWebPreview(candidateId);
}

/* ------------------------------- 知识结构 ------------------------------- */

/** 列出当前账号的知识章节，可按项目过滤。 */
export async function listChapters(
	options: { projectId?: string } = {},
): Promise<KnowledgeChapter[]> {
	return dispatch(
		'knowledge',
		() => mock.listChapters(options),
		() => api.listChapters(options),
	);
}

/** 单个章节。不存在（或不属于当前账号）时返回 `null`。 */
export async function getChapter(chapterId: string): Promise<KnowledgeChapter | null> {
	return dispatch(
		'knowledge',
		() => mock.getChapter(chapterId),
		() => api.getChapter(chapterId),
	);
}

/** 创建章节。所属项目必须是当前账号的项目。 */
export async function createChapter(draft: ChapterDraft): Promise<KnowledgeChapter> {
	return dispatch(
		'knowledge',
		() => mock.createChapter(draft),
		() => api.createChapter(draft),
	);
}

/** 更新章节；`projectId` 不可修改。 */
export async function updateChapter(
	chapterId: string,
	patch: ChapterPatch,
): Promise<KnowledgeChapter> {
	return dispatch(
		'knowledge',
		() => mock.updateChapter(chapterId, patch),
		() => api.updateChapter(chapterId, patch),
	);
}

/** 删除章节及其知识点；资源本身保留。 */
export async function deleteChapter(chapterId: string): Promise<void> {
	return dispatch(
		'knowledge',
		() => mock.deleteChapter(chapterId),
		() => api.deleteChapter(chapterId),
	);
}

/** 列出当前账号的知识点，可按项目、章节、资源过滤。 */
export async function listKnowledgeNodes(
	options: KnowledgeQueryOptions = {},
): Promise<KnowledgeNode[]> {
	return dispatch(
		'knowledge',
		() => mock.listKnowledgeNodes(options),
		() => api.listKnowledgeNodes(options),
	);
}

/** 单个知识点。不存在（或不属于当前账号）时返回 `null`。 */
export async function getKnowledgeNode(nodeId: string): Promise<KnowledgeNode | null> {
	return dispatch(
		'knowledge',
		() => mock.getKnowledgeNode(nodeId),
		() => api.getKnowledgeNode(nodeId),
	);
}

/**
 * 某个学习项目下的知识节点。
 *
 * 节点经章节归属项目；服务端按 `projectId` 过滤，不在客户端二次筛选。
 */
export async function listKnowledgeNodesByProject(projectId: string): Promise<KnowledgeNode[]> {
	return dispatch(
		'knowledge',
		() => mock.listKnowledgeNodesByProject(projectId),
		() => api.listKnowledgeNodes({ projectId }),
	);
}

/** 支撑某个资源的所有知识节点（关系记在 `KnowledgeNode.resourceIds` 上）。 */
export async function listKnowledgeNodesByResource(resourceId: string): Promise<KnowledgeNode[]> {
	return dispatch(
		'knowledge',
		() => mock.listKnowledgeNodesByResource(resourceId),
		() => api.listKnowledgeNodes({ resourceId }),
	);
}

/** 创建知识点。章节归属、资源与前置关系都由服务端校验。 */
export async function createKnowledgeNode(draft: KnowledgeNodeDraft): Promise<KnowledgeNode> {
	return dispatch(
		'knowledge',
		() => mock.createKnowledgeNode(draft),
		() => api.createKnowledgeNode(draft),
	);
}

/** 更新知识点。两类关系提供即全量替换。 */
export async function updateKnowledgeNode(
	nodeId: string,
	patch: KnowledgeNodePatch,
): Promise<KnowledgeNode> {
	return dispatch(
		'knowledge',
		() => mock.updateKnowledgeNode(nodeId, patch),
		() => api.updateKnowledgeNode(nodeId, patch),
	);
}

/** 删除知识点；资源本身保留。 */
export async function deleteKnowledgeNode(nodeId: string): Promise<void> {
	return dispatch(
		'knowledge',
		() => mock.deleteKnowledgeNode(nodeId),
		() => api.deleteKnowledgeNode(nodeId),
	);
}

/* --------------------------------- 任务 --------------------------------- */

/** 列出当前账号的任务，可按项目与状态过滤。 */
export async function listTasks(options: TaskQueryOptions = {}): Promise<LearningTask[]> {
	return dispatch(
		'tasks',
		() => mock.listTasks(options),
		() => api.listTasks(options),
	);
}

/** 单个任务。找不到时返回 `null`。 */
export async function getTask(taskId: string): Promise<LearningTask | null> {
	return dispatch(
		'tasks',
		() => mock.getTask(taskId),
		() => api.getTask(taskId),
	);
}

export async function listTasksByProject(projectId: string): Promise<LearningTask[]> {
	return dispatch(
		'tasks',
		() => mock.listTasksByProject(projectId),
		() => api.listTasks({ projectId }),
	);
}

/** 未完成的任务：工作台的「待办」与任务页的「待处理」筛选都用它。 */
export async function listPendingTasks(): Promise<LearningTask[]> {
	const tasks = await listTasks();
	return tasks.filter((task) => task.status !== 'done');
}

/**
 * 创建任务。
 *
 * 所属项目与标题由服务端校验；归属账号来自会话，请求体里不包含用户标识。
 */
export async function createTask(draft: TaskDraft): Promise<LearningTask> {
	return dispatch(
		'tasks',
		() => mock.createTask(draft),
		() => api.createTask(draft),
	);
}

/** 更新任务。`dueDate: null` 表示清空截止日期。 */
export async function updateTask(taskId: string, patch: TaskPatch): Promise<LearningTask> {
	return dispatch(
		'tasks',
		() => mock.updateTask(taskId, patch),
		() => api.updateTask(taskId, patch),
	);
}

/** 硬删除任务。 */
export async function deleteTask(taskId: string): Promise<void> {
	return dispatch(
		'tasks',
		() => mock.deleteTask(taskId),
		() => api.deleteTask(taskId),
	);
}

/** 修改任务状态。 */
export async function setTaskStatus(
	taskId: string,
	status: LearningTask['status'],
): Promise<LearningTask | undefined> {
	return dispatch(
		'tasks',
		() => mock.setTaskStatus(taskId, status),
		() => api.updateTask(taskId, { status }),
	);
}

/**
 * 标记任务完成。
 *
 * 语义上与 `setTaskStatus(taskId, 'done')` 一致，但保留独立的名字，
 * 调用方的意图更明确。
 */
export async function completeTask(taskId: string): Promise<LearningTask | undefined> {
	return dispatch(
		'tasks',
		() => mock.completeTask(taskId),
		() => api.updateTask(taskId, { status: 'done' }),
	);
}

/* -------------------------------- 评估记录 ------------------------------- */

/** 列出当前账号的评估，可按项目与状态过滤。 */
export async function listAssessments(options: AssessmentQueryOptions = {}): Promise<Assessment[]> {
	return dispatch(
		'assessments',
		() => mock.listAssessments(options),
		() => api.listAssessments(options),
	);
}

/** 某个学习项目下的评估（服务端过滤）。 */
export async function listAssessmentsByProject(projectId: string): Promise<Assessment[]> {
	return dispatch(
		'assessments',
		() => mock.listAssessmentsByProject(projectId),
		() => api.listAssessments({ projectId }),
	);
}

/** 评估详情（作答视图，不含正确答案）。找不到时返回 `null`。 */
export async function getAssessmentDetail(assessmentId: string): Promise<AssessmentDetail | null> {
	return dispatch(
		'assessments',
		() => mock.getAssessmentDetail(assessmentId),
		() => api.getAssessmentDetail(assessmentId),
	);
}

/** 创建评估（草稿）。 */
export async function createAssessment(draft: AssessmentDraft): Promise<Assessment> {
	return dispatch(
		'assessments',
		() => mock.createAssessment(draft),
		() => api.createAssessment(draft),
	);
}

/** 更新评估（仅草稿）。 */
export async function updateAssessment(
	assessmentId: string,
	patch: AssessmentPatch,
): Promise<Assessment> {
	return dispatch(
		'assessments',
		() => mock.updateAssessment(assessmentId, patch),
		() => api.updateAssessment(assessmentId, patch),
	);
}

/** 删除评估及其作答。 */
export async function deleteAssessment(assessmentId: string): Promise<void> {
	return dispatch(
		'assessments',
		() => mock.deleteAssessment(assessmentId),
		() => api.deleteAssessment(assessmentId),
	);
}

/** 提交作答并返回结果。 */
export async function submitAssessment(
	assessmentId: string,
	answers: { questionId: string; selectedIndex: number }[],
): Promise<AssessmentResult> {
	return dispatch(
		'assessments',
		() => mock.submitAssessment(assessmentId, answers),
		() => api.submitAssessment(assessmentId, answers),
	);
}

/** 结果视图；未提交时返回 `null`（与后端 409 对应）。 */
export async function getAssessmentResult(assessmentId: string): Promise<AssessmentResult | null> {
	return dispatch(
		'assessments',
		() => mock.getAssessmentResult(assessmentId),
		() => api.getAssessmentResult(assessmentId),
	);
}

/* --------------------------------- 活动 --------------------------------- */

/** 列出当前账号的活动（真实后端按发生时间倒序，支持项目过滤与条数上限）。 */
export async function listActivities(options: ActivityQueryOptions = {}): Promise<ActivityEvent[]> {
	return dispatch(
		'activities',
		() => mock.listActivities(),
		() => api.listActivities(options),
	);
}

/** 某个学习项目的活动（服务端过滤）。 */
export async function listActivitiesByProject(
	projectId: string,
	limit?: number,
): Promise<ActivityEvent[]> {
	return dispatch(
		'activities',
		() => mock.listActivitiesByProject(projectId),
		() => api.listActivities({ projectId, limit }),
	);
}

/* ------------------------------- 导师会话 ------------------------------- */

export async function collectQuestion(
	assessmentId: string,
	questionId: string,
): Promise<QuestionBankItem> {
	return dispatch(
		'assessments',
		() => mock.collectQuestion(assessmentId, questionId),
		() => api.collectQuestion(assessmentId, questionId),
	);
}

export async function listQuestionBankItems(
	projectId?: string,
	nodeId?: string,
): Promise<QuestionBankItem[]> {
	return dispatch(
		'assessments',
		() => mock.listQuestionBankItems(projectId, nodeId),
		() => api.listQuestionBankItems(projectId, nodeId),
	);
}

export async function previewQuestionBankImport(
	projectId: string,
	file: Blob,
): Promise<QuestionImportPreview> {
	return dispatch(
		'assessments',
		() => mock.previewQuestionBankImport(projectId, file),
		() => api.previewQuestionBankImport(projectId, file),
	);
}

export async function confirmQuestionBankImport(
	projectId: string,
	file: Blob,
): Promise<QuestionImportResult> {
	return dispatch(
		'assessments',
		() => mock.confirmQuestionBankImport(projectId, file),
		() => api.confirmQuestionBankImport(projectId, file),
	);
}

export async function setQuestionBankItemNodes(
	itemId: string,
	knowledgeNodeIds: string[],
): Promise<QuestionBankItem> {
	return dispatch(
		'assessments',
		() => mock.setQuestionBankItemNodes(itemId, knowledgeNodeIds),
		() => api.setQuestionBankItemNodes(itemId, knowledgeNodeIds),
	);
}

export async function getQuestionBankItem(itemId: string): Promise<QuestionBankItem> {
	return dispatch(
		'assessments',
		() => mock.getQuestionBankItem(itemId),
		() => api.getQuestionBankItem(itemId),
	);
}

export async function submitPracticeAttempt(
	itemId: string,
	selectedIndex: number,
): Promise<QuestionBankAttempt> {
	return dispatch(
		'assessments',
		() => mock.submitPracticeAttempt(itemId, selectedIndex),
		() => api.submitPracticeAttempt(itemId, selectedIndex),
	);
}

export async function addReviewItem(
	bankItemId: string,
	plannedDate?: string,
): Promise<QuestionBankReview> {
	return dispatch(
		'assessments',
		() => mock.addReviewItem(bankItemId, plannedDate),
		() => api.addReviewItem(bankItemId, plannedDate),
	);
}

export async function rescheduleReviewItem(
	reviewId: string,
	plannedDate: string,
): Promise<QuestionBankReview> {
	return dispatch(
		'assessments',
		() => mock.rescheduleReviewItem(reviewId, plannedDate),
		() => api.rescheduleReviewItem(reviewId, plannedDate),
	);
}

export async function listMentorSessions(
	options: { projectId?: string; limit?: number } = {},
): Promise<MentorSessionSummary[]> {
	return dispatch(
		'mentorSessions',
		() => mock.listMentorSessions(options),
		() => api.listMentorSessions(options),
	);
}

export async function createMentorSession(
	projectId: string,
	title?: string,
): Promise<MentorSessionSummary> {
	return dispatch(
		'mentorSessions',
		() => mock.createMentorSession(projectId, title),
		() => api.createMentorSession(projectId, title),
	);
}

export async function getMentorSession(sessionId: string): Promise<MentorSessionSummary | null> {
	return dispatch(
		'mentorSessions',
		() => mock.getMentorSession(sessionId),
		() => api.getMentorSession(sessionId),
	);
}

export async function listMentorMessages(
	sessionId: string,
	options: { before?: string; limit?: number } = {},
): Promise<MentorMessagePage> {
	return dispatch(
		'mentorSessions',
		() => mock.listMentorMessages(sessionId, options),
		() => api.listMentorMessages(sessionId, options),
	);
}

export async function setMentorSessionResources(
	sessionId: string,
	resourceIds: string[],
): Promise<MentorSessionSummary> {
	return dispatch(
		'mentorSessions',
		() => mock.setMentorSessionResources(sessionId, resourceIds),
		() => api.setMentorSessionResources(sessionId, resourceIds),
	);
}

export async function getResourceSegment(
	resourceId: string,
	paragraphId: string,
	projectId: string,
): Promise<ResourceSegment> {
	return dispatch(
		'resources',
		() => mock.getResourceSegment(resourceId, paragraphId, projectId),
		() => api.getResourceSegment(resourceId, paragraphId, projectId),
	);
}

export async function getResourceText(
	resourceId: string,
	projectId: string,
): Promise<ResourceText> {
	return dispatch(
		'resources',
		() => mock.getResourceText(resourceId),
		() => api.getResourceText(resourceId, projectId),
	);
}

export async function startQuickPractice(
	resourceId: string,
	projectId: string,
	clientRequestId: string,
): Promise<QuickPracticeResult> {
	return dispatch(
		'mentorSessions',
		() => mock.startQuickPractice(resourceId),
		() => api.startQuickPractice(resourceId, projectId, clientRequestId),
	);
}

export async function generateMentorExerciseDraft(sessionId: string): Promise<MentorExerciseDraft> {
	return dispatch(
		'mentorSessions',
		() => mock.generateMentorExerciseDraft(sessionId),
		() => api.generateMentorExerciseDraft(sessionId),
	);
}

export async function getMentorExerciseDraft(draftId: string): Promise<MentorExerciseDraft> {
	return dispatch(
		'mentorSessions',
		() => mock.getMentorExerciseDraft(draftId),
		() => api.getMentorExerciseDraft(draftId),
	);
}

export async function confirmMentorExerciseDraft(draftId: string): Promise<MentorExerciseDraft> {
	return dispatch(
		'mentorSessions',
		() => mock.confirmMentorExerciseDraft(draftId),
		() => api.confirmMentorExerciseDraft(draftId),
	);
}

export async function archiveMentorSession(sessionId: string): Promise<MentorSessionSummary> {
	return dispatch(
		'mentorSessions',
		() => mock.archiveMentorSession(sessionId),
		() => api.archiveMentorSession(sessionId),
	);
}

export async function restoreMentorSession(sessionId: string): Promise<MentorSessionSummary> {
	return dispatch(
		'mentorSessions',
		() => mock.restoreMentorSession(sessionId),
		() => api.restoreMentorSession(sessionId),
	);
}

export async function deleteMentorSession(sessionId: string): Promise<void> {
	return dispatch(
		'mentorSessions',
		() => mock.deleteMentorSession(sessionId),
		() => api.deleteMentorSession(sessionId),
	);
}

export async function interruptMentorSession(sessionId: string): Promise<void> {
	return dispatch(
		'mentorSessions',
		() => mock.interruptMentorSession(sessionId),
		() => api.interruptMentorSession(sessionId),
	);
}

export function streamMentorMessage(
	sessionId: string,
	content: string,
	options: {
		clientMessageId?: string;
		signal?: AbortSignal;
		answerScope?: MentorAnswerScope;
		teachingApproach?: MentorTeachingApproach;
		focus?: MentorFocus;
	} = {},
): AsyncGenerator<MentorStreamEvent> {
	return dispatch(
		'mentorSessions',
		() => mentorRequiresRealModel(),
		() => api.streamMentorMessage(sessionId, content, options),
	);
}

export function retryMentorMessage(
	sessionId: string,
	messageId: string,
	options: { signal?: AbortSignal } = {},
): AsyncGenerator<MentorStreamEvent> {
	return dispatch(
		'mentorSessions',
		() => mentorRequiresRealModel(),
		() => api.retryMentorMessage(sessionId, messageId, options),
	);
}

// 没有模型时以异步流错误结束，不产出演示回答。
// eslint-disable-next-line require-yield
async function* mentorRequiresRealModel(): AsyncGenerator<MentorStreamEvent> {
	throw new ApiRequestError('导师需要连接真实后端并配置模型，请切换到 API 模式。', {
		status: 503,
		code: 'mentor_real_model_required',
	});
}

export async function listMentorCredentials(): Promise<MentorCredentialList> {
	return dispatch(
		'mentorSessions',
		() => mock.listMentorCredentials(),
		() => api.listMentorCredentials(),
	);
}

export async function createMentorCredential(
	credential: Record<string, unknown>,
	model: string,
	name?: string,
	parameters: Record<string, unknown> = {},
): Promise<MentorCredential> {
	return dispatch(
		'mentorSessions',
		() => mock.createMentorCredential(credential, model, name, parameters),
		() => api.createMentorCredential(credential, model, name, parameters),
	);
}

export async function updateMentorCredential(
	credentialId: string,
	credential: Record<string, unknown>,
	model: string,
	name?: string,
	parameters: Record<string, unknown> = {},
): Promise<MentorCredential> {
	return dispatch(
		'mentorSessions',
		() => mock.updateMentorCredential(credentialId, credential, model, name, parameters),
		() => api.updateMentorCredential(credentialId, credential, model, name, parameters),
	);
}

export async function activateMentorCredential(credentialId: string): Promise<MentorCredential> {
	return dispatch(
		'mentorSessions',
		() => mock.activateMentorCredential(credentialId),
		() => api.activateMentorCredential(credentialId),
	);
}

export async function testMentorCredential(
	credential: Record<string, unknown>,
	model: string,
	parameters: Record<string, unknown> = {},
): Promise<MentorCredentialTestResult> {
	return dispatch(
		'mentorSessions',
		() => mock.testMentorCredential(credential, model, parameters),
		() => api.testMentorCredential(credential, model, parameters),
	);
}

export async function deleteMentorCredential(credentialId: string): Promise<void> {
	return dispatch(
		'mentorSessions',
		() => mock.deleteMentorCredential(credentialId),
		() => api.deleteMentorCredential(credentialId),
	);
}

export async function listMentorProviders(): Promise<MentorProviderSchema[]> {
	return dispatch(
		'mentorSessions',
		() => mock.listMentorProviders(),
		() => api.listMentorProviders(),
	);
}

export async function listMentorModels(provider: string): Promise<MentorModelCard[]> {
	return dispatch(
		'mentorSessions',
		() => mock.listMentorModels(provider),
		() => api.listMentorModels(provider),
	);
}

/* --------------------------------- 实验 --------------------------------- */

export async function listExperiments(): Promise<Experiment[]> {
	return dispatch('experiments', mock.listExperiments);
}

export async function getExperiment(experimentId: string): Promise<Experiment | undefined> {
	return dispatch('experiments', () => mock.getExperiment(experimentId));
}

/* ------------------------------- 学习计划 ------------------------------- */

/**
 * 区间内的学习计划：安排 + 执行摘要 + 未安排候选。
 *
 * 真实后端按用户本地日期（`today`）计算"已到日期"；Mock 使用同一口径。
 */
export async function listPlan(options: PlanQueryOptions): Promise<PlanView> {
	return dispatch(
		'studyPlan',
		() => mock.listPlan(options),
		() => api.listPlan(options),
	);
}

/** 安排任务。 */
export async function scheduleTask(taskId: string, plannedDate: string): Promise<PlanEntry> {
	return dispatch(
		'studyPlan',
		() => mock.scheduleTask(taskId, plannedDate),
		() => api.scheduleTask(taskId, plannedDate),
	);
}

/** 移动安排日期。 */
export async function movePlanEntry(entryId: string, plannedDate: string): Promise<PlanEntry> {
	return dispatch(
		'studyPlan',
		() => mock.movePlanEntry(entryId, plannedDate),
		() => api.movePlanEntry(entryId, plannedDate),
	);
}

/** 取消安排；任务保留。 */
export async function unschedulePlanEntry(entryId: string): Promise<void> {
	return dispatch(
		'studyPlan',
		() => mock.unschedulePlanEntry(entryId),
		() => api.unschedulePlanEntry(entryId),
	);
}

/* -------------------------------- 个人设置 ------------------------------- */

export async function getLearnerProfile(): Promise<LearnerProfile> {
	return dispatch('profile', mock.getLearnerProfile);
}

/* --------------------------------- 类型 --------------------------------- */

export type { ProjectDraft, ProjectPatch };

/** 领域标识、解析后的数据源与领域可用性类型，供展示层标注来源时引用。 */
export type { DataDomain, ResolvedSource, DomainAvailability };
