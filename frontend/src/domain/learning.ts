/**
 * OpenTutor 学习领域模型（纯类型层）。
 *
 * 这一层刻意不 import 任何包，也不引用 Agent Runtime：
 * 学习项目、资源、知识节点、任务、评估等都是长期业务实体，不能依附于某个
 * Agent 会话或运行时 SDK。任何运行时相关的类型都应留在 `src/api/runtime/`。
 *
 * 关于「证据」：学习进度与掌握度必须能被追溯到可观察的证据。类型里用
 * `EvidenceBasis` 明确区分三种来源：
 *
 * - `recorded`：来自真实记录（例如一次已完成的评估、一次实际学习会话）；
 * - `estimated`：由系统根据记录推断（例如按任务完成比例折算的项目进度）；
 * - `mock`：演示数据，**不是**测量结果，不得当作学习成效展示。
 *
 * 界面必须把 `mock` 明确标出来，不允许把它当作真实掌握度呈现。
 */

/** 证据来源：真实记录 / 系统推断 / 演示数据。 */
export type EvidenceBasis = 'recorded' | 'estimated' | 'mock';

/**
 * 资源摘要的来源性质。
 *
 * 比 `EvidenceBasis` 多一个 `none`：真实资源由用户创建，没有模型生成的摘要。
 * 用 `estimated` 表示"没有"会让界面显示"估算摘要"却内容为空，是把"没有"说成"有"。
 * 这个取值只属于资源，不进入学习证据语义。
 */
export type ResourceSummaryBasis = EvidenceBasis | 'none';

/** 一条可追溯的证据引用。 */
export interface EvidenceRef {
	/** 证据的类型。 */
	basis: EvidenceBasis;
	/** 来源描述，例如「资源《…》第 12 页」「评估记录 #3」。 */
	source: string;
	/** 补充说明，例如为什么这条证据支持该结论。 */
	note?: string;
	/** 证据来自哪次评估（可跳转到结果）。 */
	assessmentId?: string;
	/** 证据产生的时间。 */
	occurredAt?: string;
}

/** 学习项目的状态。 */
export type ProjectStatus = 'active' | 'paused' | 'completed';

/** 资源类型。 */
export type ResourceType = 'document' | 'paper' | 'video' | 'web' | 'note';

/** 任务状态。 */
export type TaskStatus = 'todo' | 'in-progress' | 'done';

/** 活动类型：只做图标与标签分类。 */
export type ActivityKind =
	| 'project'
	| 'resource'
	| 'task'
	| 'knowledge'
	| 'assessment'
	/** 以下两种只出现在演示数据集里，业务 API 不产生。 */
	| 'session'
	| 'experiment';

/** 掌握程度。数值本身不代表可信度，`basis` 才是。 */
export type MasteryLevel = 'not-started' | 'learning' | 'familiar' | 'mastered';

/** 评估类型。 */
export type AssessmentKind = 'quiz' | 'practice' | 'project';

/** 工具调用状态。 */
export type ToolCallStatus = 'running' | 'success' | 'error';

/** 实验类型。 */
export type ExperimentType = 'simulation' | 'notebook' | 'quiz-lab';

/** 实验状态。`unsupported` 表示该类型尚未实现，界面应给出说明而不是空白。 */
export type ExperimentStatus = 'ready' | 'draft' | 'unsupported';

/** 外观主题偏好。 */
export type ThemePreference = 'light' | 'dark' | 'system';

/** 进度摘要：百分比 + 证据来源 + 说明。 */
export interface ProgressSummary {
	/** 0–100。 */
	percent: number;
	/** 该数值的来源。 */
	basis: EvidenceBasis;
	/** 最近一次更新时间的 ISO 字符串。 */
	updatedAt: string;
	/** 支撑该进度的证据条数。 */
	evidenceCount: number;
	/** 人类可读的证据说明，界面上会原样展示。 */
	summary: string;
}

/** 掌握度摘要。 */
export interface MasterySummary {
	level: MasteryLevel;
	/** 0–100。 */
	percent: number;
	basis: EvidenceBasis;
	/** 支撑该掌握度的证据。 */
	evidence: EvidenceRef[];
}

