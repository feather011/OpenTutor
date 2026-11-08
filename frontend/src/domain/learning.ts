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

/** 一条可追溯的证据引用。 */
export interface EvidenceRef {
	/** 证据的类型。 */
	basis: EvidenceBasis;
	/** 来源描述，例如「资源《…》第 12 页」「评估记录 #3」。 */
	source: string;
	/** 补充说明，例如为什么这条证据支持该结论。 */
	note?: string;
}

/** 学习项目的状态。 */
export type ProjectStatus = 'active' | 'paused' | 'completed';

/** 资源类型。 */
export type ResourceType = 'document' | 'paper' | 'video' | 'web' | 'note';

/** 任务状态。 */
export type TaskStatus = 'todo' | 'in-progress' | 'done';

/** 活动类型。 */
export type ActivityKind = 'session' | 'assessment' | 'resource' | 'task' | 'experiment';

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

/** 计划条目类型。 */
export type StudyPlanItemKind = 'task' | 'resource' | 'assessment' | 'mentor';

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
	 * 与资源不同，一个知识点只归属一个项目，因此这条关系以项目侧为准。
	 */
	knowledgeNodeIds: string[];
	taskIds: string[];
	assessmentIds: string[];
	mentorSessionIds: string[];
}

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
	/** 摘要的来源性质。 */
	summaryBasis: EvidenceBasis;
	keywords: string[];
}

/** 知识章节。 */
export interface KnowledgeChapter {
	id: string;
	title: string;
	description: string;
	order: number;
	nodeIds: string[];
}

/** 知识节点：一个可被评估、可被追溯到资源的知识点。 */
export interface KnowledgeNode {
	id: string;
	chapterId: string;
	/** 父节点；顶级节点省略。 */
	parentId?: string;
	title: string;
	/** 学习目标：这个知识点要掌握什么。 */
	objective: string;
	/** 前置知识点。 */
	prerequisiteIds: string[];
	/** 支撑这个知识点的资源。 */
	resourceIds: string[];
	mastery: MasterySummary;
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
	knowledgeNodeIds: string[];
}

/** 评估记录。只记录已有的评估结果，不负责出题与评分。 */
export interface Assessment {
	id: string;
	projectId: string;
	title: string;
	kind: AssessmentKind;
	/** 被评估的知识点。 */
	knowledgeNodeIds: string[];
	score: number;
	maxScore: number;
	completedAt: string;
	basis: EvidenceBasis;
	/** 证据来源，必须能追溯到具体记录。 */
	evidence: EvidenceRef[];
}

/** 最近活动记录。 */
export interface ActivityEvent {
	id: string;
	projectId: string;
	kind: ActivityKind;
	title: string;
	detail: string;
	occurredAt: string;
	/** 活动产生的结果描述。 */
	outcome?: string;
	/** 关联的实体 ID（会话、评估、任务……）。 */
	relatedId?: string;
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
	createdAt: string;
	updatedAt: string;
	messages: ChatMessage[];
}

/** 学习计划中的一天。 */
export interface StudyPlanDay {
	/** YYYY-MM-DD。 */
	date: string;
	items: StudyPlanItem[];
}

/** 计划中的一个条目。 */
export interface StudyPlanItem {
	id: string;
	projectId: string;
	title: string;
	kind: StudyPlanItemKind;
	/** 预计时长（分钟）。 */
	estimatedMinutes: number;
	taskId?: string;
	resourceId?: string;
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
