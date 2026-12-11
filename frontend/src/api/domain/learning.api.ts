/**
 * 学习领域的 **真实 API 实现**。
 *
 * 这是"数据从哪来"的第二种实现（第一种是 `learning.mock.ts`）。上层
 * （hooks、页面、组件）统一从 `@/api/domain/learning` 取数，不感知当前走的是
 * Mock 还是真实后端。
 *
 * 与后端的契约（`backend/app/api/projects.py`、`backend/app/schemas/projects.py`）：
 *
 * | 方法 | 路径 | 说明 |
 * | --- | --- | --- |
 * | `POST` | `/api/projects` | 创建项目 |
 * | `GET` | `/api/projects` | 列出当前用户的项目（`?status=` 过滤） |
 * | `GET` | `/api/projects/{id}` | 取单个项目 |
 * | `PATCH` | `/api/projects/{id}` | 更新项目 |
 * | `DELETE` | `/api/projects/{id}` | 删除项目（连带任务与知识结构，资源保留） |
 * | | `/api/resources` … | 资源的 CRUD 与项目关联 |
 * | | `/api/tasks` … | 任务的 CRUD 与状态流转 |
 * | | `/api/knowledge/chapters`、`/api/knowledge/nodes` | 章节与知识点的 CRUD、资源与前置关系 |
 * | | `/api/assessments` … | 评估的 CRUD、作答提交与结果（含掌握度证据） |
 * | | `/api/activities` | 活动列表（只读）与回收自己的历史记录 |
 *
 * 约定：
 *
 * - **统一入口**：所有请求都走 `@/api/http` 的 `requestJson()`。身份处理、
 *   401 分流、序列化与错误转换都只有那一份实现；
 * - **统一错误契约**：后端的错误体固定是 `{ code, message, details? }`
 *   （见 `backend/app/core/errors.py`），解析后转成 `ApiRequestError` 抛出，
 *   调用方按 `code` 判断原因，不需要去解析 message 文本；
 * - **不提交 userId**：归属用户由服务端从会话（或开发身份头）解析，客户端传什么都不算数；
 * - **不伪造数据**：响应里没有的字段就是没有。本模块只做"校验 + 搬运"，
 *   契约对不上时直接报错，而不是把 `undefined` 当成正常值继续往下传；
 * - **与 Mock 同形**：请求体与响应体都使用领域类型层
 *   （`@/domain/learning`）的 `ProjectDraft` / `ProjectPatch` / `LearningProject`，
 *   因此 Mock 实现与 API 实现可以互换，分派层不会因为换数据源而丢字段。
 */

import { ApiRequestError, invalidInputDetails } from './errors';
import {
	invalidResponse,
	isRecord,
	requestBlob,
	requestEventStream,
	requestJson,
	type RequestOptions,
} from '@/api/http';
import type {
	ActivityEvent,
	ActivityKind,
	ActivityQueryOptions,
	Assessment,
	AssessmentDetail,
	AssessmentDraft,
	AssessmentPatch,
	AssessmentQueryOptions,
	AssessmentQuestion,
	AssessmentQuestionResult,
	AssessmentResult,
	AssessmentStatus,
	ChapterDraft,
	EvidenceBasis,
	EvidenceRef,
	ChapterPatch,
	KnowledgeChapter,
	KnowledgeNode,
	KnowledgeNodeDraft,
	KnowledgeNodePatch,
	KnowledgeQueryOptions,
	LearningProject,
	LearningTask,
	MasteryLevel,
	MentorAnswerScope,
	MentorCitation,
	MentorCredential,
	MentorExerciseDraft,
	QuickPracticeResult,
	MentorCredentialList,
	MentorCredentialTestResult,
	MentorMessage,
	MentorMessagePage,
	MentorMessageStatus,
	MentorSuggestionBlock,
	MentorSuggestionItem,
	MentorRetrieval,
	MentorModelCard,
	MentorProviderField,
	MentorProviderSchema,
	MentorSessionSummary,
	MentorStreamEvent,
	MentorTeachingApproach,
	MentorToolCall,
	MasterySummary,
	ProgressSummary,
	QuestionKind,
	PlanEntry,
	PlanQueryOptions,
	PlanReviewEntry,
	PlanSummary,
	PlanTaskCandidate,
	PlanTaskInfo,
	PlanView,
	ProjectDraft,
	ProjectPatch,
	ProjectStatus,
	RelationKind,
	RelationsAvailability,
	QuestionBankAttempt,
	QuestionBankItem,
	QuestionBankReview,
	QuestionImportPreview,
	QuestionImportResult,
	QuestionImportRow,
	Resource,
	ResourceDraft,
	ResourceSegment,
	ResourceText,
	WebPreview,
	MentorFocus,
	ResourcePatch,
	ResourceQueryOptions,
	ResourceSummaryBasis,
	ResourceType,
	TaskDraft,
	TaskPatch,
	TaskQueryOptions,
	TaskStatus,
} from '@/domain/learning';
import {
	findProjectInputViolation,
	projectInputViolation,
	sortProjects,
} from '@/domain/project-rules';

/* -------------------------------- 类型 -------------------------------- */

/**
 * 关系类型（wire 层顺序）。
 *
 * 键名与后端 `relationsAvailability` 的键一一对应；类型定义在领域层
 * （`@/domain/learning`），这里只保留解析时需要遍历的顺序。
 */
export const RELATION_KINDS: readonly RelationKind[] = [
	'resourceIds',
	'knowledgeNodeIds',
	'taskIds',
	'assessmentIds',
	'mentorSessionIds',
];

/* -------------------------------- 错误 -------------------------------- */

/**
 * 后端返回的业务错误，或请求根本没到达后端。
 *
 * 定义在 `./errors` 里（Mock 实现也要用同一个错误类），这里原样导出，
 * 因此 `import { ApiRequestError } from './learning.api'` 依然可用。
 */
export { ApiRequestError };

/* ------------------------------ 请求入口 ------------------------------ */

/**
 * 学习领域的请求入口：在通用入口之上叠加"422 归一化"。
 *
 * 只有学习领域需要这一步（把后端的 422 翻译成前端统一的字段级形状），
 * 认证领域的 422 保持原样。
 */
function requestLearning(options: Omit<RequestOptions, 'normalizeError'>): Promise<unknown> {
	return requestJson({
		...options,
		normalizeError: normalizeProjectInputError,
	});
}

/**
 * 后端的 422 有两种来源，形状并不相同：
 *
 * - 请求模型校验失败（pydantic）：`details.errors` 是 pydantic 的原始结构
 *   `{ type, loc, msg, input }`，`message` 是笼统的「请求参数不满足接口约束」；
 * - 领域层校验失败（`InvalidInput`）：**没有** `details`，`message` 直接是
 *   「项目名称不能为空」这类具体措辞。
 *
 * 前端把两者**翻译**成领域层（`@/domain/project-rules`）的规范违规：
 * 消息换成规范措辞，`details` 换成 `{ errors: [{ field, message }] }`。
 * 翻译之后，Mock 与 API 给出的是同一个错误体——上层不必区分数据源。
 *
 * 翻译不出规范违规时（例如后端新增了前端还不知道的约束），原样透传，
 * 不臆造字段名。
 */
function normalizeProjectInputError(error: ApiRequestError): ApiRequestError {
	if (error.code !== 'invalid_input') {
		return error;
	}
	const normalized = normalizeInvalidInput(error.message, error.details);
	return new ApiRequestError(normalized.message, {
		status: error.status,
		code: error.code,
		details: normalized.details,
	});
}

function normalizeInvalidInput(
	message: string,
	details: unknown,
): { message: string; details?: unknown } {
	const violation = violationFromBackend(message, details);
	if (!violation) {
		return { message, details };
	}
	return {
		message: violation.message,
		details: invalidInputDetails(violation),
	};
}

/** 从后端的 422 响应里还原出规范违规；认不出来时返回 `null`。 */
function violationFromBackend(
	message: string,
	details: unknown,
): ReturnType<typeof projectInputViolation> {
	const errors = isRecord(details) && Array.isArray(details.errors) ? details.errors : [];
	for (const entry of errors) {
		if (!isRecord(entry)) {
			continue;
		}
		const field = fieldFromLocation(entry.loc);
		const kind = kindFromValidationType(entry.type);
		if (!field || !kind) {
			continue;
		}
		const violation = projectInputViolation(field, kind);
		if (violation) {
			return violation;
		}
	}
	// 领域层错误没有 details，用后端给出的措辞反查规范违规。
	return findProjectInputViolation(message);
}

/** 从 pydantic 的 `loc`（例如 `['body', 'name']`）里取出字段名。 */
function fieldFromLocation(location: unknown): string | null {
	if (!Array.isArray(location)) {
		return null;
	}
	const parts = location.filter((part): part is string => typeof part === 'string');
	return parts.length > 0 ? (parts[parts.length - 1] as string) : null;
}

/** 把 pydantic 的校验类型翻译成违规类型。 */
function kindFromValidationType(type: unknown): 'empty' | 'too_long' | null {
	if (type === 'string_too_long') {
		return 'too_long';
	}
	if (type === 'string_too_short') {
		return 'empty';
	}
	return null;
}

/* ------------------------------ 反序列化 ------------------------------- */

function requireString(value: unknown, field: string): string {
	if (typeof value !== 'string') {
		throw invalidResponse(`字段 ${field} 应当是字符串`);
	}
	return value;
}

function requireNumber(value: unknown, field: string): number {
	if (typeof value !== 'number') {
		throw invalidResponse(`字段 ${field} 应当是数字`);
	}
	return value;
}

function requireBoolean(value: unknown, field: string): boolean {
	if (typeof value !== 'boolean') {
		throw invalidResponse(`字段 ${field} 应当是布尔值`);
	}
	return value;
}

function requireStringArray(value: unknown, field: string): string[] {
	if (!Array.isArray(value)) {
		throw invalidResponse(`字段 ${field} 应当是数组`);
	}
	const items: unknown[] = value;
	return items.map((item: unknown, index: number) => {
		if (typeof item !== 'string') {
			throw invalidResponse(`字段 ${field}[${index}] 应当是字符串`);
		}
		return item;
	});
}

/** 解析进度摘要。`basis` 的取值必须合法——把未知来源当成 `recorded` 是撒谎。 */
function parseProgress(raw: unknown): ProgressSummary {
	if (!isRecord(raw)) {
		throw invalidResponse('progress 应当是对象');
	}

	const { basis } = raw;
	if (basis !== 'recorded' && basis !== 'estimated' && basis !== 'mock') {
		throw invalidResponse(`progress.basis 取值非法：${String(basis)}`);
	}

	return {
		percent: requireNumber(raw.percent, 'progress.percent'),
		basis,
		updatedAt: requireString(raw.updatedAt, 'progress.updatedAt'),
		evidenceCount: requireNumber(raw.evidenceCount, 'progress.evidenceCount'),
		summary: requireString(raw.summary, 'progress.summary'),
	};
}

/** 解析逐类关系的可查询状态。 */
function parseRelationsAvailability(raw: unknown): RelationsAvailability {
	if (!isRecord(raw)) {
		throw invalidResponse('relationsAvailability 应当是对象');
	}

	const result = {} as RelationsAvailability;
	for (const kind of RELATION_KINDS) {
		const value = raw[kind];
		if (value !== 'available' && value !== 'unavailable') {
			throw invalidResponse(`relationsAvailability.${kind} 取值非法：${String(value)}`);
		}
		result[kind] = value;
	}
	return result;
}