/**
 * 关系类型：学习项目与其余学习实体之间的五类关系。
 *
 * 键名与项目上五类 id 列表一一对应，也与后端 `relationsAvailability` 的键一致。
 */
export type RelationKind =
	'resourceIds' | 'knowledgeNodeIds' | 'taskIds' | 'assessmentIds' | 'mentorSessionIds';

/**
 * 某一类关系当前能不能查。
 *
 * - `available`：空列表就是「确实没有关系」；
 * - `unavailable`：关系尚未持久化，空列表**不代表**没有关系。
 *
 * 区分这两者是刻意的：把「还没存」当成「没有」，界面就会给出错误的空状态。
 */
export type RelationAvailability = 'available' | 'unavailable';

/** 逐类关系的可查询状态。 */
export type RelationsAvailability = Record<RelationKind, RelationAvailability>;

/**
 * 学习项目：长期业务实体。
 *
 * 一个项目可以包含多个资源、多条知识节点、多个学习任务、多次评估，
 * 以及若干条 AI 导师会话。项目不等同于 Agent 会话或线程。
 */
export interface LearningProject {
	id: string;
	name: string;
	/** 学习目标：这个项目要达成什么。 */
	goal: string;
	description: string;
	/** 学科或领域标签。 */
	subject: string;
	status: ProjectStatus;
	createdAt: string;
	updatedAt: string;
	progress: ProgressSummary;
	/**
	 * 项目下的资源。
	 *
	 * 这一列是 `Resource.projectIds` 的镜像，**不参与查询**：项目资源列表
	 * 一律以资源自己声明的归属为准（见仓储层 `listResourcesByProject`），
	 * 因此同一份资料可以被多个项目共享，而不会出现两处写法分叉。
	 */
	resourceIds: string[];
	/**
	 * 项目覆盖的知识节点。
	 *
	 * 权威关系在知识点（经章节归属项目）；这里只是同一份关系的镜像，
	 * 与资源的 `resourceIds` 一样不参与查询。
	 */
	knowledgeNodeIds: string[];
	taskIds: string[];
	assessmentIds: string[];
	mentorSessionIds: string[];
	/**
	 * 逐类关系的可查询状态。
	 *
	 * Mock 与真实 API 返回的都是这一份形状，仓储层的分派因此不会丢字段：
	 * 界面据此区分「确实没有关系」与「关系尚未持久化」。
	 */
	relationsAvailability: RelationsAvailability;
}

/**
 * 创建学习项目时需要填写的字段。
 *
 * Mock 与真实 API 共用这一份契约，因此上层调用方不必关心当前的数据源。
 * 归属用户不在其中——归属由服务端从身份请求头确定。
 */
export interface ProjectDraft {
	name: string;
	subject: string;
	goal: string;
	description: string;
	status?: ProjectStatus;
}

/**
 * 更新学习项目时可修改的字段。
 *
 * 未提供的字段保持原值；归属用户与创建时间不可修改。
 */
export type ProjectPatch = Partial<
	Pick<LearningProject, 'name' | 'subject' | 'goal' | 'description' | 'status'>
>;

/**
 * 学习资源。
 *
 * `sourceLocation` 只在原始资料确实提供章节或页码时才填写——宁可没有，
 * 也不能编造页码。`modelSummary` 是模型生成的摘要，必须与 `sourceExcerpt`
 * （原文摘录）在界面上区分开。
 */
export interface Resource {
	id: string;
	title: string;
	type: ResourceType;
	/** 分类，例如「教材」「论文」「课程」。 */
	category: string;
	/** 来源名称，例如书名、站点名。 */
	sourceName: string;
	sourceUrl?: string;
	updatedAt: string;
	/** 关联的学习项目。 */
	projectIds: string[];
	/** 原始资料中的位置信息；没有可靠来源时省略。 */
	sourceLocation?: {
		chapter?: string;
		page?: number;
	};
	/** 模型生成的摘要。 */
	modelSummary: string;
	/** 原文摘录。 */
	sourceExcerpt?: string;
	/** 摘要的来源性质。真实资源没有模型摘要时为 `none`。 */
	summaryBasis: ResourceSummaryBasis;
	keywords: string[];
	file?: { name: string; sizeBytes: number };
	/** Confirmed webpage snapshot provenance; no original file is stored. */
	webSnapshot?: ResourceWebSnapshot;
}

