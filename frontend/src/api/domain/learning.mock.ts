/**
 * 学习领域的 **Mock 实现**。
 *
 * 这里是演示数据集的实现：数据全部来自 `@/mock/learning-data` 的深拷贝，
 * 不发任何网络请求，也不包含任何请求地址。
 *
 * 约定：
 *
 * - 函数一律返回 Promise，保持与真实 API 一致的异步签名；
 * - 演示数据集在模块内复制一份，任务完成等写操作只改这份副本，
 *   因此「工作台」与「任务页」看到的是同一份状态。
 *
 * 本文件只是"数据从哪来"的一种实现；上层统一从 `@/api/domain/learning` 取数，
 * 不感知当前用的是 Mock 还是真实后端。
 */

import { ApiRequestError, invalidInputError } from './errors';
import type {
	ActivityEvent,
	Assessment,
	AssessmentDetail,
	AssessmentDraft,
	AssessmentPatch,
	AssessmentQueryOptions,
	AssessmentQuestion,
	AssessmentQuestionDraft,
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
	MasteryLevel,
	MasterySummary,
	MentorAnswerScope,
	MentorCitation,
	MentorCredential,
	MentorExerciseDraft,
	MentorExerciseUnreadable,
	MentorCredentialList,
	MentorCredentialTestResult,
	MentorMessage,
	MentorMessagePage,
	MentorModelCard,
	MentorProviderSchema,
	MentorRetrieval,
	MentorSession,
	MentorSessionSummary,
	MentorStreamEvent,
	MentorTeachingApproach,
	MentorToolCall,
	QuestionBankAttempt,
	QuestionBankItem,
	QuestionBankReview,
	QuestionImportPreview,
	QuestionImportResult,
	PlanEntry,
	PlanQueryOptions,
	PlanSummary,
	PlanTaskCandidate,
	PlanTaskInfo,
	PlanView,
	ProjectDraft,
	ProjectPatch,
	RelationsAvailability,
	Resource,
	ResourceDraft,
	ResourcePatch,
	ResourceQueryOptions,
	ResourceSegment,
	ResourceText,
	MentorFocus,
	TaskDraft,
	TaskPatch,
	TaskQueryOptions,
} from '@/domain/learning';
import {
	checkProjectName,
	checkProjectSubject,
	NO_EVIDENCE_SUMMARY,
	normalizeProjectName,
	normalizeProjectSubject,
	sortProjects,
} from '@/domain/project-rules';
import { mockLearningData } from '@/mock/learning-data';

/**
 * 创建 / 更新项目时需要填写的字段。
 *
 * 定义在领域类型层（`@/domain/learning`），Mock 与真实 API 共用同一份契约。
 * 这里再导出一次，只是为了让直接引用本实现文件的代码也能拿到这个类型。
 */
export type { ProjectDraft };

interface LearningStore {
	projects: LearningProject[];
	resources: Resource[];
	chapters: KnowledgeChapter[];
	knowledgeNodes: KnowledgeNode[];
	tasks: LearningTask[];
	assessments: Assessment[];
	assessmentQuestions: MockQuestion[];
	assessmentAnswers: MockAnswer[];
	mentorSessions: MentorSession[];
	mentorExerciseDrafts: MentorExerciseDraft[];
	experiments: Experiment[];
	activities: ActivityEvent[];
	planEntries: MockPlanEntry[];
	profile: LearnerProfile;
}

/**
 * 演示数据集的可写副本。
 *
 * 用 `structuredClone` 深拷贝，使原始样本数据保持只读——后续任何写操作
 * 都不会污染 `@/mock/learning-data`。
 */
const store: LearningStore = structuredClone(mockLearningData) as LearningStore;
// 演示数据里没有题目与作答；新建的评估会写进这两份内存记录。
store.assessmentQuestions = [];
store.assessmentAnswers = [];
// 演示计划：把几个演示任务安排到本周（与真实 API 同形的安排记录）。
store.planEntries = seedPlanEntries();

/** 模拟一次网络往返的时延，让加载态在界面上真实可见。 */
function resolve<T>(value: T): Promise<T> {
	return Promise.resolve(value);
}

/* ------------------------------- 学习项目 ------------------------------- */

/**
 * 列出当前用户的全部学习项目。
 *
 * 按**统一排序规则**返回（创建时间倒序、同一时间按 id 升序）——规则定义在
 * 领域层 `@/domain/project-rules`，API 实现也按它排序，因此两种数据源给出
 * 同一个顺序。
 */
export function listProjects(): Promise<LearningProject[]> {
	return resolve(sortProjects(store.projects.map(projectWithKnowledgeRelations)));
}

/**
 * 单个项目。
 *
 * 找不到时返回 `null` 而不是 `undefined`：TanStack Query 拒绝 `undefined` 作为
 * 查询结果（会抛 "Query data cannot be undefined"），`null` 才是合法的「查无此项」。
 */
export function getProject(projectId: string): Promise<LearningProject | null> {
	const project = store.projects.find((item) => item.id === projectId);
	return resolve(project ? projectWithKnowledgeRelations(project) : null);
}

/** 只返回指定状态的项目，用于「进行中的项目」这类筛选。顺序与 `listProjects` 一致。 */
export function listProjectsByStatus(
	status: LearningProject['status'],
): Promise<LearningProject[]> {
	return resolve(
		sortProjects(
			store.projects
				.filter((project) => project.status === status)
				.map(projectWithKnowledgeRelations),
		),
	);
}

/**
 * Mock 里五类关系的可查询状态。
 *
 * Mock 的五类关系都真的查得到（资源以 `Resource.projectIds` 为准，其余以项目侧
 * 为准），因此一律 `available`：空列表就是「确实没有关系」。
 */
const MOCK_RELATIONS: RelationsAvailability = {
	resourceIds: 'available',
	knowledgeNodeIds: 'available',
	taskIds: 'available',
	assessmentIds: 'available',
	mentorSessionIds: 'available',
};

/** 本地新建项目的序号，保证 id 唯一且可读。 */
let localProjectCounter = 0;

/**
 * 创建学习项目。
 *
 * 新项目没有任何学习证据，因此进度记为 0，`basis` 标为 `mock`——Mock 产出
 * 的一切派生值都是演示数据，界面不得把它显示成「系统估算」。摘要用
 * 与后端**逐字一致**的「暂无学习证据」文案——不能让它看起来像一次真实的
 * 进度测量，也不能因为数据源不同而出现两种措辞。
 *
 * 名称与学科标签按**与后端相同的规则**校验（见 `@/domain/project-rules`），
 * 非法输入以 `ApiRequestError`（422 `invalid_input`）拒绝，错误体形状与
 * 后端一致，因此上层不需要区分数据源。
 */
export async function createProject(draft: ProjectDraft): Promise<LearningProject> {
	const nameViolation = checkProjectName(draft.name);
	if (nameViolation) {
		throw invalidInputError(nameViolation);
	}
	const subjectViolation = checkProjectSubject(draft.subject);
	if (subjectViolation) {
		throw invalidInputError(subjectViolation);
	}

	const now = new Date().toISOString();
	localProjectCounter += 1;

	const project: LearningProject = {
		id: `p-local-${localProjectCounter}`,
		name: normalizeProjectName(draft.name),
		goal: draft.goal.trim(),
		description: draft.description.trim(),
		subject: normalizeProjectSubject(draft.subject),
		status: draft.status ?? 'active',
		createdAt: now,
		updatedAt: now,
		progress: {
			percent: 0,
			basis: 'mock',
			updatedAt: now,
			evidenceCount: 0,
			summary: NO_EVIDENCE_SUMMARY,
		},
		resourceIds: [],
		knowledgeNodeIds: [],
		taskIds: [],
		assessmentIds: [],
		mentorSessionIds: [],
		relationsAvailability: { ...MOCK_RELATIONS },
	};

	store.projects = [project, ...store.projects];
	return project;
}

/**
 * 更新学习项目的基本信息与状态。
 *
 * 刻意不改动 `progress`：改名或改状态并不会产生新的学习证据，进度数值
 * 仍然来自原有的证据说明。
 *
 * 与创建一样按后端规则校验名称与学科标签；目标不存在时返回 `undefined`
 * （"更新不存在的项目没有结果"），与 API 实现一致。
 */
export async function updateProject(
	projectId: string,
	patch: ProjectPatch,
): Promise<LearningProject | undefined> {
	const index = store.projects.findIndex((project) => project.id === projectId);
	if (index === -1) {
		return undefined;
	}

	if (patch.name !== undefined) {
		const violation = checkProjectName(patch.name);
		if (violation) {
			throw invalidInputError(violation);
		}
	}
	if (patch.subject !== undefined) {
		const violation = checkProjectSubject(patch.subject);
		if (violation) {
			throw invalidInputError(violation);
		}
	}

	const current = store.projects[index];
	// 逐字段赋值，不做 `...patch` 展开：展开会把值为 `undefined` 的键也复制过去
	// （`{ status: undefined }` 会把状态抹成 `undefined`），而 API 实现只提交
	// 真正给了值的字段。两种数据源必须对同一份输入给出同一个结果。
	const next: LearningProject = {
		...current,
		name: patch.name !== undefined ? normalizeProjectName(patch.name) : current.name,
		goal: patch.goal !== undefined ? patch.goal.trim() : current.goal,
		description: patch.description !== undefined ? patch.description.trim() : current.description,
		subject: patch.subject !== undefined ? normalizeProjectSubject(patch.subject) : current.subject,
		status: patch.status !== undefined ? patch.status : current.status,
		updatedAt: new Date().toISOString(),
	};

	store.projects = [...store.projects.slice(0, index), next, ...store.projects.slice(index + 1)];
	return projectWithKnowledgeRelations(next);
}

/**
 * 删除项目（演示数据）。
 *
 * 与真实 API 同形：删除项目、它的项目关联**以及该项目下的任务**；
 * **资源本身保留**，仅把该项目的 id 从资源的 `projectIds` 中移除。
 */
export async function deleteProject(projectId: string): Promise<void> {
	const index = store.projects.findIndex((project) => project.id === projectId);
	if (index === -1) {
		throw new ApiRequestError('学习项目不存在', {
			status: 404,
			code: 'not_found',
		});
	}
	store.projects.splice(index, 1);
	for (const resource of store.resources) {
		if (resource.projectIds.includes(projectId)) {
			resource.projectIds = resource.projectIds.filter((id) => id !== projectId);
		}
	}
	// 任务随项目一起删除：与后端一致，不留指向已不存在项目的任务。
	// 安排只存任务引用，任务消失后同步移除。
	const droppedTaskIds = new Set(
		store.tasks.filter((task) => task.projectId === projectId).map((task) => task.id),
	);
	store.planEntries = store.planEntries.filter((entry) => !droppedTaskIds.has(entry.taskId));
	store.tasks = store.tasks.filter((task) => task.projectId !== projectId);
	// 知识结构同理：章节与节点都挂在项目下，一并删除；资源本身保留。
	store.chapters = store.chapters.filter((chapter) => chapter.projectId !== projectId);
	store.knowledgeNodes = store.knowledgeNodes.filter((node) => node.projectId !== projectId);
	// 评估挂在项目下：连同题目与作答一起删除。
	const droppedAssessments = new Set(
		store.assessments
			.filter((assessment) => assessment.projectId === projectId)
			.map((assessment) => assessment.id),
	);
	store.assessments = store.assessments.filter((assessment) => assessment.projectId !== projectId);
	store.assessmentQuestions = store.assessmentQuestions.filter(
		(question) => !droppedAssessments.has(question.assessmentId),
	);
	store.assessmentAnswers = store.assessmentAnswers.filter(
		(answer) => !droppedAssessments.has(answer.assessmentId),
	);
}

/* --------------------------------- 资源 --------------------------------- */

/**
 * 列出资源（演示数据）。
 *
 * 过滤口径与真实 API 一致：项目、分类、类型是精确匹配，文本同时匹配标题与来源名称。
 */