/** 解析单个项目。字段缺失或类型不对时直接报错，不做"补全"。 */
function parseProject(raw: unknown): LearningProject {
	if (!isRecord(raw)) {
		throw invalidResponse('项目数据应当是对象');
	}

	const { status } = raw;
	if (status !== 'active' && status !== 'paused' && status !== 'completed') {
		throw invalidResponse(`status 取值非法：${String(status)}`);
	}

	return {
		id: requireString(raw.id, 'id'),
		name: requireString(raw.name, 'name'),
		goal: requireString(raw.goal, 'goal'),
		description: requireString(raw.description, 'description'),
		subject: requireString(raw.subject, 'subject'),
		status,
		createdAt: requireString(raw.createdAt, 'createdAt'),
		updatedAt: requireString(raw.updatedAt, 'updatedAt'),
		progress: parseProgress(raw.progress),
		resourceIds: requireStringArray(raw.resourceIds, 'resourceIds'),
		knowledgeNodeIds: requireStringArray(raw.knowledgeNodeIds, 'knowledgeNodeIds'),
		taskIds: requireStringArray(raw.taskIds, 'taskIds'),
		assessmentIds: requireStringArray(raw.assessmentIds, 'assessmentIds'),
		mentorSessionIds: requireStringArray(raw.mentorSessionIds, 'mentorSessionIds'),
		relationsAvailability: parseRelationsAvailability(raw.relationsAvailability),
	};
}

/** 解析项目列表。 */
function parseProjectList(raw: unknown): LearningProject[] {
	if (!Array.isArray(raw)) {
		throw invalidResponse('项目列表应当是数组');
	}
	const items: unknown[] = raw;
	return items.map((item: unknown) => parseProject(item));
}

/* ------------------------------ 公开函数 ------------------------------- */

/**
 * 列出当前用户的全部学习项目。
 *
 * 后端按创建时间倒序返回，并且只返回当前身份自己的项目。
 *
 * 返回前会**再排一次**：统一排序规则（创建时间倒序、同一时间按 id 升序）
 * 定义在前端领域层，两种数据源都按它执行，因此换数据源不会让列表顺序
 * 发生变化。
 */
export async function listProjects(): Promise<LearningProject[]> {
	const raw = await requestLearning({ method: 'GET', path: '/projects' });
	return sortProjects(parseProjectList(raw));
}

/**
 * 只列出指定状态的项目。
 *
 * 后端只支持单值 `status` 过滤，不支持多状态与分页（后端当前阶段的已知限制）。
 */
export async function listProjectsByStatus(status: ProjectStatus): Promise<LearningProject[]> {
	const raw = await requestLearning({
		method: 'GET',
		path: '/projects',
		query: { status },
	});
	return sortProjects(parseProjectList(raw));
}

/**
 * 取单个学习项目。
 *
 * 后端返回 404 有两种含义：项目真的不存在，或者它属于别的用户——后端不区分，
 * 这正是用户隔离的要求（越权按"不存在"处理）。
 *
 * 404 在这里映射为 `null` 而不是 `undefined`（design.md D11）：TanStack Query
 * 拒绝 `undefined` 作为查询结果，`null` 才是合法的"没有这条数据"。
 */
export async function getProject(projectId: string): Promise<LearningProject | null> {
	try {
		const raw = await requestLearning({
			method: 'GET',
			path: `/projects/${encodeURIComponent(projectId)}`,
		});
		return parseProject(raw);
	} catch (error) {
		if (error instanceof ApiRequestError && error.status === 404) {
			return null;
		}
		throw error;
	}
}

/**
 * 创建学习项目。
 *
 * 请求体里**不含**用户标识：归属用户由服务端从会话解析。
 * 名称为空或超长会被后端按 422 拒绝，错误以 `ApiRequestError` 抛出
 * （`code` 为 `invalid_input`）。
 */
export async function createProject(draft: ProjectDraft): Promise<LearningProject> {
	const raw = await requestLearning({
		method: 'POST',
		path: '/projects',
		body: {
			name: draft.name,
			goal: draft.goal,
			description: draft.description,
			subject: draft.subject,
			status: draft.status,
		},
	});
	return parseProject(raw);
}

/**
 * 更新学习项目。
 *
 * 未提供的字段保持原值；归属用户不可修改。目标不存在或不属于当前用户时
 * 后端返回 404，这里映射为 `undefined`，与 Mock 层"更新不存在的项目没有结果"
 * 的语义保持一致（hooks 对 `undefined` 的处理是"什么都不做"）。
 *
 * 其余错误（401、422、网络失败）一律以 `ApiRequestError` 抛出。
 */
export async function updateProject(
	projectId: string,
	patch: ProjectPatch,
): Promise<LearningProject | undefined> {
	try {
		const raw = await requestLearning({
			method: 'PATCH',
			path: `/projects/${encodeURIComponent(projectId)}`,
			body: {
				name: patch.name,
				goal: patch.goal,
				description: patch.description,
				subject: patch.subject,
				status: patch.status,
			},
		});
		return parseProject(raw);
	} catch (error) {
		if (error instanceof ApiRequestError && error.status === 404) {
			return undefined;
		}
		throw error;
	}
}

/**
 * 删除学习项目。
 *
 * 只删除项目自身与它的项目关联；**关联的资源本身保留**（资源与项目是多对多，
 * 资料可以独立存在）。项目不存在或不属于当前账号时后端返回 404。
 */
export async function deleteProject(projectId: string): Promise<void> {
	await requestLearning({
		method: 'DELETE',
		path: `/projects/${encodeURIComponent(projectId)}`,
	});
}

/* ------------------------------ 学习任务 ------------------------------ */

/** 后端支持的任务状态；与领域层 `TaskStatus` 同源。 */
const TASK_STATUS_VALUES: readonly TaskStatus[] = ['todo', 'in-progress', 'done'];

/** 任务优先级。 */
const TASK_PRIORITY_VALUES: readonly LearningTask['priority'][] = ['low', 'normal', 'high'];

/** 解析单个任务。字段缺失或取值非法时直接报错，不做"补全"。 */
function parseTask(raw: unknown): LearningTask {
	if (!isRecord(raw)) {
		throw invalidResponse('任务数据应当是对象');
	}

	const { status, priority } = raw;
	if (typeof status !== 'string' || !TASK_STATUS_VALUES.includes(status as TaskStatus)) {
		throw invalidResponse(`status 取值非法：${String(status)}`);
	}
	if (
		typeof priority !== 'string' ||
		!TASK_PRIORITY_VALUES.includes(priority as LearningTask['priority'])
	) {
		throw invalidResponse(`priority 取值非法：${String(priority)}`);
	}

	return {
		id: requireString(raw.id, 'id'),
		projectId: requireString(raw.projectId, 'projectId'),
		title: requireString(raw.title, 'title'),
		detail: requireString(raw.detail, 'detail'),
		status: status as TaskStatus,
		priority: priority as LearningTask['priority'],
		dueDate: parseOptionalString(raw.dueDate, 'dueDate'),
		estimatedMinutes: requireNumber(raw.estimatedMinutes, 'estimatedMinutes'),
		createdAt: requireString(raw.createdAt, 'createdAt'),
		completedAt: parseOptionalString(raw.completedAt, 'completedAt'),
		// 后端目前不提供任务的这个关系字段。这里的空数组表示「**未知**」，
		// 不是「实测没有知识点」——界面不得把它渲染成"没有知识点"。
		// 关系接入后端（并与 `relationsAvailability` 配套）后应删掉这个回退。
		knowledgeNodeIds: Array.isArray(raw.knowledgeNodeIds)
			? requireStringArray(raw.knowledgeNodeIds, 'knowledgeNodeIds')
			: [],
	};
}

function parseTaskList(raw: unknown): LearningTask[] {
	if (!Array.isArray(raw)) {
		throw invalidResponse('任务列表应当是数组');
	}
	const items: unknown[] = raw;
	return items.map((item: unknown) => parseTask(item));
}

/**
 * 把草稿/补丁转成请求体。
 *
 * 只发送调用方显式提供的字段：`PATCH` 里"不提供"表示不改，
 * 而 `dueDate: null` 表示清空截止日期——两者语义不同。
 */
function taskRequestBody(draft: TaskDraft | TaskPatch): Record<string, unknown> {
	const source = draft as Record<string, unknown>;
	const body: Record<string, unknown> = {};
	for (const field of [
		'projectId',
		'title',
		'detail',
		'status',
		'priority',
		'dueDate',
		'estimatedMinutes',
	]) {
		if (source[field] !== undefined) {
			body[field] = source[field];
		}
	}
	return body;
}

/** 列出当前账号的任务，可按项目与状态过滤。 */
export async function listTasks(options: TaskQueryOptions = {}): Promise<LearningTask[]> {
	const raw = await requestLearning({
		method: 'GET',
		path: '/tasks',
		query: { projectId: options.projectId, status: options.status },
	});
	return parseTaskList(raw);
}

/** 取单个任务。不存在或不属于当前账号时返回 `null`。 */
export async function getTask(taskId: string): Promise<LearningTask | null> {
	try {
		const raw = await requestLearning({
			method: 'GET',
			path: `/tasks/${encodeURIComponent(taskId)}`,
		});
		return parseTask(raw);
	} catch (error) {
		if (error instanceof ApiRequestError && error.status === 404) {
			return null;
		}
		throw error;
	}
}

/** 创建任务。所属项目必须属于当前账号。 */
export async function createTask(draft: TaskDraft): Promise<LearningTask> {
	const raw = await requestLearning({
		method: 'POST',
		path: '/tasks',
		body: taskRequestBody(draft),
	});
	return parseTask(raw);
}

/** 更新任务。`dueDate: null` 表示清空截止日期。 */
export async function updateTask(taskId: string, patch: TaskPatch): Promise<LearningTask> {
	const raw = await requestLearning({
		method: 'PATCH',
		path: `/tasks/${encodeURIComponent(taskId)}`,
		body: taskRequestBody(patch),
	});
	return parseTask(raw);
}

/** 硬删除任务。 */
export async function deleteTask(taskId: string): Promise<void> {
	await requestLearning({
		method: 'DELETE',
		path: `/tasks/${encodeURIComponent(taskId)}`,
	});
}

/* ------------------------------ 学习资源 ------------------------------ */

/** 后端支持的资源类型；与领域层的 `ResourceType` 同源。 */
const RESOURCE_TYPE_VALUES: readonly ResourceType[] = ['document', 'paper', 'video', 'web', 'note'];

/** 摘要来源的合法取值（比 `EvidenceBasis` 多一个 `none`）。 */
const RESOURCE_SUMMARY_BASIS_VALUES: readonly ResourceSummaryBasis[] = [
	'recorded',
	'estimated',
	'mock',
	'none',
];

export type { ResourceQueryOptions };

function parseOptionalString(value: unknown, field: string): string | undefined {
	if (value === undefined || value === null) {
		return undefined;
	}
	return requireString(value, field);
}

function parseResourceLocation(raw: unknown): Resource['sourceLocation'] {
	if (raw === undefined || raw === null) {
		return undefined;
	}
	if (!isRecord(raw)) {
		throw invalidResponse('sourceLocation 应当是对象');
	}
	const location: NonNullable<Resource['sourceLocation']> = {};
	if (raw.chapter !== undefined && raw.chapter !== null) {
		location.chapter = requireString(raw.chapter, 'sourceLocation.chapter');
	}
	if (raw.page !== undefined && raw.page !== null) {
		location.page = requireNumber(raw.page, 'sourceLocation.page');
	}
	return location;
}

/** 解析单个资源。字段缺失或取值非法时直接报错，不做"补全"。 */
function parseResource(raw: unknown): Resource {
	if (!isRecord(raw)) {
		throw invalidResponse('资源数据应当是对象');
	}

	const { type, summaryBasis } = raw;
	if (typeof type !== 'string' || !RESOURCE_TYPE_VALUES.includes(type as ResourceType)) {
		throw invalidResponse(`type 取值非法：${String(type)}`);
	}
	if (
		typeof summaryBasis !== 'string' ||
		!RESOURCE_SUMMARY_BASIS_VALUES.includes(summaryBasis as ResourceSummaryBasis)
	) {
		throw invalidResponse(`summaryBasis 取值非法：${String(summaryBasis)}`);
	}

	return {
		id: requireString(raw.id, 'id'),
		title: requireString(raw.title, 'title'),
		type: type as ResourceType,
		category: requireString(raw.category, 'category'),
		sourceName: requireString(raw.sourceName, 'sourceName'),
		sourceUrl: parseOptionalString(raw.sourceUrl, 'sourceUrl'),
		updatedAt: requireString(raw.updatedAt, 'updatedAt'),
		projectIds: requireStringArray(raw.projectIds, 'projectIds'),
		sourceLocation: parseResourceLocation(raw.sourceLocation),
		modelSummary: requireString(raw.modelSummary, 'modelSummary'),
		sourceExcerpt: parseOptionalString(raw.sourceExcerpt, 'sourceExcerpt'),
		summaryBasis: summaryBasis as ResourceSummaryBasis,
		keywords: requireStringArray(raw.keywords, 'keywords'),
		...(raw.file == null ? {} : { file: parseResourceFile(raw.file) }),
		...(raw.webSnapshot == null
			? {}
			: { webSnapshot: parseResourceWebSnapshot(raw.webSnapshot) }),
	};
}