export interface ResourceWebSnapshot {
	requestedUrl: string;
	resolvedUrl: string;
	fetchedAt: string;
	contentType: string;
	charset: string;
	extractorVersion: string;
	textChars: number;
	textBytes: number;
	truncated: boolean;
	truncationReason?: string;
}

/** A reviewed webpage preview; not a resource until confirmation. */
export interface WebPreview {
	candidateId: string;
	status: string;
	projectId?: string;
	title: string;
	sourceName: string;
	requestedUrl: string;
	resolvedUrl: string;
	excerpt: string;
	/** Present only when reopening one pending preview. */
	text?: string;
	textBytes: number;
	textChars: number;
	paragraphCount: number;
	truncated: boolean;
	truncationReason?: string;
	coverage: ResourceWebCoverage;
	fetchedAt: string;
	expiresAt: string;
	createdAt: string;
	resourceId?: string;
}

/** 创建资源的输入。只有 `title` 必填，其余取中性默认值。 */
export interface ResourceDraft {
	title: string;
	type?: ResourceType;
	category?: string;
	sourceName?: string;
	sourceUrl?: string;
	sourceChapter?: string;
	sourcePage?: number;
	modelSummary?: string;
	sourceExcerpt?: string;
	summaryBasis?: ResourceSummaryBasis;
	keywords?: string[];
	/** 关联的项目；不传表示不关联任何项目。 */
	projectIds?: string[];
}

/** 资源列表的查询条件。项目、分类、类型精确匹配；`q` 同时匹配标题与来源名称。 */
export interface ResourceQueryOptions {
	projectId?: string;
	category?: string;
	type?: ResourceType;
	q?: string;
}

/**
 * 更新资源的补丁。
 *
 * `projectIds` 特殊：**提供即全量替换**关联（空数组表示解除全部关联），
 * 不提供则保持原样。其余字段提供才修改。
 */
export type ResourcePatch = Partial<ResourceDraft>;

/** 知识章节：知识结构的顶层容器，必须归属一个学习项目。 */
export interface KnowledgeChapter {
	id: string;
	/** 所属学习项目。章节不能在项目之间搬家。 */
	projectId: string;
	title: string;
	description: string;
	/** 章节排序位置；相等时按创建时间兜底。 */
	position: number;
	/** 章节下的知识点 id（派生值，由节点表决定）。 */
	nodeIds: string[];
}

/** 知识节点：一个可被追溯到资源的学习点。 */
export interface KnowledgeNode {
	id: string;
	chapterId: string;
	/** 所属学习项目（经章节派生，只读）。 */
	projectId: string;
	title: string;
	/** 学习目标：这个知识点要掌握什么。 */
	objective: string;
	/** 章节内的排序位置；相等时按 id 兜底。 */
	position: number;
	/** 前置知识点（同一项目内）。 */
	prerequisiteIds: string[];
	/** 支撑这个知识点的资源。 */
	resourceIds: string[];
	/**
	 * 掌握度摘要。
	 *
	 * **可选**：掌握度由已完成的评估推导；没有证据覆盖时后端不返回该字段，
	 * 界面因此显示「未评估」，而不是把"还没测过"伪装成一个等级。
	 */
	mastery?: MasterySummary;
}

/** 创建知识章节的输入。所属项目与标题必填。 */
export interface ChapterDraft {
	projectId: string;
	title: string;
	description?: string;
	/** 省略时排在项目末尾。 */
	position?: number;
}

/** 更新知识章节的补丁。`projectId` 不可修改。 */
export type ChapterPatch = Partial<Omit<ChapterDraft, 'projectId'>>;

/** 创建知识节点的输入。所属章节与标题必填。 */
export interface KnowledgeNodeDraft {
	chapterId: string;
	title: string;
	objective?: string;
	position?: number;
	prerequisiteIds?: string[];
	resourceIds?: string[];
}

/**
 * 更新知识节点的补丁。
 *
 * `prerequisiteIds` / `resourceIds` 提供即**全量替换**（空数组表示解除全部关联），
 * 不提供表示保持原样；`chapterId` 只允许在同一项目内移动。
 */
