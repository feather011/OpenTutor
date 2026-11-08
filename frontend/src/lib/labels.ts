import type {
	ActivityKind,
	AssessmentKind,
	EvidenceBasis,
	ExperimentStatus,
	ExperimentType,
	MasteryLevel,
	ProjectStatus,
	ResourceType,
	StudyPlanItemKind,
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

export const resourceTypeLabels: Record<ResourceType, string> = {
	document: '文档',
	paper: '论文',
	video: '视频',
	web: '网页',
	note: '笔记',
};

export const activityKindLabels: Record<ActivityKind, string> = {
	session: '导师会话',
	assessment: '评估',
	resource: '资源',
	task: '任务',
	experiment: '实验',
};

export const assessmentKindLabels: Record<AssessmentKind, string> = {
	quiz: '自测',
	practice: '练习',
	project: '项目作业',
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

export const studyPlanItemKindLabels: Record<StudyPlanItemKind, string> = {
	task: '任务',
	resource: '资源',
	assessment: '评估',
	mentor: '导师对话',
};

/** 计划条目的类型文案。 */