function parseResourceFile(raw: unknown): NonNullable<Resource['file']> {
	if (!isRecord(raw)) throw invalidResponse('原文件数据应当是对象');
	return {
		name: requireString(raw.name, 'file.name'),
		sizeBytes: requireNumber(raw.sizeBytes, 'file.sizeBytes'),
	};
}

function parseResourceWebSnapshot(raw: unknown): NonNullable<Resource['webSnapshot']> {
	if (!isRecord(raw)) throw invalidResponse('网页快照数据应当是对象');
	return {
		requestedUrl: requireString(raw.requestedUrl, 'webSnapshot.requestedUrl'),
		resolvedUrl: requireString(raw.resolvedUrl, 'webSnapshot.resolvedUrl'),
		fetchedAt: requireString(raw.fetchedAt, 'webSnapshot.fetchedAt'),
		contentType: requireString(raw.contentType, 'webSnapshot.contentType'),
		charset: requireString(raw.charset, 'webSnapshot.charset'),
		extractorVersion: requireString(raw.extractorVersion, 'webSnapshot.extractorVersion'),
		textChars: requireNumber(raw.textChars, 'webSnapshot.textChars'),
		textBytes: requireNumber(raw.textBytes, 'webSnapshot.textBytes'),
		truncated: requireBoolean(raw.truncated, 'webSnapshot.truncated'),
		truncationReason:
			typeof raw.truncationReason === 'string' ? raw.truncationReason : undefined,
	};
}

function parseWebPreviewCoverage(raw: unknown): WebPreview['coverage'] {
	if (!isRecord(raw)) throw invalidResponse('网页预览覆盖信息应当是对象');
	return {
		htmlBytes: requireNumber(raw.htmlBytes, 'coverage.htmlBytes'),
		textChars: requireNumber(raw.textChars, 'coverage.textChars'),
		paragraphCount: requireNumber(raw.paragraphCount, 'coverage.paragraphCount'),
		characterLimit: requireNumber(raw.characterLimit, 'coverage.characterLimit'),
		paragraphLimit: requireNumber(raw.paragraphLimit, 'coverage.paragraphLimit'),
		truncated: requireBoolean(raw.truncated, 'coverage.truncated'),
		truncationReason:
			typeof raw.truncationReason === 'string' ? raw.truncationReason : undefined,
	};
}

function parseWebPreview(raw: unknown): WebPreview {
	if (!isRecord(raw)) throw invalidResponse('网页预览应当是对象');
	return {
		candidateId: requireString(raw.candidateId, 'candidateId'),
		status: requireString(raw.status, 'status'),
		projectId: parseOptionalString(raw.projectId, 'projectId'),
		title: requireString(raw.title, 'title'),
		sourceName: requireString(raw.sourceName, 'sourceName'),
		requestedUrl: requireString(raw.requestedUrl, 'requestedUrl'),
		resolvedUrl: requireString(raw.resolvedUrl, 'resolvedUrl'),
		excerpt: requireString(raw.excerpt, 'excerpt'),
		text: parseOptionalString(raw.text, 'text'),
		textBytes: requireNumber(raw.textBytes, 'textBytes'),
		textChars: requireNumber(raw.textChars, 'textChars'),
		paragraphCount: requireNumber(raw.paragraphCount, 'paragraphCount'),
		truncated: requireBoolean(raw.truncated, 'truncated'),
		truncationReason:
			typeof raw.truncationReason === 'string' ? raw.truncationReason : undefined,
		coverage: parseWebPreviewCoverage(raw.coverage),
		fetchedAt: requireString(raw.fetchedAt, 'fetchedAt'),
		expiresAt: requireString(raw.expiresAt, 'expiresAt'),
		createdAt: requireString(raw.createdAt, 'createdAt'),
		resourceId: parseOptionalString(raw.resourceId, 'resourceId'),
	};
}

function parseResourceList(raw: unknown): Resource[] {
	if (!Array.isArray(raw)) {
		throw invalidResponse('资源列表应当是数组');
	}
	const items: unknown[] = raw;
	return items.map((item: unknown) => parseResource(item));
}

/**
 * 把草稿/补丁转成请求体。
 *
 * **只发送调用方显式提供的字段**：`PATCH` 里"不提供"表示不改，
 * 而"提供空字符串"表示清空——两者语义不同，不能靠默认值抹平。
 */
function resourceRequestBody(draft: ResourceDraft | ResourcePatch): Record<string, unknown> {
	const source = draft as Record<string, unknown>;
	const body: Record<string, unknown> = {};
	for (const field of [
		'title',
		'type',
		'category',
		'sourceName',
		'sourceUrl',
		'sourceChapter',
		'sourcePage',
		'modelSummary',
		'sourceExcerpt',
		'summaryBasis',
		'keywords',
		'projectIds',
	]) {
		if (source[field] !== undefined) {
			body[field] = source[field];
		}
	}
	return body;
}

/** 列出当前账号的资源，可按项目、分类、类型与文本过滤。 */
export async function listResources(options: ResourceQueryOptions = {}): Promise<Resource[]> {
	const raw = await requestLearning({
		method: 'GET',
		path: '/resources',
		query: {
			projectId: options.projectId,
			category: options.category,
			type: options.type,
			q: options.q,
		},
	});
	return parseResourceList(raw);
}

/** 取单个资源。不存在或不属于当前账号时返回 `null`（与项目详情同一约定）。 */
export async function getResource(resourceId: string): Promise<Resource | null> {
	try {
		const raw = await requestLearning({
			method: 'GET',
			path: `/resources/${encodeURIComponent(resourceId)}`,
		});
		return parseResource(raw);
	} catch (error) {
		if (error instanceof ApiRequestError && error.status === 404) {
			return null;
		}
		throw error;
	}
}

/** 创建资源。归属用户由服务端从会话解析。 */
export async function createResource(draft: ResourceDraft): Promise<Resource> {
	const raw = await requestLearning({
		method: 'POST',
		path: '/resources',
		body: resourceRequestBody(draft),
	});
	return parseResource(raw);
}

export async function importResourceFile(file: File, projectId?: string): Promise<Resource> {
	const raw = await requestLearning({
		method: 'POST',
		path: '/resources/import',
		query: { filename: file.name, projectId },
		binaryBody: file,
	});
	return parseResource(raw);
}

export async function downloadResourceFile(resourceId: string): Promise<Blob> {
	return requestBlob('/resources/' + encodeURIComponent(resourceId) + '/file');
}

export async function createWebPreview(input: {
	url: string;
	projectId?: string;
}): Promise<WebPreview> {
	return parseWebPreview(
		await requestLearning({
			method: 'POST',
			path: '/resources/web/previews',
			body: input,
		}),
	);
}

export async function listWebPreviews(projectId?: string): Promise<WebPreview[]> {
	const raw = await requestLearning({
		method: 'GET',
		path: '/resources/web/previews',
		query: { projectId },
	});
	if (!isRecord(raw) || !Array.isArray(raw.items)) {
		throw invalidResponse('网页预览列表格式不正确');
	}
	return raw.items.map((item) => parseWebPreview(item));
}

export async function getWebPreview(candidateId: string): Promise<WebPreview> {
	return parseWebPreview(
		await requestLearning({
			method: 'GET',
			path: `/resources/web/previews/${encodeURIComponent(candidateId)}`,
		}),
	);
}

export async function confirmWebPreview(candidateId: string): Promise<Resource> {
	return parseResource(
		await requestLearning({
			method: 'POST',
			path: `/resources/web/previews/${encodeURIComponent(candidateId)}/confirm`,
		}),
	);
}

export async function cancelWebPreview(candidateId: string): Promise<void> {
	await requestLearning({
		method: 'DELETE',
		path: `/resources/web/previews/${encodeURIComponent(candidateId)}`,
	});
}

/** 更新资源。`projectIds` 提供即全量替换关联。 */
export async function updateResource(resourceId: string, patch: ResourcePatch): Promise<Resource> {
	const raw = await requestLearning({
		method: 'PATCH',
		path: `/resources/${encodeURIComponent(resourceId)}`,
		body: resourceRequestBody(patch),
	});
	return parseResource(raw);
}

/** 硬删除资源及其项目关联。 */
export async function deleteResource(resourceId: string): Promise<void> {
	await requestLearning({
		method: 'DELETE',
		path: `/resources/${encodeURIComponent(resourceId)}`,
	});
}

/* ------------------------------- 知识结构 ------------------------------- */

/** 解析单个章节。字段缺失或类型不对时直接报错，不做"补全"。 */
function parseChapter(raw: unknown): KnowledgeChapter {
	if (!isRecord(raw)) {
		throw invalidResponse('章节数据应当是对象');
	}
	const position = requireNumber(raw.position, 'position');
	if (!Number.isInteger(position) || position < 0) {
		throw invalidResponse(`position 取值非法：${String(position)}`);
	}
	return {
		id: requireString(raw.id, 'id'),
		projectId: requireString(raw.projectId, 'projectId'),
		title: requireString(raw.title, 'title'),
		description: requireString(raw.description, 'description'),
		position,
		nodeIds: requireStringArray(raw.nodeIds, 'nodeIds'),
	};
}

function parseChapterList(raw: unknown): KnowledgeChapter[] {
	if (!Array.isArray(raw)) {
		throw invalidResponse('章节列表应当是数组');
	}
	const items: unknown[] = raw;
	return items.map((item: unknown) => parseChapter(item));
}

/**
 * 解析单个知识点。
 *
 * `mastery` **只在有评估证据时出现**（由已完成评估推导）。字段缺失就是
 * 「未评估」，这里不补一个 `not-started`——那会把"还没测过"说成测量结果。
 */
const MASTERY_LEVELS: readonly MasteryLevel[] = ['learning', 'familiar', 'mastered'];
/** 掌握度只可能来自真实作答或演示数据：`estimated` 不属于学习证据。 */
const MASTERY_BASES: readonly EvidenceBasis[] = ['recorded', 'mock'];
const EVIDENCE_BASES: readonly EvidenceBasis[] = ['recorded', 'estimated', 'mock'];

/** 解析一条证据。`assessmentId` / `occurredAt` 只在来自评估时出现。 */
function parseEvidenceRef(raw: unknown): EvidenceRef {
	if (!isRecord(raw)) {
		throw invalidResponse('证据条目应当是对象');
	}
	const { basis } = raw;
	if (typeof basis !== 'string' || !EVIDENCE_BASES.includes(basis as EvidenceBasis)) {
		throw invalidResponse(`证据 basis 取值非法：${String(basis)}`);
	}
	return {
		basis: basis as EvidenceBasis,
		source: requireString(raw.source, 'evidence.source'),
		note: parseOptionalString(raw.note, 'evidence.note'),
		assessmentId: parseOptionalString(raw.assessmentId, 'evidence.assessmentId'),
		occurredAt: parseOptionalString(raw.occurredAt, 'evidence.occurredAt'),
	};
}

/**
 * 解析掌握度。
 *
 * 后端只在**有已完成评估证据**时返回它；字段缺失就是「未评估」，
 * 这里不补一个默认等级。
 */