export type KnowledgeNodePatch = Partial<KnowledgeNodeDraft>;

/** 知识节点的查询条件。 */
export interface KnowledgeQueryOptions {
	projectId?: string;
	chapterId?: string;
	resourceId?: string;
}

/** 学习任务。 */
export interface LearningTask {
	id: string;
	projectId: string;
	title: string;
	detail: string;
	status: TaskStatus;
	priority: 'low' | 'normal' | 'high';
	/** 截止日期（ISO 日期）。 */
	dueDate?: string;
	/** 预计投入时长（分钟）。 */
	estimatedMinutes: number;
	createdAt: string;
	completedAt?: string;
	/**
	 * 支撑这个任务的知识节点。
	 *
	 * 后端目前**不提供**该关系：解析层回退成空数组，含义是「未知」而不是
	 * 「确实没有知识点」。关系接入后端之前，界面不得据此下结论。
	 */
	knowledgeNodeIds: string[];
}

/** 创建学习任务的输入。所属项目与标题必填。 */
export interface TaskDraft {
	projectId: string;
	title: string;
	detail?: string;
	status?: TaskStatus;
	priority?: LearningTask['priority'];
	/** 截止日期（`YYYY-MM-DD`）；不传表示没有截止日期。 */
	dueDate?: string;
	estimatedMinutes?: number;
}

/**
 * 更新学习任务的补丁。
 *
 * `dueDate` 特殊：传 `null` 表示**清空**截止日期，不传表示保持原样。
 * `projectId` 不可修改——任务在项目之间搬家是另一个产品问题。
 */
export type TaskPatch = Partial<Omit<TaskDraft, 'projectId' | 'dueDate'>> & {
	dueDate?: string | null;
};

/** 任务列表的查询条件。 */
export interface TaskQueryOptions {
	projectId?: string;
	status?: TaskStatus;
}

/** 评估记录。只记录已有的评估结果，不负责出题与评分。 */
export type AssessmentStatus = 'draft' | 'completed';

/** 可客观判定的题型。主观题不在本阶段，不会出现在这里。 */
export type QuestionKind = 'single-choice' | 'true-false';

/** 一次评估（摘要）。草稿没有分数与完成时间。 */
export interface Assessment {
	id: string;
	projectId: string;
	title: string;
	description: string;
	kind: AssessmentKind;
	status: AssessmentStatus;
	/** 被评估的知识点。 */
	knowledgeNodeIds: string[];
	questionCount: number;
	/** 提交后才有；草稿为 `undefined`。 */
	score?: number;
	maxScore?: number;
	completedAt?: string;
	createdAt: string;
	updatedAt: string;
}

/** 作答视图里的题目：**不含**正确答案。 */
export interface AssessmentQuestion {
	id: string;
	position: number;
	kind: QuestionKind;
	prompt: string;
	options: string[];
	points: number;
}

/** 创建 / 编辑题目时的输入。判断题的选项由服务端固定。 */
export interface AssessmentQuestionDraft {
	kind: QuestionKind;
	prompt: string;
	options: string[];
	correctIndex: number;
	points: number;
}

/** 创建评估的输入。项目与标题必填，至少一道题。 */
export interface AssessmentDraft {
	projectId: string;
	title: string;
	description?: string;
	kind?: AssessmentKind;
	knowledgeNodeIds?: string[];
	questions: AssessmentQuestionDraft[];
}

/** 更新评估的补丁。仅草稿可更新；`projectId` 不可修改。 */
export type AssessmentPatch = Partial<Omit<AssessmentDraft, 'projectId'>>;

/** 评估详情（作答视图）。 */
export interface AssessmentDetail {
	assessment: Assessment;
	questions: AssessmentQuestion[];
}

/** 结果视图里的题目：正确答案、本人选择与得分。 */
export interface AssessmentQuestionResult {
	questionId: string;
	position: number;
	kind: QuestionKind;
	prompt: string;
	options: string[];
	correctIndex: number;
	selectedIndex: number;
	isCorrect: boolean;
	points: number;
	pointsAwarded: number;
	/** 解析；导师出题的评估才有。 */
	explanation?: string;
	/** 题目的原文依据；只有导师出题的评估才有。 */
	source?: { citations: MentorCitation[] } | null;
}