export function listResources(options: ResourceQueryOptions = {}): Promise<Resource[]> {
	let items = [...store.resources];
	if (options.projectId) {
		const projectId = options.projectId;
		items = items.filter((resource) => resource.projectIds.includes(projectId));
	}
	if (options.category) {
		const category = options.category;
		items = items.filter((resource) => resource.category === category);
	}
	if (options.type) {
		const type = options.type;
		items = items.filter((resource) => resource.type === type);
	}
	const query = options.q?.trim().toLowerCase();
	if (query) {
		items = items.filter(
			(resource) =>
				resource.title.toLowerCase().includes(query) ||
				resource.sourceName.toLowerCase().includes(query),
		);
	}
	return resolve(items);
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

/* ------------------------------- 资源写操作 ------------------------------ */

/** 与真实 API 归一化后一致的 422 形状。 */
function resourceInputError(message: string): ApiRequestError {
	return new ApiRequestError(message, {
		status: 422,
		code: 'invalid_input',
		details: { errors: [{ field: 'title', message }] },
	});
}

function resourceNotFound(): ApiRequestError {
	return new ApiRequestError('资源不存在', { status: 404, code: 'not_found' });
}

function unique(values: readonly string[]): string[] {
	const seen: string[] = [];
	for (const value of values) {
		const trimmed = value.trim();
		if (trimmed && !seen.includes(trimmed)) {
			seen.push(trimmed);
		}
	}
	return seen;
}

/** 组装来源位置：两项都为空时**整体省略**，与后端"没有可靠来源"的表示一致。 */
function sourceLocationOf(chapter?: string, page?: number): Resource['sourceLocation'] {
	const normalizedChapter = chapter?.trim();
	if (!normalizedChapter && page === undefined) {
		return undefined;
	}
	const location: NonNullable<Resource['sourceLocation']> = {};
	if (normalizedChapter) {
		location.chapter = normalizedChapter;
	}
	if (page !== undefined) {
		location.page = page;
	}
	return location;
}

/**
 * 创建资源（演示数据）。
 *
 * 与真实 API 同形：只有标题必填；归属用户不在入参里；关联项目按传入集合建立。
 */
export async function createResource(draft: ResourceDraft): Promise<Resource> {
	const title = draft.title.trim();
	if (!title) {
		throw resourceInputError('资源名称不能为空');
	}
	const resource: Resource = {
		id: `r-${store.resources.length + 1}-${Date.now().toString(36)}`,
		title,
		type: draft.type ?? 'document',
		category: (draft.category ?? '').trim(),
		sourceName: (draft.sourceName ?? '').trim(),
		sourceUrl: draft.sourceUrl?.trim() || undefined,
		updatedAt: new Date().toISOString(),
		projectIds: unique(draft.projectIds ?? []),
		sourceLocation: sourceLocationOf(draft.sourceChapter, draft.sourcePage),
		modelSummary: (draft.modelSummary ?? '').trim(),
		sourceExcerpt: draft.sourceExcerpt?.trim() || undefined,
		summaryBasis: draft.summaryBasis ?? 'none',
		keywords: unique(draft.keywords ?? []),
	};
	store.resources.unshift(resource);
	return resource;
}

/**
 * 更新资源（演示数据）。
 *
 * `projectIds` 提供即**全量替换**关联；不提供则保持原样。
 */
export async function updateResource(resourceId: string, patch: ResourcePatch): Promise<Resource> {
	const index = store.resources.findIndex((resource) => resource.id === resourceId);
	if (index === -1) {
		throw resourceNotFound();
	}
	const current = store.resources[index] as Resource;
	if (patch.title !== undefined && !patch.title.trim()) {
		throw resourceInputError('资源名称不能为空');
	}

	const next: Resource = { ...current, updatedAt: new Date().toISOString() };
	if (patch.title !== undefined) next.title = patch.title.trim();
	if (patch.type !== undefined) next.type = patch.type;
	if (patch.category !== undefined) next.category = patch.category.trim();
	if (patch.sourceName !== undefined) next.sourceName = patch.sourceName.trim();
	if (patch.sourceUrl !== undefined) next.sourceUrl = patch.sourceUrl.trim() || undefined;
	if (patch.sourceChapter !== undefined || patch.sourcePage !== undefined) {
		next.sourceLocation = sourceLocationOf(
			patch.sourceChapter ?? current.sourceLocation?.chapter,
			patch.sourcePage ?? current.sourceLocation?.page,
		);
	}
	if (patch.modelSummary !== undefined) next.modelSummary = patch.modelSummary.trim();
	if (patch.sourceExcerpt !== undefined) {
		next.sourceExcerpt = patch.sourceExcerpt.trim() || undefined;
	}
	if (patch.summaryBasis !== undefined) next.summaryBasis = patch.summaryBasis;
	if (patch.keywords !== undefined) next.keywords = unique(patch.keywords);
	if (patch.projectIds !== undefined) next.projectIds = unique(patch.projectIds);

	store.resources[index] = next;
	return next;
}

/** 硬删除资源（演示数据）。 */
export async function deleteResource(resourceId: string): Promise<void> {
	const index = store.resources.findIndex((resource) => resource.id === resourceId);
	if (index === -1) {
		throw resourceNotFound();
	}
	store.resources.splice(index, 1);
	// 断开知识节点对这份资料的引用；节点本身保留。
	store.knowledgeNodes = store.knowledgeNodes.map((node) => ({
		...node,
		resourceIds: node.resourceIds.filter((id) => id !== resourceId),
	}));
}

/* ------------------------------- 知识结构 ------------------------------- */

const CHAPTER_TITLE_MAX_LENGTH = 200;
const KNOWLEDGE_TEXT_MAX_LENGTH = 20_000;
const KNOWLEDGE_POSITION_MAX = 1_000_000;

let localChapterCounter = 0;
let localNodeCounter = 0;

function knowledgeInputError(message: string, field: string): ApiRequestError {
	return new ApiRequestError(message, {
		status: 422,
		code: 'invalid_input',
		details: { errors: [{ field, message }] },
	});
}

function knowledgeNotFound(message: string): ApiRequestError {
	return new ApiRequestError(message, { status: 404, code: 'not_found' });
}

/** 标题规则与后端一致：去空白后非空、不超过 200 个字符。 */
function requireKnowledgeTitle(value: string, fieldName: string, field: string): string {
	const title = value.trim();
	if (!title) {
		throw knowledgeInputError(`${fieldName}不能为空`, field);
	}
	if (title.length > CHAPTER_TITLE_MAX_LENGTH) {
		throw knowledgeInputError(`${fieldName}不能超过 ${CHAPTER_TITLE_MAX_LENGTH} 个字符`, field);
	}
	return title;
}

function optionalKnowledgeText(
	value: string | undefined,
	fieldName: string,
	field: string,
): string {
	const text = (value ?? '').trim();
	if (text.length > KNOWLEDGE_TEXT_MAX_LENGTH) {
		throw knowledgeInputError(`${fieldName}不能超过 ${KNOWLEDGE_TEXT_MAX_LENGTH} 个字符`, field);
	}
	return text;
}

function requireKnowledgePosition(value: number): number {
	if (!Number.isInteger(value) || value < 0) {
		throw knowledgeInputError('排序位置不能是负数', 'position');
	}
	if (value > KNOWLEDGE_POSITION_MAX) {
		throw knowledgeInputError(`排序位置不能超过 ${KNOWLEDGE_POSITION_MAX}`, 'position');
	}
	return value;
}

/**
 * 下一个排序位置：同组最大 position + 1（没有则 0）。
 *
 * 与后端一致——不能用"元素个数"，删掉中间一项后那样会撞上已有位置。
 */
function nextFreePosition(items: readonly { position: number }[]): number {
	if (items.length === 0) {
		return 0;
	}
	return Math.max(...items.map((item) => item.position)) + 1;
}

function uniqueIds(values: readonly string[]): string[] {
	const seen: string[] = [];
	for (const value of values) {
		if (value && !seen.includes(value)) {
			seen.push(value);
		}
	}
	return seen;
}

/** 章节的 `nodeIds` 由节点表派生，不维护第二份数组。 */
function chapterWithNodes(chapter: KnowledgeChapter): KnowledgeChapter {
	return {
		...chapter,
		nodeIds: store.knowledgeNodes
			.filter((node) => node.chapterId === chapter.id)
			.map((node) => node.id),
	};
}

function sortChapters(chapters: readonly KnowledgeChapter[]): KnowledgeChapter[] {
	return [...chapters].sort((a, b) => {
		if (a.position !== b.position) {
			return a.position - b.position;
		}
		return a.id.localeCompare(b.id);
	});
}

function sortKnowledgeNodes(nodes: readonly KnowledgeNode[]): KnowledgeNode[] {
	return [...nodes].sort((a, b) => {
		if (a.position !== b.position) {
			return a.position - b.position;
		}
		return a.id.localeCompare(b.id);
	});
}

/** 项目的 `knowledgeNodeIds` 由节点表派生，与其它页面读到的必须是同一份关系。 */
function projectWithKnowledgeRelations(project: LearningProject): LearningProject {
	return {
		...project,
		knowledgeNodeIds: store.knowledgeNodes
			.filter((node) => node.projectId === project.id)
			.map((node) => node.id),
	};
}

/** 关联资源必须存在（404），且已经挂在该项目下（422）。 */
function assertResourcesLinkable(projectId: string, resourceIds: readonly string[]): void {
	for (const resourceId of resourceIds) {
		if (!store.resources.some((resource) => resource.id === resourceId)) {
			throw knowledgeNotFound('资源不存在');
		}
	}
	const outside = resourceIds.filter((resourceId) => {
		const resource = store.resources.find((item) => item.id === resourceId);
		return resource !== undefined && !resource.projectIds.includes(projectId);
	});
	if (outside.length > 0) {
		throw knowledgeInputError('资源不属于该学习项目', 'resourceIds');
	}
}

/** 前置知识点必须存在（404）、在同一项目内且不是自己（422）。 */
function assertPrerequisitesValid(
	projectId: string,
	prerequisiteIds: readonly string[],
	nodeId: string | null,
): void {
	if (nodeId !== null && prerequisiteIds.includes(nodeId)) {
		throw knowledgeInputError('知识点不能以自己作为前置知识点', 'prerequisiteIds');
	}
	for (const prerequisiteId of prerequisiteIds) {
		if (!store.knowledgeNodes.some((node) => node.id === prerequisiteId)) {
			throw knowledgeNotFound('前置知识点不存在');
		}
	}
	const outside = prerequisiteIds.some((prerequisiteId) => {
		const node = store.knowledgeNodes.find((item) => item.id === prerequisiteId);
		return node !== undefined && node.projectId !== projectId;
	});
	if (outside) {
		throw knowledgeInputError('前置知识点必须属于同一个学习项目', 'prerequisiteIds');
	}
}

export function listChapters(options: { projectId?: string } = {}): Promise<KnowledgeChapter[]> {
	const items = options.projectId
		? store.chapters.filter((chapter) => chapter.projectId === options.projectId)
		: store.chapters;
	return resolve(sortChapters(items).map(chapterWithNodes));
}

export function getChapter(chapterId: string): Promise<KnowledgeChapter | null> {
	const chapter = store.chapters.find((item) => item.id === chapterId);
	return resolve(chapter ? chapterWithNodes(chapter) : null);
}

export async function createChapter(draft: ChapterDraft): Promise<KnowledgeChapter> {
	const title = requireKnowledgeTitle(draft.title, '章节名称', 'title');
	const description = optionalKnowledgeText(draft.description, '章节说明', 'description');
	if (!store.projects.some((project) => project.id === draft.projectId)) {
		throw knowledgeNotFound('学习项目不存在');
	}
	const siblings = store.chapters.filter((chapter) => chapter.projectId === draft.projectId);
	const position =
		draft.position !== undefined
			? requireKnowledgePosition(draft.position)
			: nextFreePosition(siblings);

	localChapterCounter += 1;
	const chapter: KnowledgeChapter = {
		id: `ch-local-${localChapterCounter}`,
		projectId: draft.projectId,
		title,
		description,
		position,
		nodeIds: [],
	};
	store.chapters.push(chapter);
	return chapterWithNodes(chapter);
}

export async function updateChapter(
	chapterId: string,
	patch: ChapterPatch,
): Promise<KnowledgeChapter> {
	const chapter = store.chapters.find((item) => item.id === chapterId);
	if (!chapter) {
		throw knowledgeNotFound('知识章节不存在');
	}
	if (patch.title !== undefined) {
		chapter.title = requireKnowledgeTitle(patch.title, '章节名称', 'title');
	}
	if (patch.description !== undefined) {
		chapter.description = optionalKnowledgeText(patch.description, '章节说明', 'description');
	}
	if (patch.position !== undefined) {
		chapter.position = requireKnowledgePosition(patch.position);
	}
	return chapterWithNodes(chapter);
}

/** 删除章节：连带删除它的节点，并清掉其它节点对它们的引用；资源本身保留。 */
export async function deleteChapter(chapterId: string): Promise<void> {
	if (!store.chapters.some((item) => item.id === chapterId)) {
		throw knowledgeNotFound('知识章节不存在');
	}
	const removed = new Set(
		store.knowledgeNodes.filter((node) => node.chapterId === chapterId).map((node) => node.id),
	);
	store.knowledgeNodes = store.knowledgeNodes
		.filter((node) => node.chapterId !== chapterId)
		.map((node) => ({
			...node,
			prerequisiteIds: node.prerequisiteIds.filter((id) => !removed.has(id)),
		}));
	store.assessments = store.assessments.map((assessment) => ({
		...assessment,
		knowledgeNodeIds: assessment.knowledgeNodeIds.filter((id) => !removed.has(id)),
	}));
	store.chapters = store.chapters.filter((item) => item.id !== chapterId);
}

export function listKnowledgeNodes(options: KnowledgeQueryOptions = {}): Promise<KnowledgeNode[]> {
	let items = store.knowledgeNodes;
	if (options.projectId) {
		const projectId = options.projectId;
		items = items.filter((node) => node.projectId === projectId);
	}
	if (options.chapterId) {
		const chapterId = options.chapterId;
		items = items.filter((node) => node.chapterId === chapterId);
	}
	if (options.resourceId) {
		const resourceId = options.resourceId;
		items = items.filter((node) => node.resourceIds.includes(resourceId));
	}
	return resolve(sortKnowledgeNodes(items).map(withMastery));
}

export function getKnowledgeNode(nodeId: string): Promise<KnowledgeNode | null> {
	const node = store.knowledgeNodes.find((item) => item.id === nodeId);
	return resolve(node ? withMastery(node) : null);
}

export async function createKnowledgeNode(draft: KnowledgeNodeDraft): Promise<KnowledgeNode> {
	const title = requireKnowledgeTitle(draft.title, '知识点名称', 'title');
	const objective = optionalKnowledgeText(draft.objective, '学习目标', 'objective');
	const chapter = store.chapters.find((item) => item.id === draft.chapterId);
	if (!chapter) {
		throw knowledgeNotFound('知识章节不存在');
	}
	const resourceIds = uniqueIds(draft.resourceIds ?? []);
	assertResourcesLinkable(chapter.projectId, resourceIds);
	const prerequisiteIds = uniqueIds(draft.prerequisiteIds ?? []);
	assertPrerequisitesValid(chapter.projectId, prerequisiteIds, null);
	const position =
		draft.position !== undefined
			? requireKnowledgePosition(draft.position)
			: nextFreePosition(store.knowledgeNodes.filter((node) => node.chapterId === chapter.id));

	localNodeCounter += 1;
	const node: KnowledgeNode = {
		id: `n-local-${localNodeCounter}`,
		chapterId: chapter.id,
		projectId: chapter.projectId,
		title,
		objective,
		position,
		prerequisiteIds,
		resourceIds,
	};
	store.knowledgeNodes.push(node);
	return node;
}

export async function updateKnowledgeNode(
	nodeId: string,
	patch: KnowledgeNodePatch,
): Promise<KnowledgeNode> {
	const index = store.knowledgeNodes.findIndex((item) => item.id === nodeId);
	if (index === -1) {
		throw knowledgeNotFound('知识点不存在');
	}
	const current = store.knowledgeNodes[index] as KnowledgeNode;

	// 先在一份副本上完成全部校验与赋值，最后才写回 store：
	// 任何一步失败都不得留下"改了一半"的节点（后端由事务回滚保证同一语义）。
	const next: KnowledgeNode = { ...current };
	let projectId = current.projectId;

	if (patch.chapterId !== undefined && patch.chapterId !== current.chapterId) {
		const target = store.chapters.find((item) => item.id === patch.chapterId);
		if (!target) {
			throw knowledgeNotFound('知识章节不存在');
		}
		if (target.projectId !== projectId) {
			throw knowledgeInputError('知识点不能移动到其它学习项目', 'chapterId');
		}
		next.chapterId = target.id;
		projectId = target.projectId;
	}

	if (patch.resourceIds !== undefined) {
		const resourceIds = uniqueIds(patch.resourceIds);
		assertResourcesLinkable(projectId, resourceIds);
		next.resourceIds = resourceIds;
	}
	if (patch.prerequisiteIds !== undefined) {
		const prerequisiteIds = uniqueIds(patch.prerequisiteIds);
		assertPrerequisitesValid(projectId, prerequisiteIds, current.id);
		next.prerequisiteIds = prerequisiteIds;
	}
	if (patch.title !== undefined) {
		next.title = requireKnowledgeTitle(patch.title, '知识点名称', 'title');
	}
	if (patch.objective !== undefined) {
		next.objective = optionalKnowledgeText(patch.objective, '学习目标', 'objective');
	}
	if (patch.position !== undefined) {
		next.position = requireKnowledgePosition(patch.position);
	}

	store.knowledgeNodes[index] = next;
	return next;
}

/** 删除知识点：清掉其它节点对它的前置引用；资源本身保留。 */
export async function deleteKnowledgeNode(nodeId: string): Promise<void> {
	if (!store.knowledgeNodes.some((node) => node.id === nodeId)) {
		throw knowledgeNotFound('知识点不存在');
	}
	store.knowledgeNodes = store.knowledgeNodes
		.filter((node) => node.id !== nodeId)
		.map((node) => ({
			...node,
			prerequisiteIds: node.prerequisiteIds.filter((id) => id !== nodeId),
		}));
	// 评估保留，但不再覆盖这个知识点。
	store.assessments = store.assessments.map((assessment) => ({
		...assessment,
		knowledgeNodeIds: assessment.knowledgeNodeIds.filter((id) => id !== nodeId),
	}));
}

/** 某个学习项目下的知识节点（服务端过滤语义的 Mock 版本）。 */
export function listKnowledgeNodesByProject(projectId: string): Promise<KnowledgeNode[]> {
	return listKnowledgeNodes({ projectId });
}

/**
 * 支撑某个资源的所有知识节点。
 *
 * 资源详情页用它反向回答「这份资料支撑了哪些知识点」——关系记在
 * `KnowledgeNode.resourceIds` 上，这里只是把它反过来查一遍。
 */
export function listKnowledgeNodesByResource(resourceId: string): Promise<KnowledgeNode[]> {
	return listKnowledgeNodes({ resourceId });
}

/* --------------------------------- 任务 --------------------------------- */

/**
 * 任务排序，与后端一致：
 * 未完成在前 → 截止日期升序（没有截止日期的排后面）→ 创建时间倒序。
 */
function sortTasks(tasks: readonly LearningTask[]): LearningTask[] {
	return [...tasks].sort((a, b) => {
		const doneDelta = (a.status === 'done' ? 1 : 0) - (b.status === 'done' ? 1 : 0);
		if (doneDelta !== 0) {
			return doneDelta;
		}
		const dueA = a.dueDate ?? '9999-12-31';
		const dueB = b.dueDate ?? '9999-12-31';
		if (dueA !== dueB) {
			return dueA < dueB ? -1 : 1;
		}
		return b.createdAt.localeCompare(a.createdAt);
	});
}

function taskInputError(message: string, field = 'title'): ApiRequestError {
	return new ApiRequestError(message, {
		status: 422,
		code: 'invalid_input',
		details: { errors: [{ field, message }] },
	});
}

/** 与后端一致的取值与上限（`backend/app/domain/tasks.py`）。 */
const TASK_STATUS_VALUES: readonly LearningTask['status'][] = ['todo', 'in-progress', 'done'];
const TASK_PRIORITY_VALUES: readonly LearningTask['priority'][] = ['low', 'normal', 'high'];
const TASK_TITLE_MAX_LENGTH = 200;
const TASK_ESTIMATED_MINUTES_MAX = 100_000;

/**
 * 校验口径与后端**逐条一致**：标题去空白后非空且不超长，状态与优先级必须合法，
 * 预计时长是非负整数且有上限。Mock 与 API 对同一份非法输入给出同一个错误体，
 * 否则"换数据源才出错"会变成最难排查的一类问题。
 */
function requireTaskTitle(value: string): string {
	const title = value.trim();
	if (!title) {
		throw taskInputError('任务标题不能为空');
	}
	if (title.length > TASK_TITLE_MAX_LENGTH) {
		throw taskInputError(`任务标题不能超过 ${TASK_TITLE_MAX_LENGTH} 个字符`);
	}
	return title;
}

function requireTaskStatus(value: string): LearningTask['status'] {
	if (!TASK_STATUS_VALUES.includes(value as LearningTask['status'])) {
		throw taskInputError(`任务状态只能是 ${TASK_STATUS_VALUES.join(' / ')}`, 'status');
	}
	return value as LearningTask['status'];
}

function requireTaskPriority(value: string): LearningTask['priority'] {
	if (!TASK_PRIORITY_VALUES.includes(value as LearningTask['priority'])) {
		throw taskInputError(`任务优先级只能是 ${TASK_PRIORITY_VALUES.join(' / ')}`, 'priority');
	}
	return value as LearningTask['priority'];
}

function requireTaskMinutes(value: number): number {
	if (!Number.isInteger(value)) {
		throw taskInputError('预计投入时长必须是整数', 'estimatedMinutes');
	}
	if (value < 0) {
		throw taskInputError('预计投入时长不能是负数', 'estimatedMinutes');
	}
	if (value > TASK_ESTIMATED_MINUTES_MAX) {
		throw taskInputError(
			`预计投入时长不能超过 ${TASK_ESTIMATED_MINUTES_MAX} 分钟`,
			'estimatedMinutes',
		);
	}
	return value;
}

function taskNotFound(): ApiRequestError {
	return new ApiRequestError('任务不存在', { status: 404, code: 'not_found' });
}

/** 列出任务（演示数据）。过滤与排序口径与真实 API 一致。 */
export function listTasks(options: TaskQueryOptions = {}): Promise<LearningTask[]> {
	let items = [...store.tasks];
	if (options.projectId) {
		const projectId = options.projectId;
		items = items.filter((task) => task.projectId === projectId);
	}
	if (options.status) {
		const status = options.status;
		items = items.filter((task) => task.status === status);
	}
	return resolve(sortTasks(items));
}

export function listTasksByProject(projectId: string): Promise<LearningTask[]> {
	return listTasks({ projectId });
}

/** 单个任务。找不到时返回 `null`，与真实 API 的 404 语义对应。 */
export function getTask(taskId: string): Promise<LearningTask | null> {
	return resolve(store.tasks.find((task) => task.id === taskId) ?? null);
}

/** 未完成的任务：工作台的「待办」与任务页的「待处理」筛选都用它。 */
export function listPendingTasks(): Promise<LearningTask[]> {
	return resolve(store.tasks.filter((task) => task.status !== 'done'));
}

/** 创建任务（演示数据）。与真实 API 同形：项目与标题必填。 */
let localTaskCounter = 0;

export async function createTask(draft: TaskDraft): Promise<LearningTask> {
	const title = requireTaskTitle(draft.title);
	if (!store.projects.some((project) => project.id === draft.projectId)) {
		throw new ApiRequestError('学习项目不存在', {
			status: 404,
			code: 'not_found',
		});
	}
	const now = new Date().toISOString();
	const status = requireTaskStatus(draft.status ?? 'todo');
	localTaskCounter += 1;
	const task: LearningTask = {
		id: `t-local-${localTaskCounter}`,
		projectId: draft.projectId,
		title,
		detail: (draft.detail ?? '').trim(),
		status,
		priority: requireTaskPriority(draft.priority ?? 'normal'),
		dueDate: draft.dueDate,
		estimatedMinutes: requireTaskMinutes(draft.estimatedMinutes ?? 0),
		createdAt: now,
		completedAt: status === 'done' ? now : undefined,
		knowledgeNodeIds: [],
	};
	store.tasks.unshift(task);
	return task;
}

/**
 * 更新任务（演示数据）。
 *
 * 状态流转与真实 API 一致：切到 `done` 记录完成时间，切回其它状态清空。
 * **不再写演示活动**：活动领域尚未接后端，任务完成不应伪造一条演示记录。
 */
export async function updateTask(taskId: string, patch: TaskPatch): Promise<LearningTask> {
	const index = store.tasks.findIndex((task) => task.id === taskId);
	if (index === -1) {
		throw taskNotFound();
	}
	const current = store.tasks[index] as LearningTask;

	const next: LearningTask = { ...current };
	if (patch.title !== undefined) next.title = requireTaskTitle(patch.title);
	if (patch.detail !== undefined) next.detail = patch.detail;
	if (patch.priority !== undefined) next.priority = requireTaskPriority(patch.priority);
	if (patch.estimatedMinutes !== undefined) {
		next.estimatedMinutes = requireTaskMinutes(patch.estimatedMinutes);
	}
	if (patch.dueDate !== undefined) next.dueDate = patch.dueDate ?? undefined;
	if (patch.status !== undefined) {
		next.status = requireTaskStatus(patch.status);
		next.completedAt =
			next.status === 'done' ? (current.completedAt ?? new Date().toISOString()) : undefined;
	}

	store.tasks[index] = next;
	return next;
}

export async function deleteTask(taskId: string): Promise<void> {
	const index = store.tasks.findIndex((task) => task.id === taskId);
	if (index === -1) {
		throw taskNotFound();
	}
	store.tasks.splice(index, 1);
	// 计划条目只存任务引用：删任务时同步移除，避免悬空安排。
	store.planEntries = store.planEntries.filter((entry) => entry.taskId !== taskId);
}

/** 修改任务状态。 */
export function setTaskStatus(
	taskId: string,
	status: LearningTask['status'],
): Promise<LearningTask | undefined> {
	return updateTask(taskId, { status }).then(
		(task) => task,
		() => undefined,
	);
}

/** 标记任务完成。 */
export function completeTask(taskId: string): Promise<LearningTask | undefined> {
	return setTaskStatus(taskId, 'done');
}

/* -------------------------------- 评估记录 ------------------------------- */

/** 演示数据里的题目（含正确答案，只在 Mock 内部使用）。 */
interface MockQuestion extends AssessmentQuestion {
	explanation?: string;
	source?: { citations: MentorCitation[] };
	assessmentId: string;
	correctIndex: number;
}

type MockQuestionDraft = Omit<MockQuestion, 'assessmentId'>;

/** 演示数据里的一次作答。 */
interface MockAnswer {
	assessmentId: string;
	questionId: string;
	selectedIndex: number;
	isCorrect: boolean;
	pointsAwarded: number;
}

const ASSESSMENT_KINDS: readonly Assessment['kind'][] = ['quiz', 'practice', 'project'];
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 8;
const MAX_POINTS = 100;
const MAX_QUESTIONS = 50;
const TRUE_FALSE_OPTIONS = ['正确', '错误'];

let localAssessmentCounter = 0;
let localQuestionCounter = 0;

function assessmentInputError(message: string, field = 'title'): ApiRequestError {
	return new ApiRequestError(message, {
		status: 422,
		code: 'invalid_input',
		details: { errors: [{ field, message }] },
	});
}

function assessmentNotFound(message: string): ApiRequestError {
	return new ApiRequestError(message, { status: 404, code: 'not_found' });
}

function assessmentConflict(message: string): ApiRequestError {
	return new ApiRequestError(message, { status: 409, code: 'conflict' });
}

function requireAssessmentTitle(value: string): string {
	const title = value.trim();
	if (!title) {
		throw assessmentInputError('评估标题不能为空');
	}
	if (title.length > 200) {
		throw assessmentInputError('评估标题不能超过 200 个字符');
	}
	return title;
}

function optionalAssessmentText(value: string | undefined): string {
	const text = (value ?? '').trim();
	if (text.length > 20_000) {
		throw assessmentInputError('评估说明不能超过 20000 个字符', 'description');
	}
	return text;
}

function requireAssessmentKind(value: string): Assessment['kind'] {
	if (!ASSESSMENT_KINDS.includes(value as Assessment['kind'])) {
		throw assessmentInputError(`评估类型只能是 ${ASSESSMENT_KINDS.join(' / ')}`, 'kind');
	}
	return value as Assessment['kind'];
}

/**
 * 校验并规范化题目。
 *
 * 与后端逐条一致：只接受可客观判定的题型；判断题选项由服务端（这里是 Mock）
 * 固定；选项 2–8 个、不重复，正确答案必须落在选项范围内，分值为正整数。
 */
function normalizeQuestions(drafts: readonly AssessmentQuestionDraft[]): MockQuestionDraft[] {
	if (drafts.length === 0) {
		throw assessmentInputError('评估至少需要一道题目', 'questions');
	}
	if (drafts.length > MAX_QUESTIONS) {
		throw assessmentInputError(`一次评估最多 ${MAX_QUESTIONS} 道题目`, 'questions');
	}
	return drafts.map((draft, index) => {
		const position = index + 1;
		const kind = draft.kind;
		if (kind !== 'single-choice' && kind !== 'true-false') {
			throw assessmentInputError(
				`第 ${position} 题：题型只能是 single-choice / true-false（本阶段只支持可客观判定的题目）`,
				'questions',
			);
		}
		const prompt = draft.prompt.trim();
		if (!prompt) {
			throw assessmentInputError(`第 ${position} 题：题干不能为空`, 'questions');
		}
		if (prompt.length > 500) {
			throw assessmentInputError(`第 ${position} 题：题干不能超过 500 个字符`, 'questions');
		}
		if (!Number.isInteger(draft.points) || draft.points <= 0) {
			throw assessmentInputError(`第 ${position} 题：分值必须是正整数`, 'questions');
		}
		if (draft.points > MAX_POINTS) {
			throw assessmentInputError(`第 ${position} 题：分值不能超过 ${MAX_POINTS}`, 'questions');
		}
		const options =
			kind === 'true-false'
				? [...TRUE_FALSE_OPTIONS]
				: draft.options.map((option) => option.trim());
		if (kind === 'single-choice') {
			if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) {
				throw assessmentInputError(
					`第 ${position} 题：单选题需要 ${MIN_OPTIONS}–${MAX_OPTIONS} 个选项`,
					'questions',
				);
			}
			if (options.some((option) => !option)) {
				throw assessmentInputError(`第 ${position} 题：选项不能为空`, 'questions');
			}
			if (new Set(options).size !== options.length) {
				throw assessmentInputError(`第 ${position} 题：选项不能重复`, 'questions');
			}
		}
		if (draft.correctIndex < 0 || draft.correctIndex >= options.length) {
			throw assessmentInputError(`第 ${position} 题：正确选项不在选项范围内`, 'questions');
		}
		localQuestionCounter += 1;
		return {
			id: `q-local-${localQuestionCounter}`,
			position,
			kind,
			prompt,
			options,
			points: draft.points,
			correctIndex: draft.correctIndex,
		};
	});
}