function parseMastery(raw: unknown): MasterySummary {
	if (!isRecord(raw)) {
		throw invalidResponse('mastery 应当是对象');
	}
	const { level, basis } = raw;
	if (typeof level !== 'string' || !MASTERY_LEVELS.includes(level as MasteryLevel)) {
		throw invalidResponse(`mastery.level 取值非法：${String(level)}`);
	}
	if (typeof basis !== 'string' || !MASTERY_BASES.includes(basis as EvidenceBasis)) {
		throw invalidResponse(`mastery.basis 取值非法：${String(basis)}`);
	}
	if (!Array.isArray(raw.evidence)) {
		throw invalidResponse('mastery.evidence 应当是数组');
	}
	const evidence: unknown[] = raw.evidence;
	return {
		level: level as MasteryLevel,
		percent: requireNumber(raw.percent, 'mastery.percent'),
		basis: basis as EvidenceBasis,
		evidence: evidence.map((item: unknown) => parseEvidenceRef(item)),
	};
}

function parseKnowledgeNode(raw: unknown): KnowledgeNode {
	if (!isRecord(raw)) {
		throw invalidResponse('知识点数据应当是对象');
	}
	const position = requireNumber(raw.position, 'position');
	if (!Number.isInteger(position) || position < 0) {
		throw invalidResponse(`position 取值非法：${String(position)}`);
	}
	return {
		id: requireString(raw.id, 'id'),
		chapterId: requireString(raw.chapterId, 'chapterId'),
		projectId: requireString(raw.projectId, 'projectId'),
		title: requireString(raw.title, 'title'),
		objective: requireString(raw.objective, 'objective'),
		position,
		prerequisiteIds: requireStringArray(raw.prerequisiteIds, 'prerequisiteIds'),
		resourceIds: requireStringArray(raw.resourceIds, 'resourceIds'),
		mastery:
			raw.mastery === undefined || raw.mastery === null ? undefined : parseMastery(raw.mastery),
	};
}

function parseKnowledgeNodeList(raw: unknown): KnowledgeNode[] {
	if (!Array.isArray(raw)) {
		throw invalidResponse('知识点列表应当是数组');
	}
	const items: unknown[] = raw;
	return items.map((item: unknown) => parseKnowledgeNode(item));
}

/** 只发送调用方显式提供的字段（`position: undefined` 表示交给服务端排在末尾）。 */
function chapterRequestBody(draft: ChapterDraft | ChapterPatch): Record<string, unknown> {
	const source = draft as Record<string, unknown>;
	const body: Record<string, unknown> = {};
	for (const field of ['projectId', 'title', 'description', 'position']) {
		if (source[field] !== undefined) {
			body[field] = source[field];
		}
	}
	return body;
}

function knowledgeNodeRequestBody(
	draft: KnowledgeNodeDraft | KnowledgeNodePatch,
): Record<string, unknown> {
	const source = draft as Record<string, unknown>;
	const body: Record<string, unknown> = {};
	for (const field of [
		'chapterId',
		'title',
		'objective',
		'position',
		'prerequisiteIds',
		'resourceIds',
	]) {
		if (source[field] !== undefined) {
			body[field] = source[field];
		}
	}
	return body;
}

/** 列出当前账号的知识章节，可按项目过滤。 */
export async function listChapters(
	options: { projectId?: string } = {},
): Promise<KnowledgeChapter[]> {
	const raw = await requestLearning({
		method: 'GET',
		path: '/knowledge/chapters',
		query: { projectId: options.projectId },
	});
	return parseChapterList(raw);
}

/** 取单个章节。不存在或不属于当前账号时返回 `null`。 */
export async function getChapter(chapterId: string): Promise<KnowledgeChapter | null> {
	try {
		const raw = await requestLearning({
			method: 'GET',
			path: `/knowledge/chapters/${encodeURIComponent(chapterId)}`,
		});
		return parseChapter(raw);
	} catch (error) {
		if (error instanceof ApiRequestError && error.status === 404) {
			return null;
		}
		throw error;
	}
}

/** 创建章节。所属项目必须是当前账号的项目。 */
export async function createChapter(draft: ChapterDraft): Promise<KnowledgeChapter> {
	const raw = await requestLearning({
		method: 'POST',
		path: '/knowledge/chapters',
		body: chapterRequestBody(draft),
	});
	return parseChapter(raw);
}

/** 更新章节。`projectId` 不可修改（服务端会拒绝）。 */
export async function updateChapter(
	chapterId: string,
	patch: ChapterPatch,
): Promise<KnowledgeChapter> {
	const raw = await requestLearning({
		method: 'PATCH',
		path: `/knowledge/chapters/${encodeURIComponent(chapterId)}`,
		body: chapterRequestBody(patch),
	});
	return parseChapter(raw);
}

/** 删除章节及其知识点；资源本身保留。 */
export async function deleteChapter(chapterId: string): Promise<void> {
	await requestLearning({
		method: 'DELETE',
		path: `/knowledge/chapters/${encodeURIComponent(chapterId)}`,
	});
}

/** 列出当前账号的知识点，可按项目、章节、资源过滤。 */
export async function listKnowledgeNodes(
	options: KnowledgeQueryOptions = {},
): Promise<KnowledgeNode[]> {
	const raw = await requestLearning({
		method: 'GET',
		path: '/knowledge/nodes',
		query: {
			projectId: options.projectId,
			chapterId: options.chapterId,
			resourceId: options.resourceId,
		},
	});
	return parseKnowledgeNodeList(raw);
}

/** 取单个知识点。不存在或不属于当前账号时返回 `null`。 */
export async function getKnowledgeNode(nodeId: string): Promise<KnowledgeNode | null> {
	try {
		const raw = await requestLearning({
			method: 'GET',
			path: `/knowledge/nodes/${encodeURIComponent(nodeId)}`,
		});
		return parseKnowledgeNode(raw);
	} catch (error) {
		if (error instanceof ApiRequestError && error.status === 404) {
			return null;
		}
		throw error;
	}
}

/** 创建知识点。章节归属、资源与前置关系都由服务端校验。 */
export async function createKnowledgeNode(draft: KnowledgeNodeDraft): Promise<KnowledgeNode> {
	const raw = await requestLearning({
		method: 'POST',
		path: '/knowledge/nodes',
		body: knowledgeNodeRequestBody(draft),
	});
	return parseKnowledgeNode(raw);
}

/** 更新知识点。两类关系提供即全量替换。 */
export async function updateKnowledgeNode(
	nodeId: string,
	patch: KnowledgeNodePatch,
): Promise<KnowledgeNode> {
	const raw = await requestLearning({
		method: 'PATCH',
		path: `/knowledge/nodes/${encodeURIComponent(nodeId)}`,
		body: knowledgeNodeRequestBody(patch),
	});
	return parseKnowledgeNode(raw);
}

/** 删除知识点；资源本身保留。 */
export async function deleteKnowledgeNode(nodeId: string): Promise<void> {
	await requestLearning({
		method: 'DELETE',
		path: `/knowledge/nodes/${encodeURIComponent(nodeId)}`,
	});
}

/* --------------------------------- 评估 --------------------------------- */

const ASSESSMENT_KINDS: readonly Assessment['kind'][] = ['quiz', 'practice', 'project'];
const ASSESSMENT_STATUSES: readonly AssessmentStatus[] = ['draft', 'completed'];
const QUESTION_KINDS: readonly QuestionKind[] = ['single-choice', 'true-false'];

function parseOptionalNumber(value: unknown, field: string): number | undefined {
	if (value === undefined || value === null) {
		return undefined;
	}
	return requireNumber(value, field);
}

/** 解析评估摘要。草稿没有分数与完成时间，取值必须是 `null`。 */
function parseAssessment(raw: unknown): Assessment {
	if (!isRecord(raw)) {
		throw invalidResponse('评估数据应当是对象');
	}
	const { kind, status } = raw;
	if (typeof kind !== 'string' || !ASSESSMENT_KINDS.includes(kind as Assessment['kind'])) {
		throw invalidResponse(`评估 kind 取值非法：${String(kind)}`);
	}
	if (typeof status !== 'string' || !ASSESSMENT_STATUSES.includes(status as AssessmentStatus)) {
		throw invalidResponse(`评估 status 取值非法：${String(status)}`);
	}
	return {
		id: requireString(raw.id, 'id'),
		projectId: requireString(raw.projectId, 'projectId'),
		title: requireString(raw.title, 'title'),
		description: requireString(raw.description, 'description'),
		kind: kind as Assessment['kind'],
		status: status as AssessmentStatus,
		knowledgeNodeIds: requireStringArray(raw.knowledgeNodeIds, 'knowledgeNodeIds'),
		questionCount: requireNumber(raw.questionCount, 'questionCount'),
		score: parseOptionalNumber(raw.score, 'score'),
		maxScore: parseOptionalNumber(raw.maxScore, 'maxScore'),
		completedAt: parseOptionalString(raw.completedAt, 'completedAt'),
		createdAt: requireString(raw.createdAt, 'createdAt'),
		updatedAt: requireString(raw.updatedAt, 'updatedAt'),
	};
}

function parseAssessmentList(raw: unknown): Assessment[] {
	if (!Array.isArray(raw)) {
		throw invalidResponse('评估列表应当是数组');
	}
	const items: unknown[] = raw;
	return items.map((item: unknown) => parseAssessment(item));
}

function parseQuestionKind(value: unknown): QuestionKind {
	if (typeof value !== 'string' || !QUESTION_KINDS.includes(value as QuestionKind)) {
		throw invalidResponse(`题目 kind 取值非法：${String(value)}`);
	}
	return value as QuestionKind;
}

/** 解析作答视图里的题目。**不读取**正确答案——后端也不会下发它。 */
function parseAssessmentQuestion(raw: unknown): AssessmentQuestion {
	if (!isRecord(raw)) {
		throw invalidResponse('题目数据应当是对象');
	}
	return {
		id: requireString(raw.id, 'id'),
		position: requireNumber(raw.position, 'position'),
		kind: parseQuestionKind(raw.kind),
		prompt: requireString(raw.prompt, 'prompt'),
		options: requireStringArray(raw.options, 'options'),
		points: requireNumber(raw.points, 'points'),
	};
}

function parseAssessmentDetail(raw: unknown): AssessmentDetail {
	if (!isRecord(raw)) {
		throw invalidResponse('评估详情应当是对象');
	}
	if (!Array.isArray(raw.questions)) {
		throw invalidResponse('评估详情的 questions 应当是数组');
	}
	const questions: unknown[] = raw.questions;
	return {
		assessment: parseAssessment(raw.assessment),
		questions: questions.map((item: unknown) => parseAssessmentQuestion(item)),
	};
}

function parseQuestionResult(raw: unknown): AssessmentQuestionResult {
	if (!isRecord(raw)) {
		throw invalidResponse('题目结果应当是对象');
	}
	if (typeof raw.isCorrect !== 'boolean') {
		throw invalidResponse('isCorrect 应当是布尔值');
	}
	return {
		questionId: requireString(raw.questionId, 'questionId'),
		position: requireNumber(raw.position, 'position'),
		kind: parseQuestionKind(raw.kind),
		prompt: requireString(raw.prompt, 'prompt'),
		options: requireStringArray(raw.options, 'options'),
		correctIndex: requireNumber(raw.correctIndex, 'correctIndex'),
		selectedIndex: requireNumber(raw.selectedIndex, 'selectedIndex'),
		isCorrect: raw.isCorrect,
		points: requireNumber(raw.points, 'points'),
		pointsAwarded: requireNumber(raw.pointsAwarded, 'pointsAwarded'),
		explanation: typeof raw.explanation === 'string' ? raw.explanation : undefined,
		source:
			isRecord(raw.source) && Array.isArray(raw.source.citations)
				? { citations: raw.source.citations.map(parseMentorCitation) }
				: null,
	};
}

function parseAssessmentResult(raw: unknown): AssessmentResult {
	if (!isRecord(raw)) {
		throw invalidResponse('评估结果应当是对象');
	}
	if (!Array.isArray(raw.questions)) {
		throw invalidResponse('评估结果的 questions 应当是数组');
	}
	const questions: unknown[] = raw.questions;
	return {
		assessment: parseAssessment(raw.assessment),
		questions: questions.map((item: unknown) => parseQuestionResult(item)),
	};
}