/** 评估结果。 */
export interface AssessmentResult {
	assessment: Assessment;
	questions: AssessmentQuestionResult[];
}

/** 评估列表的查询条件。 */
export interface AssessmentQueryOptions {
	projectId?: string;
	status?: AssessmentStatus;
}

/** 最近活动记录。 */
export interface ActivityEvent {
	id: string;
	/** 所属项目；没有项目上下文的资源操作等为 `null`。 */
	projectId: string | null;
	/** 发生时的项目名快照：项目删除后仍可展示。 */
	projectName?: string;
	kind: ActivityKind;
	title: string;
	detail: string;
	occurredAt: string;
	/** 活动产生的结果描述。 */
	outcome?: string;
	/** 关联的实体 ID（会话、评估、任务……）；不参与展示解析。 */
	relatedId?: string;
}

/** 活动列表的查询条件。 */
export interface ActivityQueryOptions {
	projectId?: string;
	/** 条数上限（1–100，默认 20）。 */
	limit?: number;
}

/** 导师会话中的一次工具调用。 */
export interface ToolCall {
	id: string;
	name: string;
	status: ToolCallStatus;
	/** 调用入参摘要。 */
	input: string;
	/** 返回结果摘要。 */
	resultSummary?: string;
	startedAt: string;
	durationMs?: number;
}

/** 一条对话消息。 */
export interface ChatMessage {
	id: string;
	role: 'user' | 'assistant' | 'system';
	content: string;
	createdAt: string;
	toolCalls?: ToolCall[];
	citations?: MentorCitation[];
	/** 演示数据也可以带上与真实消息同形的回答范围与检索记录。 */
	answerScope?: MentorAnswerScope;
	teachingApproach?: MentorTeachingApproach;
	answerResourceIds?: string[];
	answerFocusResourceId?: string;
	answerFocusParagraphId?: string;
	retrieval?: MentorRetrieval;
	suggestions?: MentorSuggestionBlock;
}

/**
 * AI 导师会话。
 *
 * 每个会话都归属于一个学习项目——导师是为项目服务的，而不是一个游离的
 * 通用聊天入口。
 */
export interface MentorSession {
	id: string;
	projectId: string;
	title: string;
	selectedResourceIds?: string[];
	createdAt: string;
	updatedAt: string;
	archivedAt?: string | null;
	messages: ChatMessage[];
}

/** 一次导师回答的资料范围：普通对话 / 整个项目 / 已选资料。 */
export type MentorAnswerScope = 'general' | 'project' | 'selected';

/** 每轮请求的教学方式；auto 由导师按问题自行选择。 */
export type MentorTeachingApproach = 'auto' | 'direct' | 'hint' | 'guided';

/** 资源回答轮次的检索覆盖情况（服务端记录，不由模型生成）。 */
export interface MentorRetrieval {
	scope: MentorAnswerScope;
	searchedResources: number;
	searchedParagraphs: number;
	/** 实际作为证据传给模型的段落数；旧消息可能没有这个字段。 */
	evidenceParagraphs?: number;
	unreadable: { resourceId: string; reason: string }[];
	unavailableSelected: string[];
	partial: boolean;
	reasons: string[];
}

/** 导师消息的持久化状态。 */
export type MentorMessageStatus = 'complete' | 'streaming' | 'interrupted' | 'failed';

/** 一条真实的导师会话摘要（不含消息正文）。 */
export interface MentorSessionSummary {
	id: string;
	projectId: string;
	projectName: string;
	title: string;
	projectAvailable: boolean;
	archivedAt?: string | null;
	/** 本轮选中的资料：导师只能读到这些。 */
	selectedResourceIds: string[];
	createdAt: string;
	updatedAt: string;
}

/**
 * 一条**由工具实际返回**的原文引用。
 *
 * 模型在正文里提到的来源不算数：只有资源工具返回过的段落才会出现在这里，
 * 因此它可以被展开成确切原文。
 */