function questionsOf(assessmentId: string): MockQuestion[] {
	return store.assessmentQuestions
		.filter((question) => question.assessmentId === assessmentId)
		.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
}

function questionCountFor(assessmentId: string): number {
	return store.assessmentQuestions.filter((question) => question.assessmentId === assessmentId)
		.length;
}

/** 作答视图里的题目：逐字段挑选，**不含**正确答案。 */
function publicQuestion(question: MockQuestion): AssessmentQuestion {
	return {
		id: question.id,
		position: question.position,
		kind: question.kind,
		prompt: question.prompt,
		options: question.options,
		points: question.points,
	};
}

/** 对外暴露的评估：题目数按当前 store 现算，不信任可能过期的旧值。 */
function toPublicAssessment(assessment: Assessment): Assessment {
	return { ...assessment, questionCount: questionCountFor(assessment.id) };
}

/**
 * 知识点掌握度：由**已完成的**评估派生，与后端同一规则。
 *
 * 演示数据的 `basis` 标为 `mock`；没有评估覆盖时返回 `undefined`
 *（界面显示「未评估」），不补一个假的等级。
 */
function masteryForNode(nodeId: string): MasterySummary | undefined {
	const entries = store.assessments.filter(
		(assessment) =>
			assessment.status === 'completed' &&
			assessment.knowledgeNodeIds.includes(nodeId) &&
			(assessment.maxScore ?? 0) > 0,
	);
	if (entries.length === 0) {
		return undefined;
	}
	const awarded = entries.reduce((sum, entry) => sum + (entry.score ?? 0), 0);
	const possible = entries.reduce((sum, entry) => sum + (entry.maxScore ?? 0), 0);
	const percent = Math.round((awarded / possible) * 100);
	const level: MasteryLevel = percent < 60 ? 'learning' : percent < 85 ? 'familiar' : 'mastered';
	return {
		level,
		percent,
		basis: 'mock',
		evidence: entries.map((entry) => ({
			basis: 'mock',
			source: `评估「${entry.title}」`,
			note: `答对 ${entry.score ?? 0} / ${entry.maxScore ?? 0} 分（${Math.round(
				((entry.score ?? 0) / (entry.maxScore ?? 1)) * 100,
			)}%）`,
			assessmentId: entry.id,
			occurredAt: entry.completedAt,
		})),
	};
}