/** 只发送调用方显式提供的字段。 */
function assessmentRequestBody(draft: AssessmentDraft | AssessmentPatch): Record<string, unknown> {
	const source = draft as Record<string, unknown>;
	const body: Record<string, unknown> = {};
	for (const field of [
		'projectId',
		'title',
		'description',
		'kind',
		'knowledgeNodeIds',
		'questions',
	]) {
		if (source[field] !== undefined) {
			body[field] = source[field];
		}
	}
	return body;
}

/** 列出当前账号的评估，可按项目与状态过滤。 */
export async function listAssessments(options: AssessmentQueryOptions = {}): Promise<Assessment[]> {
	const raw = await requestLearning({
		method: 'GET',
		path: '/assessments',
		query: { projectId: options.projectId, status: options.status },
	});
	return parseAssessmentList(raw);
}

/** 评估详情（作答视图）。不存在或不属于当前账号时返回 `null`。 */
export async function getAssessmentDetail(assessmentId: string): Promise<AssessmentDetail | null> {
	try {
		const raw = await requestLearning({
			method: 'GET',
			path: `/assessments/${encodeURIComponent(assessmentId)}`,
		});
		return parseAssessmentDetail(raw);
	} catch (error) {
		if (error instanceof ApiRequestError && error.status === 404) {
			return null;
		}
		throw error;
	}
}

/** 创建评估（草稿）。 */
export async function createAssessment(draft: AssessmentDraft): Promise<Assessment> {
	const raw = await requestLearning({
		method: 'POST',
		path: '/assessments',
		body: assessmentRequestBody(draft),
	});
	return parseAssessment(raw);
}

/** 更新评估（仅草稿）。 */
export async function updateAssessment(
	assessmentId: string,
	patch: AssessmentPatch,
): Promise<Assessment> {
	const raw = await requestLearning({
		method: 'PATCH',
		path: `/assessments/${encodeURIComponent(assessmentId)}`,
		body: assessmentRequestBody(patch),
	});
	return parseAssessment(raw);
}

/** 删除评估及其作答。 */
export async function deleteAssessment(assessmentId: string): Promise<void> {
	await requestLearning({
		method: 'DELETE',
		path: `/assessments/${encodeURIComponent(assessmentId)}`,
	});
}

/** 提交作答。必须覆盖全部题目。 */
export async function submitAssessment(
	assessmentId: string,
	answers: { questionId: string; selectedIndex: number }[],
): Promise<AssessmentResult> {
	const raw = await requestLearning({
		method: 'POST',
		path: `/assessments/${encodeURIComponent(assessmentId)}/submit`,
		body: { answers },
	});
	return parseAssessmentResult(raw);
}

/**
 * 查看结果。
 *
 * 未提交的评估没有结果（409 `conflict`），这里映射为 `null`——调用方据此
 * 区分「还没做」与「取数失败」，而不是把冲突当成错误页。
 */
export async function getAssessmentResult(assessmentId: string): Promise<AssessmentResult | null> {
	try {
		const raw = await requestLearning({
			method: 'GET',
			path: `/assessments/${encodeURIComponent(assessmentId)}/result`,
		});
		return parseAssessmentResult(raw);
	} catch (error) {
		if (error instanceof ApiRequestError && error.status === 409) {
			return null;
		}
		throw error;
	}
}

/* --------------------------------- 活动 --------------------------------- */

const ACTIVITY_KINDS: readonly ActivityKind[] = [
	'project',
	'resource',
	'task',
	'knowledge',
	'assessment',
];

/**
 * 解析一条活动。
 *
 * `projectId` 可以为 `null`（没有项目上下文的资源操作）；`projectName` 是发生时的
 * 快照——项目删除后仍然展示它，而不是去解析一个已经不存在的 id。
 */
function parseActivity(raw: unknown): ActivityEvent {
	if (!isRecord(raw)) {
		throw invalidResponse('活动数据应当是对象');
	}
	const { kind } = raw;
	if (typeof kind !== 'string' || !ACTIVITY_KINDS.includes(kind as ActivityKind)) {
		throw invalidResponse(`活动 kind 取值非法：${String(kind)}`);
	}
	const projectId =
		raw.projectId === undefined || raw.projectId === null
			? null
			: requireString(raw.projectId, 'projectId');
	return {
		id: requireString(raw.id, 'id'),
		projectId,
		projectName: parseOptionalString(raw.projectName, 'projectName'),
		kind: kind as ActivityKind,
		title: requireString(raw.title, 'title'),
		detail: requireString(raw.detail, 'detail'),
		occurredAt: requireString(raw.occurredAt, 'occurredAt'),
		outcome: parseOptionalString(raw.outcome, 'outcome'),
		relatedId: parseOptionalString(raw.relatedId, 'relatedId'),
	};
}

function parseActivityList(raw: unknown): ActivityEvent[] {
	if (!Array.isArray(raw)) {
		throw invalidResponse('活动列表应当是数组');
	}
	const items: unknown[] = raw;
	return items.map((item: unknown) => parseActivity(item));
}

/** 列出当前账号的活动（按发生时间倒序，支持项目过滤与条数上限）。 */
export async function listActivities(options: ActivityQueryOptions = {}): Promise<ActivityEvent[]> {
	const raw = await requestLearning({
		method: 'GET',
		path: '/activities',
		query: {
			projectId: options.projectId,
			limit: options.limit === undefined ? undefined : String(options.limit),
		},
	});
	return parseActivityList(raw);
}

/* ------------------------------- 学习计划 ------------------------------- */

const PLAN_TASK_STATUSES: readonly TaskStatus[] = ['todo', 'in-progress', 'done'];
const PLAN_TASK_PRIORITIES: readonly LearningTask['priority'][] = ['low', 'normal', 'high'];

function parsePlanStatus(value: unknown): TaskStatus {
	if (typeof value !== 'string' || !PLAN_TASK_STATUSES.includes(value as TaskStatus)) {
		throw invalidResponse(`任务 status 取值非法：${String(value)}`);
	}
	return value as TaskStatus;
}

function parsePlanPriority(value: unknown): LearningTask['priority'] {
	if (
		typeof value !== 'string' ||
		!PLAN_TASK_PRIORITIES.includes(value as LearningTask['priority'])
	) {
		throw invalidResponse(`任务 priority 取值非法：${String(value)}`);
	}
	return value as LearningTask['priority'];
}

/** 计划里展示的任务信息：由任务侧派生，不缓存。 */
function parsePlanTaskInfo(raw: unknown): PlanTaskInfo {
	if (!isRecord(raw)) {
		throw invalidResponse('计划任务应当是对象');
	}
	return {
		taskId: requireString(raw.taskId, 'taskId'),
		projectId: requireString(raw.projectId, 'projectId'),
		projectName: requireString(raw.projectName, 'projectName'),
		title: requireString(raw.title, 'title'),
		status: parsePlanStatus(raw.status),
		priority: parsePlanPriority(raw.priority),
		dueDate: parseOptionalString(raw.dueDate, 'dueDate'),
		estimatedMinutes: requireNumber(raw.estimatedMinutes, 'estimatedMinutes'),
		completedAt: parseOptionalString(raw.completedAt, 'completedAt'),
	};
}

function parsePlanEntry(raw: unknown): PlanEntry {
	if (!isRecord(raw)) {
		throw invalidResponse('计划安排应当是对象');
	}
	const info = parsePlanTaskInfo(raw);
	return {
		id: requireString(raw.id, 'id'),
		plannedDate: requireString(raw.plannedDate, 'plannedDate'),
		...info,
	};
}

function parsePlanCandidate(raw: unknown): PlanTaskCandidate {
	return parsePlanTaskInfo(raw);
}

function parsePlanSummary(raw: unknown): PlanSummary {
	if (!isRecord(raw)) {
		throw invalidResponse('计划摘要应当是对象');
	}
	const rate = raw.completionRate;
	if (rate !== null && rate !== undefined && typeof rate !== 'number') {
		throw invalidResponse('completionRate 应当是数字或 null');
	}
	return {
		asOf: requireString(raw.asOf, 'asOf'),
		duePlanned: requireNumber(raw.duePlanned, 'duePlanned'),
		dueCompleted: requireNumber(raw.dueCompleted, 'dueCompleted'),
		duePlannedMinutes: requireNumber(raw.duePlannedMinutes, 'duePlannedMinutes'),
		dueCompletedMinutes: requireNumber(raw.dueCompletedMinutes, 'dueCompletedMinutes'),
		overdue: requireNumber(raw.overdue, 'overdue'),
		futurePlanned: requireNumber(raw.futurePlanned, 'futurePlanned'),
		completionRate: rate === null || rate === undefined ? null : rate,
	};
}

function parsePlanView(raw: unknown): PlanView {
	if (!isRecord(raw)) {
		throw invalidResponse('计划数据应当是对象');
	}
	if (!Array.isArray(raw.entries) || !Array.isArray(raw.unscheduledTasks)) {
		throw invalidResponse('计划列表应当是数组');
	}
	const entries: unknown[] = raw.entries;
	const candidates: unknown[] = raw.unscheduledTasks;
	return {
		entries: entries.map((item: unknown) => parsePlanEntry(item)),
		summary: parsePlanSummary(raw.summary),
		unscheduledTasks: candidates.map((item: unknown) => parsePlanCandidate(item)),
		reviewEntries: Array.isArray(raw.reviewEntries)
			? raw.reviewEntries.map((item: unknown) => parsePlanReviewEntry(item))
			: [],
	};
}

function parseQuestionBankReview(raw: unknown): QuestionBankReview {
	if (!isRecord(raw)) {
		throw invalidResponse('复习条目应当是对象');
	}
	return {
		id: requireString(raw.id, 'id'),
		bankItemId: requireString(raw.bankItemId, 'bankItemId'),
		projectId: requireString(raw.projectId, 'projectId'),
		title: typeof raw.title === 'string' ? raw.title : '',
		plannedDate: requireString(raw.plannedDate, 'plannedDate'),
		attemptCount: typeof raw.attemptCount === 'number' ? raw.attemptCount : 0,
		lastCorrect: typeof raw.lastCorrect === 'boolean' ? raw.lastCorrect : undefined,
	};
}

export function parsePlanReviewEntry(raw: unknown): PlanReviewEntry {
	const review = parseQuestionBankReview(raw);
	return {
		id: review.id,
		bankItemId: review.bankItemId,
		projectId: review.projectId,
		title: review.title,
		plannedDate: review.plannedDate,
		attemptCount: review.attemptCount,
		lastCorrect: review.lastCorrect,
	};
}

function parseQuestionBankItem(raw: unknown): QuestionBankItem {
	if (!isRecord(raw)) {
		throw invalidResponse('题库条目应当是对象');
	}
	if (!Array.isArray(raw.options) || !Array.isArray(raw.attempts)) {
		throw invalidResponse('题库条目格式不正确');
	}
	return {
		id: requireString(raw.id, 'id'),
		projectId: requireString(raw.projectId, 'projectId'),
		assessmentId: typeof raw.assessmentId === 'string' ? raw.assessmentId : undefined,
		assessmentQuestionId:
			typeof raw.assessmentQuestionId === 'string' ? raw.assessmentQuestionId : undefined,
		prompt: requireString(raw.prompt, 'prompt'),
		options: raw.options.map((option) => requireString(option, 'option')),
		kind: parseQuestionKind(raw.kind),
		origin: raw.origin === 'import' ? 'import' : 'assessment',
		originalSelectedIndex:
			typeof raw.originalSelectedIndex === 'number' ? raw.originalSelectedIndex : undefined,
		originalAnsweredAt:
			typeof raw.originalAnsweredAt === 'string' ? raw.originalAnsweredAt : undefined,
		knowledgeNodeIds: Array.isArray(raw.knowledgeNodeIds)
			? raw.knowledgeNodeIds.map((id) => requireString(id, 'knowledgeNodeId'))
			: [],
		revealed: raw.revealed === true,
		correctIndex: typeof raw.correctIndex === 'number' ? raw.correctIndex : undefined,
		explanation: typeof raw.explanation === 'string' ? raw.explanation : undefined,
		source:
			isRecord(raw.source) && Array.isArray(raw.source.citations)
				? { citations: raw.source.citations.map(parseMentorCitation) }
				: null,
		attempts: raw.attempts.map((attempt) => {
			if (!isRecord(attempt)) {
				throw invalidResponse('复练记录应当是对象');
			}
			return {
				id: requireString(attempt.id, 'id'),
				selectedIndex: requireNumber(attempt.selectedIndex, 'selectedIndex'),
				isCorrect: attempt.isCorrect === true,
				answeredAt: requireString(attempt.answeredAt, 'answeredAt'),
			};
		}),
		review: isRecord(raw.review) ? parseQuestionBankReview(raw.review) : null,
		createdAt: requireString(raw.createdAt, 'createdAt'),
		updatedAt: requireString(raw.updatedAt, 'updatedAt'),
	};
}

