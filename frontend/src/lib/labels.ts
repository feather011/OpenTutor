import type {
	ActivityKind,
	AssessmentKind,
	AssessmentStatus,
	EvidenceBasis,
	ExperimentStatus,
	ExperimentType,
	MasteryLevel,
	ProjectStatus,
	ResourceSummaryBasis,
	ResourceType,
	TaskStatus,
} from '@/domain/learning';
import type { LearningTask } from '@/domain/learning';

/**
 * 领域枚举的显示文案与徽标样式。
 *
 * 枚举的**取值**在领域层保持语言中立（英文），中文文案集中在这里，
 * 页面只引用文案表，不在组件里散落硬编码字符串。
 */

type BadgeVariant = 'default' | 'secondary' | 'destructive' | 'outline' | 'ghost' | 'link';

export const projectStatusLabels: Record<ProjectStatus, string> = {
	active: '进行中',
	paused: '已暂停',
	completed: '已完成',
};

export const projectStatusVariants: Record<ProjectStatus, BadgeVariant> = {
	active: 'default',
	paused: 'outline',
	completed: 'secondary',
};

export const taskStatusLabels: Record<TaskStatus, string> = {
	todo: '待开始',
	'in-progress': '进行中',
	done: '已完成',
};

export const taskStatusVariants: Record<TaskStatus, BadgeVariant> = {
	todo: 'outline',
	'in-progress': 'secondary',
	done: 'default',
};

export const taskPriorityLabels: Record<LearningTask['priority'], string> = {
	low: '低',
	normal: '普通',
	high: '高',
};

export const masteryLevelLabels: Record<MasteryLevel, string> = {
	'not-started': '未开始',
	learning: '学习中',
	familiar: '基本掌握',
	mastered: '已掌握',
};

export const masteryLevelVariants: Record<MasteryLevel, BadgeVariant> = {
	'not-started': 'ghost',
	learning: 'secondary',
	familiar: 'outline',
	mastered: 'default',
};

/**
 * 数据**可用性**的显示文案。
 *
 * 四态含义：
 *
 * - `mock` → 演示数据：这个领域走的是演示数据集，不是真实记录；
 * - `api` → 真实数据：这个领域有真实后端接口，取到的是真实记录；
 * - `not-implemented` → 尚未接入后端：配置要求走真实后端，但这个领域
 *   **还没有**后端接口，取数会显式失败；
 * - `error` → 未能载入：这一次取数失败了（网络、业务错误等）。
 *
 * 两条不可越界的规则：
 *
 * - **没有后端接口的领域不得**被标成「真实数据」——那会让用户以为自己在看
 *   真实记录，实际上一个字都取不到；
 * - **API 来源不得**被标成「演示数据」——那是在贬低真实记录。
 *
 * 这里刻意**不**从 api 层引入类型：本模块是纯文案常量表，不依赖任何一层实现。
 * 键集合必须是 api 层 `DomainAvailability` 的**超集**：多写的键无害，
 * 少写一个键会在使用处被 TypeScript 拦下。
 */
type AvailabilityLabelKey = 'mock' | 'api' | 'not-implemented' | 'error';

export const availabilityLabels: Record<AvailabilityLabelKey, string> = {
	mock: '演示数据',
	api: '真实数据',
	'not-implemented': '尚未接入后端',
	error: '未能载入',
};

/**
 * 证据来源的显示文案。
 *
 * `mock` 一律显示为「演示数据」，界面上不允许把它当成真实测量结果。
 */
export const evidenceBasisLabels: Record<EvidenceBasis, string> = {
	recorded: '实测记录',
	estimated: '系统估算',
	mock: '演示数据',
};

export const evidenceBasisVariants: Record<EvidenceBasis, BadgeVariant> = {
	recorded: 'secondary',
	estimated: 'outline',
	mock: 'outline',
};

/**
 * 资源摘要来源的标签。
 *
 * `none` 表示"没有生成摘要"——真实资源由用户创建时就是这种状态。
 * 界面必须如实说"暂无摘要"，不能显示成"系统估算"。
 */
export const resourceSummaryBasisLabels: Record<ResourceSummaryBasis, string> = {
	recorded: '实测记录',
	estimated: '系统估算',
	mock: '演示数据',
	none: '暂无摘要',
};

export const resourceTypeLabels: Record<ResourceType, string> = {
	document: '文档',
	paper: '论文',
	video: '视频',
	web: '网页',
	note: '笔记',
};

export const activityKindLabels: Record<ActivityKind, string> = {
	project: '项目',
	resource: '资源',
	task: '任务',
	knowledge: '知识结构',
	assessment: '评估',
	session: '导师会话',
	experiment: '实验',
};

export const assessmentKindLabels: Record<AssessmentKind, string> = {
	quiz: '自测',
	practice: '练习',
	project: '项目作业',
};

/** 评估状态：草稿等待作答，提交后冻结。 */
export const assessmentStatusLabels: Record<AssessmentStatus, string> = {
	draft: '待作答',
	completed: '已完成',
};

export const experimentTypeLabels: Record<ExperimentType, string> = {
	simulation: '交互模拟',
	notebook: '实验笔记本',
	'quiz-lab': '练习实验室',
};

export const experimentStatusLabels: Record<ExperimentStatus, string> = {
	ready: '可运行',
	draft: '草稿',
	unsupported: '尚未实现',
};