function withMastery(node: KnowledgeNode): KnowledgeNode {
	return { ...node, mastery: masteryForNode(node.id) };
}

export function listAssessments(options: AssessmentQueryOptions = {}): Promise<Assessment[]> {
	let items = store.assessments;
	if (options.projectId) {
		const projectId = options.projectId;
		items = items.filter((assessment) => assessment.projectId === projectId);
	}
	if (options.status) {
		const status = options.status;
		items = items.filter((assessment) => assessment.status === status);
	}
	const sorted = [...items].sort(
		(a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
	);
	return resolve(sorted.map(toPublicAssessment));
}

export function listAssessmentsByProject(projectId: string): Promise<Assessment[]> {
	return listAssessments({ projectId });
}

/** 评估详情：题目不含正确答案。 */
export function getAssessmentDetail(assessmentId: string): Promise<AssessmentDetail | null> {
	const assessment = store.assessments.find((item) => item.id === assessmentId);
	if (!assessment) {
		return resolve(null);
	}
	return resolve({
		assessment: toPublicAssessment(assessment),
		questions: questionsOf(assessmentId).map(publicQuestion),
	});
}

function assertNodesInProject(projectId: string, nodeIds: readonly string[]): void {
	for (const nodeId of nodeIds) {
		const node = store.knowledgeNodes.find((item) => item.id === nodeId);
		if (!node) {
			throw assessmentNotFound('知识点不存在');
		}
		if (node.projectId !== projectId) {
			throw assessmentInputError('知识点不属于该学习项目', 'knowledgeNodeIds');
		}
	}
}

export async function createAssessment(draft: AssessmentDraft): Promise<Assessment> {
	const title = requireAssessmentTitle(draft.title);
	const description = optionalAssessmentText(draft.description);
	const kind = requireAssessmentKind(draft.kind ?? 'quiz');
	if (!store.projects.some((project) => project.id === draft.projectId)) {
		throw assessmentNotFound('学习项目不存在');
	}
	const nodeIds = uniqueIds(draft.knowledgeNodeIds ?? []);
	assertNodesInProject(draft.projectId, nodeIds);
	const questions = normalizeQuestions(draft.questions);

	const now = new Date().toISOString();
	localAssessmentCounter += 1;
	const assessment: Assessment = {
		id: `a-local-${localAssessmentCounter}`,
		projectId: draft.projectId,
		title,
		description,
		kind,
		status: 'draft',
		knowledgeNodeIds: nodeIds,
		questionCount: questions.length,
		createdAt: now,
		updatedAt: now,
	};
	store.assessments.push(assessment);
	store.assessmentQuestions.push(
		...questions.map((question) => ({
			...question,
			assessmentId: assessment.id,
		})),
	);
	return toPublicAssessment(assessment);
}

export async function updateAssessment(
	assessmentId: string,
	patch: AssessmentPatch,
): Promise<Assessment> {
	const assessment = store.assessments.find((item) => item.id === assessmentId);
	if (!assessment) {
		throw assessmentNotFound('评估不存在');
	}
	if (assessment.status !== 'draft') {
		throw assessmentConflict('评估已经提交，不能再修改或重复提交');
	}

	if (patch.title !== undefined) {
		assessment.title = requireAssessmentTitle(patch.title);
	}
	if (patch.description !== undefined) {
		assessment.description = optionalAssessmentText(patch.description);
	}
	if (patch.kind !== undefined) {
		assessment.kind = requireAssessmentKind(patch.kind);
	}
	if (patch.knowledgeNodeIds !== undefined) {
		const nodeIds = uniqueIds(patch.knowledgeNodeIds);
		assertNodesInProject(assessment.projectId, nodeIds);
		assessment.knowledgeNodeIds = nodeIds;
	}
	if (patch.questions !== undefined) {
		const questions = normalizeQuestions(patch.questions);
		store.assessmentQuestions = store.assessmentQuestions.filter(
			(question) => question.assessmentId !== assessmentId,
		);
		store.assessmentAnswers = store.assessmentAnswers.filter(
			(answer) => answer.assessmentId !== assessmentId,
		);
		store.assessmentQuestions.push(
			...questions.map((question) => ({
				...question,
				assessmentId: assessmentId,
			})),
		);
	}
	assessment.updatedAt = new Date().toISOString();
	return toPublicAssessment(assessment);
}

export async function deleteAssessment(assessmentId: string): Promise<void> {
	if (!store.assessments.some((item) => item.id === assessmentId)) {
		throw assessmentNotFound('评估不存在');
	}
	store.assessmentQuestions = store.assessmentQuestions.filter(
		(question) => question.assessmentId !== assessmentId,
	);
	store.assessmentAnswers = store.assessmentAnswers.filter(
		(answer) => answer.assessmentId !== assessmentId,
	);
	store.assessments = store.assessments.filter((item) => item.id !== assessmentId);
}

export async function submitAssessment(
	assessmentId: string,
	answers: readonly { questionId: string; selectedIndex: number }[],
): Promise<AssessmentResult> {
	const assessment = store.assessments.find((item) => item.id === assessmentId);
	if (!assessment) {
		throw assessmentNotFound('评估不存在');
	}
	if (assessment.status !== 'draft') {
		throw assessmentConflict('评估已经提交，不能再修改或重复提交');
	}
	const questions = questionsOf(assessmentId);
	const byId = new Map(questions.map((question) => [question.id, question]));
	const selections = new Map<string, number>();
	for (const answer of answers) {
		const question = byId.get(answer.questionId);
		if (!question) {
			throw assessmentInputError('作答里包含不属于本次评估的题目', 'answers');
		}
		if (selections.has(answer.questionId)) {
			throw assessmentInputError('同一道题只能作答一次', 'answers');
		}
		if (answer.selectedIndex < 0 || answer.selectedIndex >= question.options.length) {
			throw assessmentInputError(`第 ${question.position} 题：选项不在范围内`, 'answers');
		}
		selections.set(answer.questionId, answer.selectedIndex);
	}
	if (selections.size !== questions.length) {
		throw assessmentInputError('需要回答全部题目后才能提交', 'answers');
	}

	let awarded = 0;
	let possible = 0;
	for (const question of questions) {
		const selectedIndex = selections.get(question.id) as number;
		const isCorrect = selectedIndex === question.correctIndex;
		const pointsAwarded = isCorrect ? question.points : 0;
		awarded += pointsAwarded;
		possible += question.points;
		store.assessmentAnswers.push({
			assessmentId,
			questionId: question.id,
			selectedIndex,
			isCorrect,
			pointsAwarded,
		});
	}

	const now = new Date().toISOString();
	assessment.score = awarded;
	assessment.maxScore = possible;
	assessment.status = 'completed';
	assessment.completedAt = now;
	assessment.updatedAt = now;
	return resultFor(assessment);
}

/** 结果视图；未完成的评估没有结果（与后端 409 的语义对应）。 */
export function getAssessmentResult(assessmentId: string): Promise<AssessmentResult | null> {
	const assessment = store.assessments.find((item) => item.id === assessmentId);
	if (!assessment || assessment.status !== 'completed') {
		return resolve(null);
	}
	return resolve(resultFor(assessment));
}

function resultFor(assessment: Assessment): AssessmentResult {
	const answers = new Map(
		store.assessmentAnswers
			.filter((answer) => answer.assessmentId === assessment.id)
			.map((answer) => [answer.questionId, answer]),
	);
	const questions = questionsOf(assessment.id).map((question) => {
		const answer = answers.get(question.id);
		return {
			questionId: question.id,
			position: question.position,
			kind: question.kind,
			prompt: question.prompt,
			options: question.options,
			correctIndex: question.correctIndex,
			selectedIndex: answer?.selectedIndex ?? -1,
			isCorrect: answer?.isCorrect ?? false,
			points: question.points,
			pointsAwarded: answer?.pointsAwarded ?? 0,
			explanation: question.explanation,
			source: question.source ?? null,
		};
	});
	return { assessment: toPublicAssessment(assessment), questions };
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

let mockCredentialSeq = 0;
let mockCredentials: MentorCredential[] = [];

function projectNameOf(projectId: string): string {
	return store.projects.find((project) => project.id === projectId)?.name ?? '项目已删除';
}

function toMentorSummary(session: MentorSession): MentorSessionSummary {
	return {
		id: session.id,
		projectId: session.projectId,
		projectName: projectNameOf(session.projectId),
		title: session.title,
		projectAvailable: store.projects.some((project) => project.id === session.projectId),
		selectedResourceIds: session.selectedResourceIds ?? [],
		createdAt: session.createdAt,
		updatedAt: session.updatedAt,
		archivedAt: session.archivedAt ?? null,
	};
}

function toMentorToolCall(
	call: NonNullable<MentorSession['messages'][number]['toolCalls']>[number],
): MentorToolCall {
	return {
		id: call.id,
		name: call.name,
		status: call.status,
		inputSummary: call.input,
		resultSummary: call.resultSummary ?? '',
		durationMs: call.durationMs ?? 0,
	};
}

function toMentorMessage(message: MentorSession['messages'][number]): MentorMessage {
	return {
		id: message.id,
		role: message.role,
		content: message.content,
		status: 'complete',
		toolCalls: (message.toolCalls ?? []).map(toMentorToolCall),
		citations: message.citations ?? [],
		answerScope: message.answerScope,
		answerResourceIds: message.answerResourceIds,
		answerFocusResourceId: message.answerFocusResourceId,
		answerFocusParagraphId: message.answerFocusParagraphId,
		retrieval: message.retrieval,
		createdAt: message.createdAt,
		completedAt: message.createdAt,
	};
}

export function listMentorSessions(
	options: { projectId?: string; limit?: number; status?: 'active' | 'archived' } = {},
): Promise<MentorSessionSummary[]> {
	const wanted = options.status ?? 'active';
	const sessions = store.mentorSessions
		.filter((session) => (session.archivedAt ? wanted === 'archived' : wanted === 'active'))
		.filter((session) => !options.projectId || session.projectId === options.projectId)
		.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
		.slice(0, options.limit ?? 20);
	return resolve(sessions.map(toMentorSummary));
}

export function createMentorSession(
	projectId: string,
	title?: string,
): Promise<MentorSessionSummary> {
	if (!store.projects.some((project) => project.id === projectId)) {
		return Promise.reject(
			new ApiRequestError('学习项目不存在', { status: 404, code: 'not_found' }),
		);
	}
	const now = new Date().toISOString();
	const session: MentorSession = {
		id: `s-local-${Date.now().toString(36)}`,
		projectId,
		title: title?.trim() || '新会话',
		createdAt: now,
		updatedAt: now,
		messages: [],
	};
	store.mentorSessions.unshift(session);
	return resolve(toMentorSummary(session));
}

export function setMentorSessionResources(
	sessionId: string,
	resourceIds: string[],
): Promise<MentorSessionSummary> {
	const session = store.mentorSessions.find((item) => item.id === sessionId);
	if (!session) {
		return Promise.reject(
			new ApiRequestError('导师会话不存在', { status: 404, code: 'not_found' }),
		);
	}
	const unique = Array.from(new Set(resourceIds));
	const missing = unique.find((id) => {
		const resource = store.resources.find((item) => item.id === id);
		return !resource || !resource.projectIds.includes(session.projectId);
	});
	if (missing) {
		return Promise.reject(new ApiRequestError('资料不存在', { status: 404, code: 'not_found' }));
	}
	session.selectedResourceIds = unique;
	session.updatedAt = new Date().toISOString();
	return resolve(toMentorSummary(session));
}

/** Mock 段落：只来自资源的原文摘录，模型摘要永远不当原文。 */
function mockSegments(resourceId: string): { paragraphId: string; quote: string }[] {
	const resource = store.resources.find((item) => item.id === resourceId);
	const excerpt = resource?.sourceExcerpt?.trim();
	if (!excerpt) return [];
	return excerpt
		.split(/\n\s*\n/)
		.map((chunk) => chunk.trim())
		.filter(Boolean)
		.slice(0, 20)
		.map((quote, index) => ({ paragraphId: `p${index}`, quote }));
}

export function getResourceText(resourceId: string): Promise<ResourceText> {
	const resource = store.resources.find((item) => item.id === resourceId);
	if (!resource) {
		return Promise.reject(new ApiRequestError('资源不存在', { status: 404, code: 'not_found' }));
	}
	const segments = mockSegments(resourceId);
	if (segments.length === 0) {
		return Promise.reject(
			new ApiRequestError('这份资料没有可提取的文本', {
				status: 422,
				code: 'resource_unreadable',
				details: { reason: 'empty_text' },
			}),
		);
	}
	return resolve({
		resourceId,
		resourceTitle: resource.title,
		sourceName: resource.sourceName,
		kind: 'text',
		paragraphs: segments.map((segment) => ({
			paragraphId: segment.paragraphId,
			text: segment.quote,
			page: undefined,
			continues: false,
		})),
		truncated: false,
	});
}

export function getResourceSegment(
	resourceId: string,
	paragraphId: string,
	projectId: string,
): Promise<ResourceSegment> {
	const resource = store.resources.find((item) => item.id === resourceId);
	if (!resource || !resource.projectIds.includes(projectId)) {
		return Promise.reject(new ApiRequestError('段落不存在', { status: 404, code: 'not_found' }));
	}
	const segment = mockSegments(resourceId).find((item) => item.paragraphId === paragraphId);
	if (!resource || !segment) {
		return Promise.reject(new ApiRequestError('段落不存在', { status: 404, code: 'not_found' }));
	}
	return resolve({
		resourceId: resource.id,
		resourceTitle: resource.title,
		paragraphId: segment.paragraphId,
		text: segment.quote,
		sourceName: resource.sourceName,
	});
}

let localExerciseDraftCounter = 0;

/** 演示出题：只用选中资源已有的原文摘录，凑不出两段就如实报不可读。 */
export function startQuickPractice(
	resourceId: string,
): Promise<import('@/domain/learning').QuickPracticeResult> {
	void resourceId;
	return Promise.reject(
		new ApiRequestError('快速练习需要连接真实数据服务。', {
			status: 503,
			code: 'api_not_implemented',
		}),
	);
}

export function generateMentorExerciseDraft(sessionId: string): Promise<MentorExerciseDraft> {
	const session = store.mentorSessions.find((item) => item.id === sessionId);
	if (!session) {
		return Promise.reject(
			new ApiRequestError('导师会话不存在', { status: 404, code: 'not_found' }),
		);
	}
	const selected = session.selectedResourceIds ?? [];
	if (selected.length === 0) {
		return Promise.reject(
			new ApiRequestError('请先在会话中选中至少一份可阅读的资料', {
				status: 422,
				code: 'mentor_resources_required',
			}),
		);
	}
	type Source = {
		resourceId: string;
		resourceTitle: string;
		paragraphId: string;
		quote: string;
		sourceName: string;
	};
	const sources: Source[] = [];
	const unreadable: MentorExerciseUnreadable[] = [];
	for (const resourceId of selected.slice(0, 5)) {
		const resource = store.resources.find(
			(item) => item.id === resourceId && item.projectIds.includes(session.projectId),
		);
		if (!resource) {
			unreadable.push({
				resourceId,
				reason: 'unavailable',
				message: '资料不在当前项目中',
			});
			continue;
		}
		const segments = mockSegments(resourceId);
		if (segments.length === 0) {
			unreadable.push({
				resourceId,
				reason: 'no_text',
				message: '演示数据里没有这段资料的可读原文',
			});
			continue;
		}
		for (const segment of segments.slice(0, 12)) {
			sources.push({
				resourceId,
				resourceTitle: resource.title,
				paragraphId: segment.paragraphId,
				quote: segment.quote,
				sourceName: resource.sourceName,
			});
		}
	}
	const distinct = [
		...new Map(
			sources.map((source) => [`${source.resourceId}:${source.paragraphId}`, source]),
		).values(),
	];
	if (distinct.length < 2) {
		return Promise.reject(
			new ApiRequestError('选中的资料都无法阅读，无法据此出题。', {
				status: 422,
				code: 'mentor_sources_unreadable',
				details: { unreadable },
			}),
		);
	}
	const [first, second] = distinct;
	const now = new Date().toISOString();
	localExerciseDraftCounter += 1;
	const draft: MentorExerciseDraft = {
		id: `d-local-${localExerciseDraftCounter}`,
		sessionId,
		projectId: session.projectId,
		status: 'pending',
		title: `${first.resourceTitle} · 练习`,
		resourceIds: selected,
		questions: [
			{
				prompt: '以下哪一句来自本次资料原文？',
				options: [first.quote.slice(0, 180), '这一句在本次资料中没有出现。'],
				correctIndex: 0,
				explanation: '该句直接来自选中的资料原文。',
				citations: [
					{
						resourceId: first.resourceId,
						paragraphId: first.paragraphId,
						quote: first.quote,
						sourceName: first.sourceName,
						available: true,
					},
				],
			},
			{
				prompt: '下面哪一项来自资料的另一个段落？',
				options: ['这一句在本次资料中没有出现。', second.quote.slice(0, 180)],
				correctIndex: 1,
				explanation: '该句来自资料的第二个段落。',
				citations: [
					{
						resourceId: second.resourceId,
						paragraphId: second.paragraphId,
						quote: second.quote,
						sourceName: second.sourceName,
						available: true,
					},
				],
			},
		],
		unreadable,
		unavailableResourceIds: [],
		createdAt: now,
		updatedAt: now,
	};
	store.mentorExerciseDrafts.push(draft);
	return resolve(draft);
}

export function getMentorExerciseDraft(draftId: string): Promise<MentorExerciseDraft> {
	const draft = store.mentorExerciseDrafts.find((item) => item.id === draftId);
	if (!draft) {
		return Promise.reject(
			new ApiRequestError('练习草稿不存在', { status: 404, code: 'not_found' }),
		);
	}
	return resolve(draft);
}

export function confirmMentorExerciseDraft(draftId: string): Promise<MentorExerciseDraft> {
	const draft = store.mentorExerciseDrafts.find((item) => item.id === draftId);
	if (!draft) {
		return Promise.reject(
			new ApiRequestError('练习草稿不存在', { status: 404, code: 'not_found' }),
		);
	}
	if (draft.status === 'confirmed') {
		const exists = store.assessments.some((item) => item.id === draft.assessmentId);
		if (!exists) {
			return Promise.reject(
				new ApiRequestError('对应的评估已不存在，无法再次确认。', {
					status: 409,
					code: 'exercise_assessment_missing',
				}),
			);
		}
		return resolve(draft);
	}
	if (draft.status !== 'pending') {
		return Promise.reject(
			new ApiRequestError('练习草稿当前状态不能确认', {
				status: 409,
				code: 'conflict',
			}),
		);
	}
	const unavailable = [
		...new Set(
			draft.questions
				.flatMap((question) => question.citations)
				.map((citation) => citation.resourceId)
				.filter((resourceId) => {
					const resource = store.resources.find((item) => item.id === resourceId);
					return !resource || !resource.projectIds.includes(draft.projectId);
				}),
		),
	];
	if (unavailable.length > 0) {
		return Promise.reject(
			new ApiRequestError('有资料已删除或移出项目，请重新生成练习。', {
				status: 409,
				code: 'exercise_sources_unavailable',
				details: { resourceIds: unavailable },
			}),
		);
	}
	const now = new Date().toISOString();
	localAssessmentCounter += 1;
	const assessmentId = `a-local-${localAssessmentCounter}`;
	store.assessments.push({
		id: assessmentId,
		projectId: draft.projectId,
		title: draft.title,
		description: '由导师根据选中的资料生成的练习。',
		kind: 'quiz',
		status: 'draft',
		knowledgeNodeIds: [],
		questionCount: draft.questions.length,
		createdAt: now,
		updatedAt: now,
	});
	draft.questions.forEach((question, index) => {
		localQuestionCounter += 1;
		store.assessmentQuestions.push({
			id: `q-local-${localQuestionCounter}`,
			assessmentId,
			position: index + 1,
			kind: 'single-choice',
			prompt: question.prompt,
			options: [...question.options],
			points: 1,
			correctIndex: question.correctIndex,
			explanation: question.explanation,
			source: { citations: question.citations },
		});
	});
	draft.status = 'confirmed';
	draft.assessmentId = assessmentId;
	draft.updatedAt = now;
	return resolve(draft);
}

export function getMentorSession(sessionId: string): Promise<MentorSessionSummary | null> {
	const session = store.mentorSessions.find((item) => item.id === sessionId);
	return resolve(session ? toMentorSummary(session) : null);
}

export function listMentorMessages(
	sessionId: string,
	options: { before?: string; limit?: number } = {},
): Promise<MentorMessagePage> {
	const session = store.mentorSessions.find((item) => item.id === sessionId);
	if (!session) {
		return Promise.reject(
			new ApiRequestError('导师会话不存在', { status: 404, code: 'not_found' }),
		);
	}
	const messages = session.messages.map((message) => toMentorMessage(message));
	const limit = options.limit ?? 50;
	const end = options.before
		? messages.findIndex((message) => message.id === options.before)
		: messages.length;
	const start = Math.max(0, end - limit);
	return resolve({
		items: messages.slice(start, end),
		hasMore: start > 0,
		nextBefore: start > 0 ? messages[start]?.id : undefined,
		running: false,
	});
}

function setMentorArchived(sessionId: string, archived: boolean): Promise<MentorSessionSummary> {
	const session = store.mentorSessions.find((item) => item.id === sessionId);
	if (!session) {
		return Promise.reject(
			new ApiRequestError('导师会话不存在', { status: 404, code: 'not_found' }),
		);
	}
	session.archivedAt = archived ? new Date().toISOString() : null;
	return resolve(toMentorSummary(session));
}

export function archiveMentorSession(sessionId: string): Promise<MentorSessionSummary> {
	return setMentorArchived(sessionId, true);
}

export function restoreMentorSession(sessionId: string): Promise<MentorSessionSummary> {
	return setMentorArchived(sessionId, false);
}

export function deleteMentorSession(sessionId: string): Promise<void> {
	store.mentorSessions = store.mentorSessions.filter((session) => session.id !== sessionId);
	return resolve(undefined);
}

export function interruptMentorSession(sessionId: string): Promise<void> {
	void sessionId;
	return resolve(undefined);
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
	void options.signal;
	const session = store.mentorSessions.find((item) => item.id === sessionId);
	if (!session) {
		throw new ApiRequestError('导师会话不存在', {
			status: 404,
			code: 'not_found',
		});
	}
	const now = new Date().toISOString();
	const messageId = `m-local-${Date.now().toString(36)}`;
	const answerScope = options.answerScope ?? (options.focus ? 'selected' : 'general');
	const selectedSnapshot = answerScope === 'selected' ? (session.selectedResourceIds ?? []) : [];
	const user = {
		id: `m-user-${Date.now().toString(36)}`,
		role: 'user' as const,
		content,
		createdAt: now,
		answerScope,
		teachingApproach: options.teachingApproach ?? 'auto',
		answerResourceIds: selectedSnapshot,
		answerFocusResourceId: options.focus?.resourceId,
		answerFocusParagraphId: options.focus?.paragraphId,
	};
	const assistant = {
		id: messageId,
		role: 'assistant' as const,
		content: '',
		createdAt: now,
		citations: [] as MentorCitation[],
		retrieval: undefined as MentorRetrieval | undefined,
	};
	session.messages.push(user, assistant);
	session.updatedAt = now;
	yield {
		type: 'message_start',
		sessionId,
		userMessageId: user.id,
		messageId,
		createdAt: now,
		teachingApproach: user.teachingApproach ?? null,
		teachingApproachReported: true,
	};
	const answer = `这是演示导师的回复。你问的是：「${content}」。真实后端会在这里调用模型并读取项目数据。`;
	assistant.content = answer;
	session.updatedAt = new Date().toISOString();
	yield { type: 'text_delta', messageId, delta: answer };

	// 选中资料时演示"读原文 + 引用"；选段时只使用核验的那一段。
	const selectedResourceId = options.focus?.resourceId ?? session.selectedResourceIds?.[0];
	const segments = selectedResourceId ? mockSegments(selectedResourceId) : [];
	const focusedSegments = options.focus
		? segments.filter((segment) => segment.paragraphId === options.focus?.paragraphId)
		: segments.slice(0, 2);
	if (selectedResourceId && focusedSegments.length > 0) {
		const resource = store.resources.find((item) => item.id === selectedResourceId);
		const citations: MentorCitation[] = focusedSegments.map((segment) => ({
			resourceId: selectedResourceId,
			paragraphId: segment.paragraphId,
			quote: segment.quote,
			sourceName: resource?.sourceName ?? '',
		}));
		assistant.citations = citations;
		assistant.retrieval = {
			scope: options.focus ? 'selected' : answerScope,
			searchedResources: 1,
			searchedParagraphs: segments.length,
			evidenceParagraphs: citations.length,
			unreadable: [],
			unavailableSelected: [],
			partial: false,
			reasons: [],
		};
		yield {
			type: 'tool_end',
			messageId,
			toolCallId: `mock-resource-${selectedResourceId}`,
			name: 'read_resource_excerpt',
			status: 'success',
			resultSummary: `已读取 ${citations.length} 段原文`,
			durationMs: 1,
			citations,
		};
	}

	yield {
		type: 'message_end',
		messageId,
		status: 'complete',
		completedAt: session.updatedAt,
	};
}

export async function* retryMentorMessage(
	sessionId: string,
	messageId: string,
	options: { signal?: AbortSignal } = {},
): AsyncGenerator<MentorStreamEvent> {
	void options;
	const session = store.mentorSessions.find((item) => item.id === sessionId);
	const index = session?.messages.findIndex((message) => message.id === messageId) ?? -1;
	if (!session || index < 0) {
		throw new ApiRequestError('导师消息不存在', {
			status: 404,
			code: 'not_found',
		});
	}
	let user: MentorSession['messages'][number] | undefined;
	for (let i = index - 1; i >= 0; i -= 1) {
		if (session.messages[i]?.role === 'user') {
			user = session.messages[i];
			break;
		}
	}
	if (!user) {
		throw new ApiRequestError('重试缺少用户消息', {
			status: 422,
			code: 'invalid_input',
		});
	}
	const now = new Date().toISOString();
	const assistantId = `m-retry-${Date.now().toString(36)}`;
	session.messages.push({
		id: assistantId,
		role: 'assistant',
		content: '',
		createdAt: now,
	});
	session.updatedAt = now;
	yield {
		type: 'message_start',
		sessionId,
		userMessageId: user.id,
		messageId: assistantId,
		createdAt: now,
		teachingApproach: user.teachingApproach ?? null,
		teachingApproachReported: true,
	};
	const answer = `这是演示导师的重试回复。你问的是：「${user.content}」。`;
	const assistant = session.messages.at(-1);
	if (assistant) {
		assistant.content = answer;
	}
	yield { type: 'text_delta', messageId: assistantId, delta: answer };
	yield {
		type: 'message_end',
		messageId: assistantId,
		status: 'complete',
		completedAt: now,
	};
}

function activeMockCredentialId(): string | undefined {
	return mockCredentials.find((credential) => credential.isActive)?.id;
}

export function listMentorCredentials(): Promise<MentorCredentialList> {
	return resolve({
		items: mockCredentials.map((credential) => ({ ...credential })),
		activeId: activeMockCredentialId(),
	});
}

export function createMentorCredential(
	credential: Record<string, unknown>,
	model: string,
	name?: string,
	parameters: Record<string, unknown> = {},
): Promise<MentorCredential> {
	mockCredentialSeq += 1;
	const provider = typeof credential.type === 'string' ? credential.type : 'mock';
	const item: MentorCredential = {
		id: `cred-mock-${mockCredentialSeq}`,
		name: name || provider,
		provider,
		model,
		parameters,
		isActive: mockCredentials.length === 0,
		formatVersion: 1,
		keyVersion: 1,
		updatedAt: new Date().toISOString(),
	};
	mockCredentials = [...mockCredentials, item];
	return resolve(item);
}

export function updateMentorCredential(
	credentialId: string,
	credential: Record<string, unknown>,
	model: string,
	name?: string,
	parameters: Record<string, unknown> = {},
): Promise<MentorCredential> {
	const provider = typeof credential.type === 'string' ? credential.type : 'mock';
	let updated: MentorCredential | undefined;
	mockCredentials = mockCredentials.map((item) => {
		if (item.id !== credentialId) return item;
		updated = {
			...item,
			name: name || provider,
			provider,
			model,
			parameters,
			updatedAt: new Date().toISOString(),
		};
		return updated;
	});
	return resolve(updated as MentorCredential);
}

export function activateMentorCredential(credentialId: string): Promise<MentorCredential> {
	mockCredentials = mockCredentials.map((item) => ({
		...item,
		isActive: item.id === credentialId,
	}));
	const target = mockCredentials.find((item) => item.id === credentialId);
	return resolve(target as MentorCredential);
}

export function testMentorCredential(
	_credential: Record<string, unknown>,
	_model: string,
	_parameters: Record<string, unknown> = {},
): Promise<MentorCredentialTestResult> {
	void _credential;
	void _model;
	void _parameters;
	return resolve({ ok: true, latencyMs: 1 });
}

export function deleteMentorCredential(credentialId: string): Promise<void> {
	const wasActive = mockCredentials.some((item) => item.id === credentialId && item.isActive);
	mockCredentials = mockCredentials.filter((item) => item.id !== credentialId);
	if (wasActive && mockCredentials.length > 0) {
		mockCredentials = mockCredentials.map((item, index) => ({
			...item,
			isActive: index === 0,
		}));
	}
	return resolve(undefined);
}

export function listMentorProviders(): Promise<MentorProviderSchema[]> {
	return resolve([
		{
			type: 'mock_credential',
			title: '演示 Provider',
			fields: [
				{
					name: 'api_key',
					title: 'API Key',
					type: 'string',
					required: true,
					secret: true,
					default: null,
				},
			],
		},
	]);
}

export function listMentorModels(_provider: string): Promise<MentorModelCard[]> {
	void _provider;
	return resolve([
		{
			name: 'mock-model',
			label: '演示模型',
			status: 'active',
			contextSize: 32000,
			outputSize: 4096,
			inputTypes: ['text/plain'],
			outputTypes: ['text/plain'],
		},
	]);
}

/* --------------------------------- 实验 --------------------------------- */

export function listExperiments(): Promise<Experiment[]> {
	return resolve([...store.experiments]);
}

export function getExperiment(experimentId: string): Promise<Experiment | undefined> {
	return resolve(store.experiments.find((experiment) => experiment.id === experimentId));
}

/* ------------------------------- 学习计划 ------------------------------- */

/** 演示数据里的安排记录：只存任务引用与日期，与真实 API 同形。 */
interface MockPlanEntry {
	id: string;
	taskId: string;
	/** YYYY-MM-DD。 */
	plannedDate: string;
	createdAt: string;
}

const MAX_PLAN_RANGE_DAYS = 62;

let localPlanEntryCounter = 0;

function planInputError(message: string): ApiRequestError {
	return new ApiRequestError(message, { status: 422, code: 'invalid_input' });
}

function planNotFound(message: string): ApiRequestError {
	return new ApiRequestError(message, { status: 404, code: 'not_found' });
}

function planConflict(message: string): ApiRequestError {
	return new ApiRequestError(message, { status: 409, code: 'conflict' });
}

/** 本地日期键（与任务截止日期同一格式）。 */
function dateKey(date: Date): string {
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, '0');
	const day = String(date.getDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
}

function todayKey(): string {
	return dateKey(new Date());
}

/** 本周（周一为首）的 7 个日期键。 */
function weekOf(date: Date): string[] {
	const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
	const offset = (start.getDay() + 6) % 7;
	start.setDate(start.getDate() - offset);
	return Array.from({ length: 7 }, (_, index) => {
		const day = new Date(start);
		day.setDate(start.getDate() + index);
		return dateKey(day);
	});
}

/** 任务侧派生信息：计划不缓存这些字段。 */
function planTaskInfo(task: LearningTask): PlanTaskInfo {
	const project = store.projects.find((item) => item.id === task.projectId);
	return {
		taskId: task.id,
		projectId: task.projectId,
		projectName: project?.name ?? '项目已删除',
		title: task.title,
		status: task.status,
		priority: task.priority,
		dueDate: task.dueDate,
		estimatedMinutes: task.estimatedMinutes,
		completedAt: task.completedAt,
	};
}

function toPlanEntry(entry: MockPlanEntry): PlanEntry | null {
	const task = store.tasks.find((item) => item.id === entry.taskId);
	if (!task) {
		return null;
	}
	return {
		id: entry.id,
		plannedDate: entry.plannedDate,
		...planTaskInfo(task),
	};
}

function halfUpPercent(numerator: number, denominator: number): number {
	return Math.floor((numerator * 200 + denominator) / (2 * denominator));
}

/** 与后端同一口径的执行摘要（design D5）。 */
function summarizePlan(entries: PlanEntry[], asOf: string): PlanSummary {
	let duePlanned = 0;
	let dueCompleted = 0;
	let duePlannedMinutes = 0;
	let dueCompletedMinutes = 0;
	let overdue = 0;
	let futurePlanned = 0;

	for (const entry of entries) {
		if (entry.plannedDate > asOf) {
			futurePlanned += 1;
			continue;
		}
		duePlanned += 1;
		duePlannedMinutes += entry.estimatedMinutes;
		if (entry.status === 'done') {
			dueCompleted += 1;
			dueCompletedMinutes += entry.estimatedMinutes;
		} else if (entry.plannedDate < asOf) {
			overdue += 1;
		}
	}

	return {
		asOf,
		duePlanned,
		dueCompleted,
		duePlannedMinutes,
		dueCompletedMinutes,
		overdue,
		futurePlanned,
		completionRate: duePlanned > 0 ? halfUpPercent(dueCompleted, duePlanned) : null,
	};
}

/** 与后端同一排序：日期 → 未完成优先 → 截止日期（无截止靠后）→ 创建时间 → id。 */
function sortedEntryRows(rows: Array<{ raw: MockPlanEntry; view: PlanEntry }>): PlanEntry[] {
	return rows
		.sort((a, b) => {
			if (a.view.plannedDate !== b.view.plannedDate) {
				return a.view.plannedDate < b.view.plannedDate ? -1 : 1;
			}
			const doneDelta = (a.view.status === 'done' ? 1 : 0) - (b.view.status === 'done' ? 1 : 0);
			if (doneDelta !== 0) {
				return doneDelta;
			}
			const dueA = a.view.dueDate ?? '9999-12-31';
			const dueB = b.view.dueDate ?? '9999-12-31';
			if (dueA !== dueB) {
				return dueA < dueB ? -1 : 1;
			}
			if (a.raw.createdAt !== b.raw.createdAt) {
				return a.raw.createdAt < b.raw.createdAt ? -1 : 1;
			}
			return a.raw.id.localeCompare(b.raw.id);
		})
		.map((row) => row.view);
}

/** 演示种子：把几个演示任务安排到本周的前几天。 */
function seedPlanEntries(): MockPlanEntry[] {
	const week = weekOf(new Date());
	const createdAt = `${week[0] ?? todayKey()}T08:00:00.000Z`;
	const preferred = ['t-03', 't-08', 't-11'];
	const tasks = preferred
		.map((id) => store.tasks.find((task) => task.id === id))
		.filter((task): task is LearningTask => Boolean(task))
		.slice(0, 3);
	return tasks.map((task, index) => ({
		id: `pe-seed-${index + 1}`,
		taskId: task.id,
		plannedDate: week[index] ?? week[0] ?? todayKey(),
		createdAt,
	}));
}

/** 日期键必须是**真实存在**的 `YYYY-MM-DD`（`2026-02-30` 也拒绝，与后端 `date` 一致）。 */
function assertDateKey(value: string, label: string): void {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	if (!match) {
		throw planInputError(`${label} 需要是 YYYY-MM-DD`);
	}
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const parsed = new Date(Date.UTC(year, month - 1, day));
	if (
		parsed.getUTCFullYear() !== year ||
		parsed.getUTCMonth() !== month - 1 ||
		parsed.getUTCDate() !== day
	) {
		throw planInputError(`${label} 不是真实存在的日期`);
	}
}

/** 区间查询：安排 + 摘要 + 未安排候选。 */
interface MockBankRecord {
	item: QuestionBankItem;
	assessmentId: string;
	questionId: string;
	correctIndex: number;
	explanation?: string;
	source?: { citations: MentorCitation[] } | null;
}

const mockBankRecords: MockBankRecord[] = [];
const mockReviews: QuestionBankReview[] = [];
let mockBankCounter = 0;
let mockAttemptCounter = 0;
let mockReviewCounter = 0;

function bankView(record: MockBankRecord): QuestionBankItem {
	const revealed = record.item.attempts.length > 0;
	const citations = (record.source?.citations ?? []).map((citation) => {
		const resource = store.resources.find((item) => item.id === citation.resourceId);
		const available = resource ? resource.projectIds.includes(record.item.projectId) : false;
		return {
			...citation,
			available,
			quote: available ? citation.quote : '',
			sourceName: available ? citation.sourceName : '',
		};
	});
	const review = mockReviews.find((item) => item.bankItemId === record.item.id);
	return {
		...record.item,
		revealed,
		correctIndex: revealed ? record.correctIndex : undefined,
		explanation: revealed ? record.explanation : undefined,
		source: revealed && record.source ? { citations } : null,
		review: review ?? null,
	};
}

export function collectQuestion(
	assessmentId: string,
	questionId: string,
): Promise<QuestionBankItem> {
	const assessment = store.assessments.find((item) => item.id === assessmentId);
	const question = store.assessmentQuestions.find(
		(item) => item.id === questionId && item.assessmentId === assessmentId,
	);
	const answer = store.assessmentAnswers.find(
		(item) => item.assessmentId === assessmentId && item.questionId === questionId,
	);
	if (!assessment || !question) {
		return Promise.reject(new ApiRequestError('题目不存在', { status: 404, code: 'not_found' }));
	}
	if (assessment.status !== 'completed' || !answer) {
		return Promise.reject(
			new ApiRequestError('只能收藏已提交评估中的错题', {
				status: 422,
				code: 'invalid_input',
			}),
		);
	}
	if (answer.isCorrect) {
		return Promise.reject(
			new ApiRequestError('这道题当时答对了，不能收藏为错题', {
				status: 422,
				code: 'question_not_wrong',
			}),
		);
	}
	const existing = mockBankRecords.find(
		(record) => record.assessmentId === assessmentId && record.questionId === questionId,
	);
	if (existing) {
		return resolve(bankView(existing));
	}
	mockBankCounter += 1;
	const now = new Date().toISOString();
	const record: MockBankRecord = {
		assessmentId,
		questionId,
		correctIndex: question.correctIndex,
		explanation: question.explanation,
		source: question.source ?? null,
		item: {
			id: `qb-local-${mockBankCounter}`,
			projectId: assessment.projectId,
			assessmentId,
			assessmentQuestionId: questionId,
			prompt: question.prompt,
			options: [...question.options],
			kind: question.kind,
			origin: 'assessment',
			originalSelectedIndex: answer.selectedIndex,
			originalAnsweredAt: assessment.completedAt ?? now,
			knowledgeNodeIds: [],
			revealed: false,
			attempts: [],
			review: null,
			createdAt: now,
			updatedAt: now,
		},
	};
	mockBankRecords.push(record);
	return resolve(bankView(record));
}

export function listQuestionBankItems(
	projectId?: string,
	nodeId?: string,
): Promise<QuestionBankItem[]> {
	const items = mockBankRecords
		.filter((record) => !projectId || record.item.projectId === projectId)
		.filter((record) => !nodeId || record.item.knowledgeNodeIds.includes(nodeId))
		.map(bankView);
	return resolve(items);
}

export function setQuestionBankItemNodes(
	itemId: string,
	knowledgeNodeIds: string[],
): Promise<QuestionBankItem> {
	const record = mockBankRecords.find((item) => item.item.id === itemId);
	if (!record) {
		return Promise.reject(
			new ApiRequestError('题库条目不存在', { status: 404, code: 'not_found' }),
		);
	}
	record.item.knowledgeNodeIds = [...new Set(knowledgeNodeIds)];
	record.item.updatedAt = new Date().toISOString();
	return resolve(bankView(record));
}

function importContentKey(prompt: string, options: string[], correct: number): string {
	const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');
	return [normalize(prompt), options.map(normalize).join('|'), correct].join('::');
}

async function readCsvFile(file: Blob): Promise<string> {
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
	} catch {
		throw new ApiRequestError('CSV 必须是 UTF-8 编码', {
			status: 422,
			code: 'invalid_csv',
		});
	}
}

function mockImportPreview(projectId: string, csv: string) {
	const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/);
	const header = (lines.shift() ?? '').split(',').map((cell) => cell.trim().toLowerCase());
	if (header.join(',') !== 'prompt,options,correct_index,explanation') {
		throw new ApiRequestError('CSV 表头不正确', {
			status: 422,
			code: 'invalid_header',
		});
	}
	const seen = new Set(
		mockBankRecords
			.filter((record) => record.item.projectId === projectId)
			.map((record) =>
				importContentKey(record.item.prompt, record.item.options, record.correctIndex),
			),
	);
	const rows: QuestionImportPreview['rows'] = [];
	const sources = new Map<
		number,
		{ prompt: string; options: string[]; correct: number; explanation: string }
	>();
	lines.forEach((line, index) => {
		if (!line.trim()) return;
		const lineNumber = index + 2;
		const cells = line.split(',');
		if (cells.length !== 4) {
			rows.push({
				line: lineNumber,
				status: 'invalid',
				prompt: '',
				options: [],
				reason: 'malformed_row',
				message: '该行列数与表头不一致',
			});
			return;
		}
		const prompt = cells[0].trim();
		const options = cells[1]
			.split('|')
			.map((option) => option.trim())
			.filter(Boolean);
		const explanation = cells[3].trim();
		const rawCorrect = cells[2].trim();
		const correct = Number(rawCorrect);
		if (!prompt) {
			rows.push({
				line: lineNumber,
				status: 'invalid',
				prompt,
				options,
				reason: 'empty_prompt',
				message: '题干不能为空',
			});
			return;
		}
		if (options.length < 2 || options.length > 8) {
			rows.push({
				line: lineNumber,
				status: 'invalid',
				prompt,
				options,
				reason: 'invalid_options',
				message: '选项必须是 2–8 个非空文本，用 | 分隔',
			});
			return;
		}
		if (!rawCorrect || !Number.isInteger(correct) || correct < 0 || correct >= options.length) {
			rows.push({
				line: lineNumber,
				status: 'invalid',
				prompt,
				options,
				reason: 'invalid_correct_index',
				message: '正确选项下标超出选项范围（从 0 开始）',
			});
			return;
		}
		const key = importContentKey(prompt, options, correct);
		if (seen.has(key)) {
			rows.push({
				line: lineNumber,
				status: 'duplicate',
				prompt,
				options,
				correctIndex: correct,
				reason: 'duplicate',
				message: '项目中已有相同内容的题目',
			});
			return;
		}
		seen.add(key);
		rows.push({
			line: lineNumber,
			status: 'importable',
			prompt,
			options,
			correctIndex: correct,
		});
		sources.set(lineNumber, { prompt, options, correct, explanation });
	});
	return { rows, sources };
}