export interface MentorCitation {
	resourceId: string;
	paragraphId: string;
	quote: string;
	sourceName: string;
	/** PDF physical page (1-based); omitted for TXT/Markdown and old citations. */
	page?: number;
	/** 来源已删除或移出项目时为 false（原文会被省略）。 */
	available?: boolean;
}

/** 导师生成的练习题（确认前只是草稿）。 */
export interface MentorExerciseQuestion {
	prompt: string;
	options: string[];
	correctIndex: number;
	explanation: string;
	citations: MentorCitation[];
}

export interface MentorExerciseUnreadable {
	resourceId: string;
	reason: string;
	message?: string;
}

/** 阅读页「练两题」的快速开始结果；题目内容需再从评估详情读取。 */
export interface QuickPracticeResult {
	assessmentId: string;
	status: 'ready';
}

export interface MentorExerciseDraft {
	id: string;
	sessionId: string;
	projectId: string;
	status: 'pending' | 'confirmed' | 'invalid';
	title: string;
	resourceIds: string[];
	questions: MentorExerciseQuestion[];
	unreadable: MentorExerciseUnreadable[];
	unavailableResourceIds: string[];
	assessmentId?: string;
	createdAt: string;
	updatedAt: string;
}

/** 单段原文（用于展开引用）。 */
export interface ResourceSegment {
	resourceId: string;
	resourceTitle: string;
	paragraphId: string;
	text: string;
	sourceName: string;
	/** PDF physical page (1-based); TXT/Markdown paragraphs omit it. */
	page?: number;
}

export interface ResourceTextParagraph {
	paragraphId: string;
	text: string;
	/** PDF physical page (1-based); TXT/Markdown omit it. */
	page?: number;
	/**
	 * True when the server hard-cut this paragraph at its character limit and the
	 * next paragraph continues it. Do not infer continuation from text length.
	 */
	continues?: boolean;
}

export interface ResourceTextCoverage {
	pageCount: number;
	pagesProcessed: number;
	textChars: number;
	truncated: boolean;
	truncationReason?: string;
}

export interface ResourceWebCoverage {
	htmlBytes: number;
	textChars: number;
	paragraphCount: number;
	characterLimit: number;
	paragraphLimit: number;
	truncated: boolean;
	truncationReason?: string;
}

/** Whole readable original, in source order. */
export interface ResourceText {
	resourceId: string;
	resourceTitle: string;
	sourceName: string;
	kind: 'text' | 'pdf' | 'web';
	paragraphs: ResourceTextParagraph[];
	pageCount?: number;
	truncated: boolean;
	coverage?: ResourceTextCoverage;
	webCoverage?: ResourceWebCoverage;
}

/** A verified reading selection sent with a mentor question. */
export interface MentorFocus {
	resourceId: string;
	paragraphId: string;
}

/** 导师消息里的工具调用记录。 */
export interface MentorToolCall {
	id: string;
	name: string;
	status: string;
	inputSummary: string;
	resultSummary: string;
	durationMs: number;
}

export interface MentorSuggestionItem {
	code: string;
	targetType: 'review' | 'task' | 'knowledge_node';
	targetId: string;
	title: string;
	reason: string;
	facts: Record<string, unknown>;
}

export interface MentorSuggestionBlock {
	asOf: string;
	dateBasis: 'client' | 'server';
	status: 'ok' | 'empty' | 'failed';
	items: MentorSuggestionItem[];
	truncated: boolean;
	emptyReason?: string;
}

/** 一条真实的导师消息。 */
export interface MentorMessage {
	id: string;
	role: 'user' | 'assistant' | 'system';
	content: string;
	status: MentorMessageStatus;
	errorCode?: string;
	toolCalls: MentorToolCall[];
	citations: MentorCitation[];
	/** 用户消息：这一问按什么范围回答。 */
	answerScope?: MentorAnswerScope;
	/** 用户消息：这一问请求的教学方式；旧消息没有记录。 */
	teachingApproach?: MentorTeachingApproach;
	/** 用户消息：发送时记录的已选资料 ID（重试沿用）。 */
	answerResourceIds?: string[];
	/** 用户消息：选段提问的资料/段落。 */
	answerFocusResourceId?: string;
	answerFocusParagraphId?: string;
	/** 助手消息：服务端建议块，独立于模型正文。 */
	suggestions?: MentorSuggestionBlock;
	/** 助手消息：检索覆盖情况。 */
	retrieval?: MentorRetrieval;
	createdAt: string;
	completedAt?: string;
}