function parseImportRow(raw: unknown): QuestionImportRow {
	if (!isRecord(raw)) {
		throw invalidResponse('导入行应当是对象');
	}
	const status = raw.status;
	if (
		status !== 'importable' &&
		status !== 'duplicate' &&
		status !== 'invalid' &&
		status !== 'imported'
	) {
		throw invalidResponse('导入行状态不正确');
	}
	return {
		line: requireNumber(raw.line, 'line'),
		status,
		prompt: typeof raw.prompt === 'string' ? raw.prompt : '',
		options: Array.isArray(raw.options)
			? raw.options.map((option) => requireString(option, 'option'))
			: [],
		correctIndex: typeof raw.correctIndex === 'number' ? raw.correctIndex : undefined,
		reason: typeof raw.reason === 'string' ? raw.reason : undefined,
		message: typeof raw.message === 'string' ? raw.message : undefined,
	};
}

function parseImportRows(raw: unknown): QuestionImportRow[] {
	if (!Array.isArray(raw)) {
		throw invalidResponse('导入行列表格式不正确');
	}
	return raw.map(parseImportRow);
}

export async function collectQuestion(
	assessmentId: string,
	questionId: string,
): Promise<QuestionBankItem> {
	return parseQuestionBankItem(
		await requestLearning({
			method: 'POST',
			path: '/question-bank/items',
			body: { assessmentId, questionId },
		}),
	);
}

export async function listQuestionBankItems(
	projectId?: string,
	nodeId?: string,
): Promise<QuestionBankItem[]> {
	const raw = await requestLearning({
		method: 'GET',
		path: '/question-bank/items',
		query: { projectId, nodeId },
	});
	if (!isRecord(raw) || !Array.isArray(raw.items)) {
		throw invalidResponse('题库列表格式不正确');
	}
	return raw.items.map((item) => parseQuestionBankItem(item));
}

export async function previewQuestionBankImport(
	projectId: string,
	file: Blob,
): Promise<QuestionImportPreview> {
	const raw = await requestLearning({
		method: 'POST',
		path: '/question-bank/imports/preview',
		query: { projectId },
		binaryBody: file,
		contentType: 'text/csv',
	});
	if (!isRecord(raw)) {
		throw invalidResponse('导入预览应当是对象');
	}
	return {
		total: requireNumber(raw.total, 'total'),
		importable: requireNumber(raw.importable, 'importable'),
		duplicate: requireNumber(raw.duplicate, 'duplicate'),
		invalid: requireNumber(raw.invalid, 'invalid'),
		rows: parseImportRows(raw.rows),
	};
}

export async function confirmQuestionBankImport(
	projectId: string,
	file: Blob,
): Promise<QuestionImportResult> {
	const raw = await requestLearning({
		method: 'POST',
		path: '/question-bank/imports',
		query: { projectId },
		binaryBody: file,
		contentType: 'text/csv',
	});
	if (!isRecord(raw)) {
		throw invalidResponse('导入结果应当是对象');
	}
	return {
		total: requireNumber(raw.total, 'total'),
		imported: requireNumber(raw.imported, 'imported'),
		duplicate: requireNumber(raw.duplicate, 'duplicate'),
		invalid: requireNumber(raw.invalid, 'invalid'),
		rows: parseImportRows(raw.rows),
	};
}

export async function setQuestionBankItemNodes(
	itemId: string,
	knowledgeNodeIds: string[],
): Promise<QuestionBankItem> {
	return parseQuestionBankItem(
		await requestLearning({
			method: 'PUT',
			path: `/question-bank/items/${encodeURIComponent(itemId)}/nodes`,
			body: { knowledgeNodeIds },
		}),
	);
}

export async function getQuestionBankItem(itemId: string): Promise<QuestionBankItem> {
	return parseQuestionBankItem(
		await requestLearning({
			method: 'GET',
			path: `/question-bank/items/${encodeURIComponent(itemId)}`,
		}),
	);
}

export async function submitPracticeAttempt(
	itemId: string,
	selectedIndex: number,
): Promise<QuestionBankAttempt> {
	const raw = await requestLearning({
		method: 'POST',
		path: `/question-bank/items/${encodeURIComponent(itemId)}/attempts`,
		body: { selectedIndex },
	});
	if (!isRecord(raw)) {
		throw invalidResponse('复练结果应当是对象');
	}
	return {
		id: requireString(raw.id, 'id'),
		selectedIndex: requireNumber(raw.selectedIndex, 'selectedIndex'),
		isCorrect: raw.isCorrect === true,
		answeredAt: requireString(raw.answeredAt, 'answeredAt'),
	};
}

export async function addReviewItem(
	bankItemId: string,
	plannedDate?: string,
): Promise<QuestionBankReview> {
	return parseQuestionBankReview(
		await requestLearning({
			method: 'POST',
			path: '/review-items',
			body: { bankItemId, plannedDate },
		}),
	);
}

export async function rescheduleReviewItem(
	reviewId: string,
	plannedDate: string,
): Promise<QuestionBankReview> {
	return parseQuestionBankReview(
		await requestLearning({
			method: 'PATCH',
			path: `/review-items/${encodeURIComponent(reviewId)}`,
			body: { plannedDate },
		}),
	);
}

/** 区间查询：安排 + 摘要 + 未安排候选。 */
export async function listPlan(options: PlanQueryOptions): Promise<PlanView> {
	const raw = await requestLearning({
		method: 'GET',
		path: '/plan',
		query: { from: options.from, to: options.to, today: options.today },
	});
	return parsePlanView(raw);
}

/** 安排任务。重复安排返回 409，已完成任务返回 422。 */
export async function scheduleTask(taskId: string, plannedDate: string): Promise<PlanEntry> {
	const raw = await requestLearning({
		method: 'POST',
		path: '/plan/entries',
		body: { taskId, plannedDate },
	});
	return parsePlanEntry(raw);
}

/** 移动安排日期。 */
export async function movePlanEntry(entryId: string, plannedDate: string): Promise<PlanEntry> {
	const raw = await requestLearning({
		method: 'PATCH',
		path: `/plan/entries/${encodeURIComponent(entryId)}`,
		body: { plannedDate },
	});
	return parsePlanEntry(raw);
}

/** 取消安排；任务保留。 */
export async function unschedulePlanEntry(entryId: string): Promise<void> {
	await requestLearning({
		method: 'DELETE',
		path: `/plan/entries/${encodeURIComponent(entryId)}`,
	});
}

function parseAnswerScope(raw: unknown): MentorAnswerScope | undefined {
	if (raw === undefined || raw === null) return undefined;
	if (raw !== 'general' && raw !== 'project' && raw !== 'selected') {
		throw invalidResponse(`answerScope 取值非法：${String(raw)}`);
	}
	return raw;
}

function parseTeachingApproach(raw: unknown): MentorTeachingApproach | undefined {
	if (raw === undefined || raw === null) return undefined;
	if (raw !== 'auto' && raw !== 'direct' && raw !== 'hint' && raw !== 'guided') {
		throw invalidResponse(`teachingApproach 取值非法：${String(raw)}`);
	}
	return raw;
}

function parseMentorRetrieval(raw: unknown): MentorRetrieval | undefined {
	if (!isRecord(raw)) return undefined;
	const scope = parseAnswerScope(raw.scope);
	if (!scope) return undefined;
	return {
		scope,
		searchedResources: typeof raw.searchedResources === 'number' ? raw.searchedResources : 0,
		searchedParagraphs: typeof raw.searchedParagraphs === 'number' ? raw.searchedParagraphs : 0,
		evidenceParagraphs:
			typeof raw.evidenceParagraphs === 'number' ? raw.evidenceParagraphs : undefined,
		unreadable: Array.isArray(raw.unreadable)
			? raw.unreadable.filter(isRecord).map((item) => ({
					resourceId: String(item.resourceId ?? ''),
					reason: String(item.reason ?? ''),
				}))
			: [],
		unavailableSelected: Array.isArray(raw.unavailableSelected)
			? raw.unavailableSelected.map((id) => String(id))
			: [],
		partial: raw.partial === true,
		reasons: Array.isArray(raw.reasons) ? raw.reasons.map((reason) => String(reason)) : [],
	};
}

function parseMentorCitation(raw: unknown): MentorCitation {
	if (!isRecord(raw)) {
		throw invalidResponse('引用应当是对象');
	}
	return {
		resourceId: requireString(raw.resourceId, 'resourceId'),
		paragraphId: requireString(raw.paragraphId, 'paragraphId'),
		quote: requireString(raw.quote, 'quote'),
		sourceName: typeof raw.sourceName === 'string' ? raw.sourceName : '',
		page: typeof raw.page === 'number' ? raw.page : undefined,
		available: typeof raw.available === 'boolean' ? raw.available : undefined,
	};
}

function parseMentorSession(raw: unknown): MentorSessionSummary {
	if (!isRecord(raw)) {
		throw invalidResponse('导师会话应当是对象');
	}
	return {
		id: requireString(raw.id, 'id'),
		projectId: requireString(raw.projectId, 'projectId'),
		projectName: requireString(raw.projectName, 'projectName'),
		title: requireString(raw.title, 'title'),
		projectAvailable: raw.projectAvailable !== false,
		archivedAt: typeof raw.archivedAt === 'string' ? raw.archivedAt : null,
		selectedResourceIds: Array.isArray(raw.selectedResourceIds)
			? raw.selectedResourceIds.map((id) => requireString(id, 'selectedResourceIds'))
			: [],
		createdAt: requireString(raw.createdAt, 'createdAt'),
		updatedAt: requireString(raw.updatedAt, 'updatedAt'),
	};
}

function parseMentorToolCall(raw: unknown): MentorToolCall {
	if (!isRecord(raw)) {
		throw invalidResponse('工具调用应当是对象');
	}
	return {
		id: requireString(raw.id, 'id'),
		name: requireString(raw.name, 'name'),
		status: requireString(raw.status, 'status'),
		inputSummary: typeof raw.inputSummary === 'string' ? raw.inputSummary : '',
		resultSummary: typeof raw.resultSummary === 'string' ? raw.resultSummary : '',
		durationMs: typeof raw.durationMs === 'number' ? raw.durationMs : 0,
	};
}

function parseMentorSuggestionBlock(raw: unknown): MentorSuggestionBlock | undefined {
	if (raw === null || raw === undefined) return undefined;
	if (!isRecord(raw) || !Array.isArray(raw.items)) {
		throw invalidResponse('导师建议块格式无效');
	}
	const status = requireString(raw.status, 'status');
	if (status !== 'ok' && status !== 'empty' && status !== 'failed') {
		throw invalidResponse(`导师建议块 status 非法：${status}`);
	}
	const dateBasis = requireString(raw.dateBasis, 'dateBasis');
	if (dateBasis !== 'client' && dateBasis !== 'server') {
		throw invalidResponse(`导师建议块 dateBasis 非法：${dateBasis}`);
	}
	return {
		asOf: requireString(raw.asOf, 'asOf'),
		dateBasis,
		status,
		items: raw.items.map((item) => {
			if (!isRecord(item)) throw invalidResponse('导师建议项格式无效');
			const targetType = requireString(item.targetType, 'targetType');
			if (!['review', 'task', 'knowledge_node'].includes(targetType)) {
				throw invalidResponse(`导师建议目标非法：${targetType}`);
			}
			return {
				code: requireString(item.code, 'code'),
				targetType: targetType as MentorSuggestionItem['targetType'],
				targetId: requireString(item.targetId, 'targetId'),
				title: requireString(item.title, 'title'),
				reason: requireString(item.reason, 'reason'),
				facts: isRecord(item.facts) ? item.facts : {},
			};
		}),
		truncated: raw.truncated === true,
		emptyReason: typeof raw.emptyReason === 'string' ? raw.emptyReason : undefined,
	};
}