export async function previewQuestionBankImport(
	projectId: string,
	file: Blob,
): Promise<QuestionImportPreview> {
	const { rows } = mockImportPreview(projectId, await readCsvFile(file));
	return {
		total: rows.length,
		importable: rows.filter((row) => row.status === 'importable').length,
		duplicate: rows.filter((row) => row.status === 'duplicate').length,
		invalid: rows.filter((row) => row.status === 'invalid').length,
		rows,
	};
}

export async function confirmQuestionBankImport(
	projectId: string,
	file: Blob,
): Promise<QuestionImportResult> {
	const { rows, sources } = mockImportPreview(projectId, await readCsvFile(file));
	let imported = 0;
	const now = new Date().toISOString();
	const confirmed = rows.map((row) => {
		if (row.status !== 'importable') return row;
		const source = sources.get(row.line);
		if (!source) return row;
		mockBankCounter += 1;
		const record: MockBankRecord = {
			assessmentId: '',
			questionId: '',
			correctIndex: source.correct,
			explanation: source.explanation || undefined,
			source: null,
			item: {
				id: `qb-local-${mockBankCounter}`,
				projectId,
				prompt: source.prompt,
				options: source.options,
				kind: 'single-choice',
				origin: 'import',
				knowledgeNodeIds: [],
				revealed: false,
				attempts: [],
				review: null,
				createdAt: now,
				updatedAt: now,
			},
		};
		mockBankRecords.push(record);
		imported += 1;
		return { ...row, status: 'imported' as const };
	});
	return {
		total: confirmed.length,
		imported,
		duplicate: confirmed.filter((row) => row.status === 'duplicate').length,
		invalid: confirmed.filter((row) => row.status === 'invalid').length,
		rows: confirmed,
	};
}