/** 消息分页响应。 */
export interface MentorMessagePage {
	items: MentorMessage[];
	hasMore: boolean;
	nextBefore?: string;
	running: boolean;
}

/** 导师流式事件（OpenTutor 自己的协议，不是 AgentScope 事件）。 */
export type MentorStreamEvent =
	| {
			type: 'message_start';
			sessionId: string;
			userMessageId: string;
			messageId: string;
			createdAt: string;
			/** 服务端记录的请求；null 表示改版前无请求。 */
			teachingApproach: MentorTeachingApproach | null;
			/** 服务端是否报告了该字段；false 表示后端不支持，不能声称已生效。 */
			teachingApproachReported: boolean;
	  }
	| { type: 'suggestions'; suggestions: MentorSuggestionBlock }
	| { type: 'text_delta'; messageId: string; delta: string }
	| {
			type: 'tool_start';
			messageId: string;
			toolCallId: string;
			name: string;
			inputSummary: string;
	  }
	| {
			type: 'tool_end';
			messageId: string;
			toolCallId: string;
			name: string;
			status: string;
			resultSummary: string;
			durationMs: number;
			citations?: MentorCitation[];
	  }
	| {
			type: 'message_end';
			messageId: string;
			status: 'complete' | 'interrupted';
			completedAt?: string;
	  }
	| { type: 'error'; messageId?: string; code: string; message: string; retryable?: boolean };

/** 导师 Provider 凭据的公开元数据（永不包含 secret）。 */
/** 一条已保存的导师凭据；永不包含密钥。 */
export interface MentorCredential {
	id: string;
	name: string;
	provider: string;
	model: string;
	parameters: Record<string, unknown>;
	/** 运行只使用 active 的那一条。 */
	isActive: boolean;
	formatVersion: number;
	keyVersion: number;
	updatedAt: string;
}

export interface MentorCredentialList {
	items: MentorCredential[];
	activeId?: string;
}

/** 「测试连接」的结果；不会保存凭据。 */
export interface MentorCredentialTestResult {
	ok: boolean;
	/** 从发起请求到 Provider 返回首个响应的耗时。 */
	latencyMs: number;
}

/** Provider 凭据表单里的一个字段（由 AgentScope Credential Schema 归一化而来）。 */
export interface MentorProviderField {
	name: string;
	title: string;
	type: string;
	required: boolean;
	/** true 表示输入内容不应回显（密码类字段）。 */
	secret: boolean;
	default?: unknown;
	/** 来自 AgentScope schema 的字段说明，可为空。 */
	description?: string;
}

/** AgentScope 模型目录中的一项（离线 YAML，不调用 Provider）。 */
export interface MentorModelCard {
	name: string;
	label: string;
	status: 'active' | 'deprecated' | 'sunset';
	deprecatedAt?: string;
	contextSize: number;
	outputSize: number;
	inputTypes: string[];
	outputTypes: string[];
}

/** AgentScope 支持的 Provider 及其凭据字段。 */
export interface MentorProviderSchema {
	/** 凭据类型，例如 `openai_credential`；保存时作为 `credential.type`。 */
	type: string;
	title: string;
	fields: MentorProviderField[];
}

/**
 * 计划里展示的任务信息。
 *
 * **不落库**：全部由任务侧联表派生。计划只保存"哪个任务安排在哪一天"，
 * 因此标题、状态、优先级、截止日期、预计时长永远只有一份。
 */
export interface PlanTaskInfo {
	taskId: string;
	projectId: string;
	projectName: string;
	title: string;
	status: TaskStatus;
	priority: LearningTask['priority'];
	/** 任务截止日期（与计划日期无关）。 */
	dueDate?: string;
	/** 用户填写的预计时长，不是实测。 */
	estimatedMinutes: number;
	completedAt?: string;
}

/** 一条计划安排：任务安排在某个日期。 */
export interface PlanEntry extends PlanTaskInfo {
	/** 安排记录的 id（移动 / 取消用它，而不是任务 id）。 */
	id: string;
	/** YYYY-MM-DD。 */
	plannedDate: string;
}