function parseMentorMessage(raw: unknown): MentorMessage {
	if (!isRecord(raw)) {
		throw invalidResponse('导师消息应当是对象');
	}
	const status = requireString(raw.status, 'status');
	if (!['complete', 'streaming', 'interrupted', 'failed'].includes(status)) {
		throw invalidResponse(`消息 status 取值非法：${status}`);
	}
	const role = requireString(raw.role, 'role');
	if (role !== 'user' && role !== 'assistant' && role !== 'system') {
		throw invalidResponse(`消息 role 取值非法：${role}`);
	}
	if (!Array.isArray(raw.toolCalls)) {
		throw invalidResponse('toolCalls 应当是数组');
	}
	return {
		id: requireString(raw.id, 'id'),
		role,
		content: requireString(raw.content, 'content'),
		status: status as MentorMessageStatus,
		errorCode: typeof raw.errorCode === 'string' ? raw.errorCode : undefined,
		toolCalls: raw.toolCalls.map(parseMentorToolCall),
		citations: Array.isArray(raw.citations) ? raw.citations.map(parseMentorCitation) : [],
		answerScope: parseAnswerScope(raw.answerScope),
		teachingApproach: parseTeachingApproach(raw.teachingApproach),
		answerResourceIds: Array.isArray(raw.answerResourceIds)
			? raw.answerResourceIds.map((id) => requireString(id, 'answerResourceIds'))
			: [],
		answerFocusResourceId:
			typeof raw.answerFocusResourceId === 'string' ? raw.answerFocusResourceId : undefined,
		answerFocusParagraphId:
			typeof raw.answerFocusParagraphId === 'string' ? raw.answerFocusParagraphId : undefined,
		suggestions: parseMentorSuggestionBlock(raw.suggestions),
		retrieval: parseMentorRetrieval(raw.retrieval),
		createdAt: requireString(raw.createdAt, 'createdAt'),
		completedAt: typeof raw.completedAt === 'string' ? raw.completedAt : undefined,
	};
}

export async function listMentorSessions(
	options: { projectId?: string; limit?: number; status?: 'active' | 'archived' } = {},
): Promise<MentorSessionSummary[]> {
	const raw = await requestLearning({
		method: 'GET',
		path: '/mentor/sessions',
		query: {
			projectId: options.projectId,
			limit: options.limit === undefined ? undefined : String(options.limit),
			status: options.status,
		},
	});
	if (!isRecord(raw) || !Array.isArray(raw.items)) {
		throw invalidResponse('导师会话列表格式不正确');
	}
	return raw.items.map(parseMentorSession);
}

export async function createMentorSession(
	projectId: string,
	title?: string,
): Promise<MentorSessionSummary> {
	return parseMentorSession(
		await requestLearning({
			method: 'POST',
			path: '/mentor/sessions',
			body: { projectId, title },
		}),
	);
}

export async function getMentorSession(sessionId: string): Promise<MentorSessionSummary | null> {
	try {
		return parseMentorSession(
			await requestLearning({
				method: 'GET',
				path: `/mentor/sessions/${encodeURIComponent(sessionId)}`,
			}),
		);
	} catch (error) {
		if (error instanceof ApiRequestError && error.status === 404) {
			return null;
		}
		throw error;
	}
}

export async function listMentorMessages(
	sessionId: string,
	options: { before?: string; limit?: number } = {},
): Promise<MentorMessagePage> {
	const raw = await requestLearning({
		method: 'GET',
		path: `/mentor/sessions/${encodeURIComponent(sessionId)}/messages`,
		query: {
			before: options.before,
			limit: options.limit === undefined ? undefined : String(options.limit),
		},
	});
	if (!isRecord(raw) || !Array.isArray(raw.items)) {
		throw invalidResponse('导师消息分页格式不正确');
	}
	return {
		items: raw.items.map(parseMentorMessage),
		hasMore: raw.hasMore === true,
		nextBefore: typeof raw.nextBefore === 'string' ? raw.nextBefore : undefined,
		running: raw.running === true,
	};
}

export async function setMentorSessionResources(
	sessionId: string,
	resourceIds: string[],
): Promise<MentorSessionSummary> {
	return parseMentorSession(
		await requestLearning({
			method: 'PUT',
			path: `/mentor/sessions/${encodeURIComponent(sessionId)}/resources`,
			body: { resourceIds },
		}),
	);
}

export async function getResourceSegment(
	resourceId: string,
	paragraphId: string,
	projectId: string,
): Promise<ResourceSegment> {
	const raw = await requestLearning({
		method: 'GET',
		path: `/resources/${encodeURIComponent(resourceId)}/segments/${encodeURIComponent(paragraphId)}`,
		query: { projectId },
	});
	if (!isRecord(raw)) {
		throw invalidResponse('原文段落应当是对象');
	}
	return {
		resourceId: requireString(raw.resourceId, 'resourceId'),
		resourceTitle: requireString(raw.resourceTitle, 'resourceTitle'),
		paragraphId: requireString(raw.paragraphId, 'paragraphId'),
		text: requireString(raw.text, 'text'),
		sourceName: requireString(raw.sourceName, 'sourceName'),
		page: typeof raw.page === 'number' ? raw.page : undefined,
	};
}

export async function getResourceText(
	resourceId: string,
	projectId: string,
): Promise<ResourceText> {
	const raw = await requestLearning({
		method: 'GET',
		path: `/resources/${encodeURIComponent(resourceId)}/text`,
		query: { projectId },
	});
	if (!isRecord(raw)) {
		throw invalidResponse('阅读文本应当是对象');
	}
	const kind =
		raw.kind === 'pdf' ? 'pdf' : raw.kind === 'text' ? 'text' : raw.kind === 'web' ? 'web' : null;
	if (!kind || !Array.isArray(raw.paragraphs)) {
		throw invalidResponse('阅读文本格式不正确');
	}
	const webCoverage = isRecord(raw.webCoverage)
		? {
				htmlBytes: requireNumber(raw.webCoverage.htmlBytes, 'webCoverage.htmlBytes'),
				textChars: requireNumber(raw.webCoverage.textChars, 'webCoverage.textChars'),
				paragraphCount: requireNumber(
					raw.webCoverage.paragraphCount,
					'webCoverage.paragraphCount',
				),
				characterLimit: requireNumber(
					raw.webCoverage.characterLimit,
					'webCoverage.characterLimit',
				),
				paragraphLimit: requireNumber(
					raw.webCoverage.paragraphLimit,
					'webCoverage.paragraphLimit',
				),
				truncated: requireBoolean(raw.webCoverage.truncated, 'webCoverage.truncated'),
				truncationReason:
					typeof raw.webCoverage.truncationReason === 'string'
						? raw.webCoverage.truncationReason
						: undefined,
			}
		: undefined;
	const coverage = isRecord(raw.coverage)
		? {
				pageCount: requireNumber(raw.coverage.pageCount, 'pageCount'),
				pagesProcessed: requireNumber(raw.coverage.pagesProcessed, 'pagesProcessed'),
				textChars: requireNumber(raw.coverage.textChars, 'textChars'),
				truncated: requireBoolean(raw.coverage.truncated, 'coverage.truncated'),
				truncationReason:
					typeof raw.coverage.truncationReason === 'string'
						? raw.coverage.truncationReason
						: undefined,
			}
		: undefined;
	return {
		resourceId: requireString(raw.resourceId, 'resourceId'),
		resourceTitle: requireString(raw.resourceTitle, 'resourceTitle'),
		sourceName: requireString(raw.sourceName, 'sourceName'),
		kind,
		paragraphs: raw.paragraphs.map((item) => {
			if (!isRecord(item)) throw invalidResponse('阅读段落格式不正确');
			return {
				paragraphId: requireString(item.paragraphId, 'paragraphId'),
				text: requireString(item.text, 'text'),
				page: typeof item.page === 'number' ? item.page : undefined,
				continues: item.continues === true,
			};
		}),
		pageCount: typeof raw.pageCount === 'number' ? raw.pageCount : undefined,
		truncated: requireBoolean(raw.truncated, 'truncated'),
		coverage,
		webCoverage,
	};
}

export async function archiveMentorSession(sessionId: string): Promise<MentorSessionSummary> {
	return parseMentorSession(
		await requestLearning({
			method: 'POST',
			path: `/mentor/sessions/${encodeURIComponent(sessionId)}/archive`,
		}),
	);
}

export async function restoreMentorSession(sessionId: string): Promise<MentorSessionSummary> {
	return parseMentorSession(
		await requestLearning({
			method: 'POST',
			path: `/mentor/sessions/${encodeURIComponent(sessionId)}/restore`,
		}),
	);
}

export async function deleteMentorSession(sessionId: string): Promise<void> {
	await requestLearning({
		method: 'DELETE',
		path: `/mentor/sessions/${encodeURIComponent(sessionId)}`,
	});
}

export async function interruptMentorSession(sessionId: string): Promise<void> {
	await requestLearning({
		method: 'POST',
		path: `/mentor/sessions/${encodeURIComponent(sessionId)}/interrupt`,
	});
}

function parseMentorEvent(event: string, data: unknown): MentorStreamEvent {
	if (!isRecord(data)) {
		throw invalidResponse('导师事件数据应当是对象');
	}
	switch (event) {
		case 'message_start': {
			const reported = Object.prototype.hasOwnProperty.call(data, 'teachingApproach');
			const approach = reported ? parseTeachingApproach(data.teachingApproach) : undefined;
			return {
				type: 'message_start',
				sessionId: requireString(data.sessionId, 'sessionId'),
				userMessageId: requireString(data.userMessageId, 'userMessageId'),
				messageId: requireString(data.messageId, 'messageId'),
				createdAt: requireString(data.createdAt, 'createdAt'),
				teachingApproach: approach ?? null,
				teachingApproachReported: reported,
			};
		}
		case 'suggestions':
			return {
				type: 'suggestions',
				suggestions: parseMentorSuggestionBlock(data) as MentorSuggestionBlock,
			};
		case 'text_delta':
			return {
				type: 'text_delta',
				messageId: requireString(data.messageId, 'messageId'),
				delta: requireString(data.delta, 'delta'),
			};
		case 'tool_start':
			return {
				type: 'tool_start',
				messageId: requireString(data.messageId, 'messageId'),
				toolCallId: requireString(data.toolCallId, 'toolCallId'),
				name: requireString(data.name, 'name'),
				inputSummary: typeof data.inputSummary === 'string' ? data.inputSummary : '',
			};
		case 'tool_end':
			return {
				type: 'tool_end',
				messageId: requireString(data.messageId, 'messageId'),
				toolCallId: requireString(data.toolCallId, 'toolCallId'),
				name: requireString(data.name, 'name'),
				status: requireString(data.status, 'status'),
				resultSummary: typeof data.resultSummary === 'string' ? data.resultSummary : '',
				durationMs: typeof data.durationMs === 'number' ? data.durationMs : 0,
				citations: Array.isArray(data.citations) ? data.citations.map(parseMentorCitation) : [],
			};
		case 'message_end': {
			const status = requireString(data.status, 'status');
			if (status !== 'complete' && status !== 'interrupted') {
				throw invalidResponse(`message_end status 非法：${status}`);
			}
			return {
				type: 'message_end',
				messageId: requireString(data.messageId, 'messageId'),
				status,
				completedAt: typeof data.completedAt === 'string' ? data.completedAt : undefined,
			};
		}
		case 'error':
			return {
				type: 'error',
				messageId: typeof data.messageId === 'string' ? data.messageId : undefined,
				code: requireString(data.code, 'code'),
				message: requireString(data.message, 'message'),
				retryable: data.retryable === true,
			};
		default:
			throw invalidResponse(`未知的导师事件：${event}`);
	}
}