export function getQuestionBankItem(itemId: string): Promise<QuestionBankItem> {
	const record = mockBankRecords.find((item) => item.item.id === itemId);
	if (!record) {
		return Promise.reject(
			new ApiRequestError('题库条目不存在', { status: 404, code: 'not_found' }),
		);
	}
	return resolve(bankView(record));
}

export function submitPracticeAttempt(
	itemId: string,
	selectedIndex: number,
): Promise<QuestionBankAttempt> {
	const record = mockBankRecords.find((item) => item.item.id === itemId);
	if (!record) {
		return Promise.reject(
			new ApiRequestError('题库条目不存在', { status: 404, code: 'not_found' }),
		);
	}
	if (selectedIndex < 0 || selectedIndex >= record.item.options.length) {
		return Promise.reject(
			new ApiRequestError('选项不在范围内', {
				status: 422,
				code: 'invalid_input',
			}),
		);
	}
	mockAttemptCounter += 1;
	const attempt: QuestionBankAttempt = {
		id: `qa-local-${mockAttemptCounter}`,
		selectedIndex,
		isCorrect: selectedIndex === record.correctIndex,
		answeredAt: new Date().toISOString(),
	};
	record.item.attempts.push(attempt);
	return resolve(attempt);
}

export function addReviewItem(
	bankItemId: string,
	plannedDate?: string,
): Promise<QuestionBankReview> {
	const record = mockBankRecords.find((item) => item.item.id === bankItemId);
	if (!record) {
		return Promise.reject(
			new ApiRequestError('题库条目不存在', { status: 404, code: 'not_found' }),
		);
	}
	const existing = mockReviews.find((item) => item.bankItemId === bankItemId);
	if (existing) {
		return resolve(existing);
	}
	mockReviewCounter += 1;
	const review: QuestionBankReview = {
		id: `ri-local-${mockReviewCounter}`,
		bankItemId,
		projectId: record.item.projectId,
		title: record.item.prompt,
		plannedDate: plannedDate ?? todayKey(),
		attemptCount: record.item.attempts.length,
		lastCorrect: record.item.attempts.at(-1)?.isCorrect,
	};
	mockReviews.push(review);
	return resolve(review);
}