/** 未安排候选任务。 */
export type PlanTaskCandidate = PlanTaskInfo;

/** 执行摘要（口径见 openspec/changes/study-plan/design.md D5）。 */
export interface PlanSummary {
	/** 统计口径的"今天"（min(today, to)）。 */
	asOf: string;
	duePlanned: number;
	dueCompleted: number;
	duePlannedMinutes: number;
	dueCompletedMinutes: number;
	overdue: number;
	futurePlanned: number;
	/** 没有到期安排时为 `null`（界面显示「—」）。 */
	completionRate: number | null;
}

/** 区间查询结果。 */
export interface PlanView {
	entries: PlanEntry[];
	summary: PlanSummary;
	unscheduledTasks: PlanTaskCandidate[];
	/** 追加的复习入口；任务条目与摘要语义不变。 */
	reviewEntries: PlanReviewEntry[];
}

/** 题库条目的复练尝试。 */
export interface QuestionBankAttempt {
	id: string;
	selectedIndex: number;
	isCorrect: boolean;
	answeredAt: string;
}

/** 题库条目的复习安排。 */
export interface QuestionBankReview {
	id: string;
	bankItemId: string;
	projectId: string;
	title: string;
	plannedDate: string;
	attemptCount: number;
	lastCorrect?: boolean | null;
}

/** 收藏的错题快照。 */
export interface QuestionBankItem {
	id: string;
	projectId: string;
	/** 来源评估/题目；删除评估后为空，快照仍保留。 */
	assessmentId?: string;
	assessmentQuestionId?: string;
	prompt: string;
	options: string[];
	kind: QuestionKind;
	/** `assessment`：来自错题收藏；`import`：来自 CSV 导入。 */
	origin: 'assessment' | 'import';
	/** 导入题没有原始作答，这两个字段为空。 */
	originalSelectedIndex?: number;
	originalAnsweredAt?: string;
	knowledgeNodeIds: string[];
	revealed: boolean;
	correctIndex?: number;
	explanation?: string;
	source?: { citations: MentorCitation[] } | null;
	attempts: QuestionBankAttempt[];
	review?: QuestionBankReview | null;
	createdAt: string;
	updatedAt: string;
}

export type QuestionImportRowStatus = 'importable' | 'duplicate' | 'invalid' | 'imported';

/** CSV 预览/导入中的一行；`line` 是物理行号（表头为第 1 行）。 */
export interface QuestionImportRow {
	line: number;
	status: QuestionImportRowStatus;
	prompt: string;
	options: string[];
	correctIndex?: number;
	reason?: string;
	message?: string;
}

export interface QuestionImportPreview {
	total: number;
	importable: number;
	duplicate: number;
	invalid: number;
	rows: QuestionImportRow[];
}

export interface QuestionImportResult {
	total: number;
	imported: number;
	duplicate: number;
	invalid: number;
	rows: QuestionImportRow[];
}

/** 学习计划里的复习入口。 */
export interface PlanReviewEntry {
	id: string;
	bankItemId: string;
	projectId: string;
	title: string;
	plannedDate: string;
	attemptCount: number;
	lastCorrect?: boolean | null;
}

/** 学习计划的查询条件。 */
export interface PlanQueryOptions {
	/** YYYY-MM-DD。 */
	from: string;
	/** YYYY-MM-DD；与 from 的跨度不超过 62 天。 */
	to: string;
	/** 用户本地日期；省略时由服务端取当天。 */
	today?: string;
}

/** 学习实验室中的一个实验。 */
export interface Experiment {
	id: string;
	name: string;
	type: ExperimentType;
	/** 关联项目；跨项目实验省略。 */
	projectId?: string;
	status: ExperimentStatus;
	description: string;
	/** 该活动类型是否已实现；未实现时界面应给出说明。 */
	supported: boolean;
	updatedAt: string;
}

/** 学习者个人设置。 */
export interface LearnerProfile {
	displayName: string;
	timezone: string;
	/** 每日学习目标时长（分钟）。 */
	dailyGoalMinutes: number;
	theme: ThemePreference;
}