function parseExerciseDraft(raw: unknown): MentorExerciseDraft {
	if (!isRecord(raw)) {
		throw invalidResponse('练习草稿应当是对象');
	}
	const status = requireString(raw.status, 'status');
	if (status !== 'pending' && status !== 'confirmed' && status !== 'invalid') {
		throw invalidResponse(`练习草稿状态非法：${status}`);
	}
	if (!Array.isArray(raw.questions)) {
		throw invalidResponse('questions 应当是数组');
	}
	const questions = raw.questions.map((question) => {
		if (!isRecord(question)) {
			throw invalidResponse('题目应当是对象');
		}
		if (!Array.isArray(question.options)) {
			throw invalidResponse('options 应当是数组');
		}
		return {
			prompt: requireString(question.prompt, 'prompt'),
			options: question.options.map((option) => requireString(option, 'option')),
			correctIndex: typeof question.correctIndex === 'number' ? question.correctIndex : 0,
			explanation: typeof question.explanation === 'string' ? question.explanation : '',
			citations: Array.isArray(question.citations)
				? question.citations.map(parseMentorCitation)
				: [],
		};
	});
	const unreadable = Array.isArray(raw.unreadable)
		? raw.unreadable.filter(isRecord).map((item) => ({
				resourceId: String(item.resourceId ?? ''),
				reason: String(item.reason ?? ''),
				message: typeof item.message === 'string' ? item.message : undefined,
			}))
		: [];
	return {
		id: requireString(raw.id, 'id'),
		sessionId: requireString(raw.sessionId, 'sessionId'),
		projectId: requireString(raw.projectId, 'projectId'),
		status,
		title: requireString(raw.title, 'title'),
		resourceIds: Array.isArray(raw.resourceIds)
			? raw.resourceIds.map((id) => requireString(id, 'resourceIds'))
			: [],
		questions,
		unreadable,
		unavailableResourceIds: Array.isArray(raw.unavailableResourceIds)
			? raw.unavailableResourceIds.map((id) => String(id))
			: [],
		assessmentId:
			typeof raw.assessmentId === 'string' && raw.assessmentId ? raw.assessmentId : undefined,
		createdAt: requireString(raw.createdAt, 'createdAt'),
		updatedAt: requireString(raw.updatedAt, 'updatedAt'),
	};
}

export async function startQuickPractice(
	resourceId: string,
	projectId: string,
	clientRequestId: string,
): Promise<QuickPracticeResult> {
	const raw = await requestLearning({
		method: 'POST',
		path: `/resources/${encodeURIComponent(resourceId)}/quick-practice`,
		body: { projectId, clientRequestId },
	});
	if (!isRecord(raw)) throw new Error('快速练习响应格式不正确');
	const assessmentId = requireString(raw.assessmentId, 'assessmentId');
	if (raw.status !== 'ready') throw new Error('快速练习响应状态不正确');
	return { assessmentId, status: 'ready' };
}

export async function generateMentorExerciseDraft(sessionId: string): Promise<MentorExerciseDraft> {
	return parseExerciseDraft(
		await requestLearning({
			method: 'POST',
			path: `/mentor/sessions/${encodeURIComponent(sessionId)}/exercise-drafts`,
		}),
	);
}

export async function getMentorExerciseDraft(draftId: string): Promise<MentorExerciseDraft> {
	return parseExerciseDraft(
		await requestLearning({
			method: 'GET',
			path: `/mentor/exercise-drafts/${encodeURIComponent(draftId)}`,
		}),
	);
}

export async function confirmMentorExerciseDraft(draftId: string): Promise<MentorExerciseDraft> {
	return parseExerciseDraft(
		await requestLearning({
			method: 'POST',
			path: `/mentor/exercise-drafts/${encodeURIComponent(draftId)}/confirm`,
		}),
	);
}

async function* readMentorStream(response: Response): AsyncGenerator<MentorStreamEvent> {
	if (!response.body) {
		throw invalidResponse('导师流没有响应体');
	}
	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let buffer = '';
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) {
				break;
			}
			buffer += decoder.decode(value, { stream: true });
			let boundary = buffer.indexOf('\n\n');
			while (boundary >= 0) {
				const frame = buffer.slice(0, boundary);
				buffer = buffer.slice(boundary + 2);
				let event = '';
				let data = '';
				for (const line of frame.split('\n')) {
					if (line.startsWith('event: ')) {
						event = line.slice(7);
					} else if (line.startsWith('data: ')) {
						data += line.slice(6);
					}
				}
				if (event && data) {
					yield parseMentorEvent(event, JSON.parse(data) as unknown);
				}
				boundary = buffer.indexOf('\n\n');
			}
		}
	} finally {
		reader.releaseLock();
	}
}

function localTimeZone(): string | undefined {
	try {
		return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
	} catch {
		return undefined;
	}
}

export async function* streamMentorMessage(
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
	const response = await requestEventStream({
		method: 'POST',
		path: `/mentor/sessions/${encodeURIComponent(sessionId)}/messages`,
		body: {
			content,
			clientMessageId: options.clientMessageId,
			answerScope: options.answerScope ?? 'general',
			teachingApproach: options.teachingApproach ?? 'auto',
			clientTimezone: localTimeZone(),
			...(options.focus ? { focus: options.focus } : {}),
		},
		signal: options.signal,
	});
	yield* readMentorStream(response);
}

export async function* retryMentorMessage(
	sessionId: string,
	messageId: string,
	options: { signal?: AbortSignal } = {},
): AsyncGenerator<MentorStreamEvent> {
	const response = await requestEventStream({
		method: 'POST',
		path: `/mentor/sessions/${encodeURIComponent(sessionId)}/messages/${encodeURIComponent(messageId)}/retry`,
		body: { clientTimezone: localTimeZone() },
		signal: options.signal,
	});
	yield* readMentorStream(response);
}

function parseMentorCredential(raw: Record<string, unknown>): MentorCredential | null {
	const id = typeof raw.id === 'string' && raw.id ? raw.id : undefined;
	const provider = typeof raw.provider === 'string' && raw.provider ? raw.provider : undefined;
	const model = typeof raw.model === 'string' && raw.model ? raw.model : undefined;
	if (!id || !provider || !model) return null;
	return {
		id,
		name: typeof raw.name === 'string' && raw.name ? raw.name : provider,
		provider,
		model,
		parameters: isRecord(raw.parameters) ? raw.parameters : {},
		isActive: raw.isActive === true,
		formatVersion: typeof raw.formatVersion === 'number' ? raw.formatVersion : 1,
		keyVersion: typeof raw.keyVersion === 'number' ? raw.keyVersion : 1,
		updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
	};
}

function requireMentorCredential(raw: unknown): MentorCredential {
	if (!isRecord(raw)) throw invalidResponse('凭据元数据应当是对象');
	const credential = parseMentorCredential(raw);
	if (!credential) throw invalidResponse('凭据元数据格式不正确');
	return credential;
}

export async function listMentorCredentials(): Promise<MentorCredentialList> {
	const raw = await requestLearning({
		method: 'GET',
		path: '/mentor/credentials',
	});
	if (!isRecord(raw) || !Array.isArray(raw.items)) {
		throw invalidResponse('凭据列表格式不正确');
	}
	return {
		items: raw.items.filter(isRecord).flatMap((item) => {
			const credential = parseMentorCredential(item);
			return credential ? [credential] : [];
		}),
		activeId: typeof raw.activeId === 'string' ? raw.activeId : undefined,
	};
}

export async function createMentorCredential(
	credential: Record<string, unknown>,
	model: string,
	name?: string,
	parameters: Record<string, unknown> = {},
): Promise<MentorCredential> {
	const raw = await requestLearning({
		method: 'POST',
		path: '/mentor/credentials',
		body: { credential, model, parameters, ...(name ? { name } : {}) },
	});
	return requireMentorCredential(raw);
}

export async function updateMentorCredential(
	credentialId: string,
	credential: Record<string, unknown>,
	model: string,
	name?: string,
	parameters: Record<string, unknown> = {},
): Promise<MentorCredential> {
	const raw = await requestLearning({
		method: 'PATCH',
		path: `/mentor/credentials/${encodeURIComponent(credentialId)}`,
		body: { credential, model, parameters, ...(name ? { name } : {}) },
	});
	return requireMentorCredential(raw);
}

export async function activateMentorCredential(credentialId: string): Promise<MentorCredential> {
	const raw = await requestLearning({
		method: 'POST',
		path: `/mentor/credentials/${encodeURIComponent(credentialId)}/activate`,
	});
	return requireMentorCredential(raw);
}

export async function testMentorCredential(
	credential: Record<string, unknown>,
	model: string,
	parameters: Record<string, unknown> = {},
): Promise<MentorCredentialTestResult> {
	const raw = await requestLearning({
		method: 'POST',
		path: '/mentor/credentials/test',
		body: { credential, model, parameters },
	});
	if (!isRecord(raw)) {
		throw invalidResponse('连接测试结果应当是对象');
	}
	return {
		ok: raw.ok === true,
		latencyMs: typeof raw.latencyMs === 'number' ? raw.latencyMs : 0,
	};
}

export async function deleteMentorCredential(credentialId: string): Promise<void> {
	await requestLearning({
		method: 'DELETE',
		path: `/mentor/credentials/${encodeURIComponent(credentialId)}`,
	});
}

function parseMentorProviderField(raw: Record<string, unknown>): MentorProviderField | null {
	const name = typeof raw.name === 'string' ? raw.name : undefined;
	if (!name) return null;
	return {
		name,
		title: typeof raw.title === 'string' && raw.title ? raw.title : name,
		type: typeof raw.type === 'string' && raw.type ? raw.type : 'string',
		required: raw.required === true,
		secret: raw.secret === true,
		default: raw.default,
		description: typeof raw.description === 'string' ? raw.description : undefined,
	};
}

function parseMentorProvider(raw: Record<string, unknown>): MentorProviderSchema | null {
	const type = typeof raw.type === 'string' && raw.type ? raw.type : undefined;
	if (!type) return null;
	const fields = Array.isArray(raw.fields)
		? raw.fields.filter(isRecord).flatMap((field) => {
				const parsed = parseMentorProviderField(field);
				return parsed ? [parsed] : [];
			})
		: [];
	return {
		type,
		title: typeof raw.title === 'string' && raw.title ? raw.title : type,
		fields,
	};
}

export async function listMentorProviders(): Promise<MentorProviderSchema[]> {
	const raw = await requestLearning({
		method: 'GET',
		path: '/mentor/credentials/providers',
	});
	if (!isRecord(raw) || !Array.isArray(raw.providers)) {
		throw invalidResponse('导师 Provider 列表格式不正确');
	}
	return raw.providers.filter(isRecord).flatMap((item) => {
		const provider = parseMentorProvider(item);
		return provider ? [provider] : [];
	});
}

function parseMentorModelCard(raw: Record<string, unknown>): MentorModelCard | null {
	const name = typeof raw.name === 'string' && raw.name ? raw.name : undefined;
	const status = raw.status;
	if (!name || (status !== 'active' && status !== 'deprecated' && status !== 'sunset')) {
		return null;
	}
	return {
		name,
		label: typeof raw.label === 'string' && raw.label ? raw.label : name,
		status,
		deprecatedAt: typeof raw.deprecatedAt === 'string' ? raw.deprecatedAt : undefined,
		contextSize: typeof raw.contextSize === 'number' ? raw.contextSize : 0,
		outputSize: typeof raw.outputSize === 'number' ? raw.outputSize : 0,
		inputTypes: Array.isArray(raw.inputTypes)
			? raw.inputTypes.filter((item): item is string => typeof item === 'string')
			: [],
		outputTypes: Array.isArray(raw.outputTypes)
			? raw.outputTypes.filter((item): item is string => typeof item === 'string')
			: [],
	};
}

export async function listMentorModels(provider: string): Promise<MentorModelCard[]> {
	const raw = await requestLearning({
		method: 'GET',
		path: '/mentor/credentials/models',
		query: { provider },
	});
	if (!isRecord(raw) || !Array.isArray(raw.models)) {
		throw invalidResponse('模型目录格式不正确');
	}
	return raw.models.filter(isRecord).flatMap((item) => {
		const card = parseMentorModelCard(item);
		return card ? [card] : [];
	});
}