export function rescheduleReviewItem(
	reviewId: string,
	plannedDate: string,
): Promise<QuestionBankReview> {
	const review = mockReviews.find((item) => item.id === reviewId);
	if (!review) {
		return Promise.reject(
			new ApiRequestError('复习条目不存在', { status: 404, code: 'not_found' }),
		);
	}
	review.plannedDate = plannedDate;
	return resolve(review);
}

export async function listPlan(options: PlanQueryOptions): Promise<PlanView> {
	const { from, to } = options;
	assertDateKey(from, '开始日期');
	assertDateKey(to, '结束日期');
	if (options.today) {
		assertDateKey(options.today, '今天');
	}
	if (from > to) {
		throw planInputError('开始日期不能晚于结束日期');
	}
	const span = (Date.parse(to) - Date.parse(from)) / 86_400_000;
	if (Number.isNaN(span) || span > MAX_PLAN_RANGE_DAYS) {
		throw planInputError(`一次最多查询 ${MAX_PLAN_RANGE_DAYS} 天`);
	}
	// 与后端一致：缺省用"今天"，并把 asOf 截断在区间末端。
	const today = options.today ?? todayKey();
	const asOf = today < to ? today : to;

	const rows = store.planEntries
		.filter((entry) => entry.plannedDate >= from && entry.plannedDate <= to)
		.map((raw) => ({ raw, view: toPlanEntry(raw) }))
		.filter((row): row is { raw: MockPlanEntry; view: PlanEntry } => row.view !== null);
	const entries = sortedEntryRows(rows);

	const scheduled = new Set(store.planEntries.map((entry) => entry.taskId));
	const unscheduled: PlanTaskCandidate[] = store.tasks
		.filter((task) => task.status !== 'done' && !scheduled.has(task.id))
		.map(planTaskInfo)
		.sort((a, b) => {
			if (a.projectName !== b.projectName) {
				return a.projectName.localeCompare(b.projectName);
			}
			return a.taskId.localeCompare(b.taskId);
		});

	return resolve({
		entries,
		summary: summarizePlan(entries, asOf),
		unscheduledTasks: unscheduled,
		reviewEntries: mockReviews
			.filter((review) => review.plannedDate >= from && review.plannedDate <= to)
			.sort((a, b) => a.plannedDate.localeCompare(b.plannedDate)),
	});
}

export async function scheduleTask(taskId: string, plannedDate: string): Promise<PlanEntry> {
	const task = store.tasks.find((item) => item.id === taskId);
	if (!task) {
		throw planNotFound('任务不存在');
	}
	assertDateKey(plannedDate, '安排日期');
	if (task.status === 'done') {
		throw planInputError('已完成的任务不需要再安排');
	}
	if (store.planEntries.some((entry) => entry.taskId === taskId)) {
		throw planConflict('任务已经安排过了');
	}
	localPlanEntryCounter += 1;
	const entry: MockPlanEntry = {
		id: `pe-local-${localPlanEntryCounter}`,
		taskId,
		plannedDate,
		createdAt: new Date().toISOString(),
	};
	store.planEntries.push(entry);
	return resolve({
		id: entry.id,
		plannedDate: entry.plannedDate,
		...planTaskInfo(task),
	});
}

export async function movePlanEntry(entryId: string, plannedDate: string): Promise<PlanEntry> {
	const entry = store.planEntries.find((item) => item.id === entryId);
	if (!entry) {
		throw planNotFound('计划安排不存在');
	}
	assertDateKey(plannedDate, '安排日期');
	const task = store.tasks.find((item) => item.id === entry.taskId);
	if (!task) {
		throw planNotFound('计划安排不存在');
	}
	entry.plannedDate = plannedDate;
	return resolve({ id: entry.id, plannedDate, ...planTaskInfo(task) });
}

export function unschedulePlanEntry(entryId: string): Promise<void> {
	const index = store.planEntries.findIndex((item) => item.id === entryId);
	if (index === -1) {
		throw planNotFound('计划安排不存在');
	}
	store.planEntries.splice(index, 1);
	return resolve(undefined);
}

/* -------------------------------- 个人设置 ------------------------------- */

export function getLearnerProfile(): Promise<LearnerProfile> {
	return resolve({ ...store.profile });
}
