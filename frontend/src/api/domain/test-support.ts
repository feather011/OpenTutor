/**
 * 数据源分派层的前端测试支撑。
 *
 * 这些工具**只服务于测试**：它们不参与任何运行时路径，也不会被打进前端产物
 * （没有任何应用代码 import 本文件）。
 *
 * 提供三样东西：
 *
 * 1. **环境替身**：让用例能以指定的数据源模式（`mock` / `api` / `hybrid`）
 *    重新加载 `source.ts` 与 `learning.ts`——这两个模块在**加载时**解析配置，
 *    因此必须重置模块注册表后再动态 import；
 * 2. **fetch 替身**：记录请求并返回构造好的响应，测试**不依赖真实后端**；
 * 3. **契约样本**：与后端响应契约一致的 `LearningProject` JSON。
 */

import { vi } from 'vitest';

import type { ProjectDraft, ProjectPatch } from '@/domain/learning';

/* ------------------------------ 数据源模式 ------------------------------ */

/** 让下一次动态 import 以指定的数据源配置重新加载模块。 */
export interface SourceEnv {
	/** `VITE_OT_DATA_SOURCE`；`undefined` 表示未配置。 */
	mode?: string;
	/** `VITE_OT_HYBRID_DOMAINS`；`undefined` 表示未配置。 */
	domains?: string;
}

/**
 * 让下一次动态 import 以指定的数据源配置重新加载模块。
 *
 * 配置在**模块加载时**解析并冻结，因此必须：
 * 先改环境变量 → 再重置模块注册表 → 最后动态 import。
 * 顺序反了就会拿到上一次用例残留的配置。
 */
async function reloadWith<T>(loader: () => Promise<unknown>, env: SourceEnv): Promise<T> {
	vi.stubEnv('VITE_OT_DATA_SOURCE', env.mode);
	vi.stubEnv('VITE_OT_HYBRID_DOMAINS', env.domains);
	vi.resetModules();
	return (await loader()) as T;
}

/** 以指定数据源配置重新加载 `source.ts`。 */
export function loadSource<T>(env: SourceEnv): Promise<T> {
	return reloadWith<T>(() => import('./source'), env);
}

/** 以指定数据源配置重新加载 `learning.ts`（分派出口）。 */
export function loadLearning<T>(env: SourceEnv): Promise<T> {
	return reloadWith<T>(() => import('./learning'), env);
}

/* -------------------------------- fetch -------------------------------- */

/** 一次被记录下来的请求。 */
export interface RecordedCall {
	/** 请求 URL（相对路径，例如 `/api/projects`）。 */
	url: string;
	/** HTTP 方法。 */
	method: string;
	/** 请求头（键名保持调用方给的大小写）。 */
	headers: Record<string, string>;
	/** 请求体原文；没有请求体时为 `undefined`。 */
	body: string | undefined;
}

/** fetch 替身。 */
export interface FetchStub {
	/** `vi.fn()` 本身，需要断言"是否被调用"时用它。 */
	mock: ReturnType<typeof vi.fn>;
	/** 按顺序记录下来的请求。 */
	calls: RecordedCall[];
}

/** 构造一个 JSON 响应。 */
export function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' },
	});
}

/** 构造一个非 JSON 响应（例如代理返回的 HTML 错误页）。 */
export function textResponse(text: string, status = 200): Response {
	return new Response(text, {
		status,
		headers: { 'Content-Type': 'text/html' },
	});
}

/** 读取请求头（大小写不敏感）。 */
export function headerOf(call: RecordedCall, name: string): string | undefined {
	const target = name.toLowerCase();
	for (const [key, value] of Object.entries(call.headers)) {
		if (key.toLowerCase() === target) {
			return value;
		}
	}
	return undefined;
}

/**
 * 安装 fetch 替身。
 *
 * 不传 `handler` 时统一返回空的 JSON 数组。
 */
export function installFetch(
	handler?: (call: RecordedCall) => Response | Promise<Response>,
): FetchStub {
	const calls: RecordedCall[] = [];

	const mock = vi.fn(async (input: unknown, init?: RequestInit) => {
		const url =
			typeof input === 'string'
				? input
				: input instanceof URL
					? input.toString()
					: String(input);
		const call: RecordedCall = {
			url,
			method: init?.method ?? 'GET',
			headers: normalizeHeaders(init?.headers),
			body: typeof init?.body === 'string' ? init.body : undefined,
		};
		calls.push(call);
		return handler ? handler(call) : jsonResponse([]);
	});

	vi.stubGlobal('fetch', mock);
	return { mock, calls };
}

function normalizeHeaders(headers: HeadersInit | undefined): Record<string, string> {
	if (!headers) {
		return {};
	}
	if (typeof Headers !== 'undefined' && headers instanceof Headers) {
		return Object.fromEntries(headers.entries());
	}
	if (Array.isArray(headers)) {
		return Object.fromEntries(headers);
	}
	return { ...(headers as Record<string, string>) };
}

/* ------------------------------ localStorage ---------------------------- */

/** 内存版 localStorage。 */
export interface MemoryStorage {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
	clear(): void;
	readonly length: number;
}

/** 创建一个内存版 localStorage。 */
export function createMemoryStorage(initial: Record<string, string> = {}): MemoryStorage {
	const map = new Map<string, string>(Object.entries(initial));
	return {
		getItem: (key) => (map.has(key) ? (map.get(key) as string) : null),
		setItem: (key, value) => {
			map.set(key, value);
		},
		removeItem: (key) => {
			map.delete(key);
		},
		clear: () => map.clear(),
		get length() {
			return map.size;
		},
	};
}

/* ------------------------------ 契约样本 ------------------------------- */

/**
 * 与后端响应契约一致的 `LearningProject` JSON。
 *
 * 字段集合 = 前端领域类型的 15 个字段 + `relationsAvailability`
 * （见 `backend/app/schemas/projects.py`）。
 */
export function projectPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		id: 'p-1',
		name: '线性代数',
		goal: '掌握矩阵与向量',
		description: '第一阶段',
		subject: '数学',
		status: 'active',
		createdAt: '2026-11-10T15:45:57.259Z',
		updatedAt: '2026-11-10T15:45:57.259Z',
		progress: {
			percent: 0,
			basis: 'estimated',
			updatedAt: '2026-11-10T15:45:57.259Z',
			evidenceCount: 0,
			summary: '暂无学习证据：还没有评估记录或已完成任务，进度按 0 计入。',
		},
		resourceIds: [],
		knowledgeNodeIds: [],
		taskIds: [],
		assessmentIds: [],
		mentorSessionIds: [],
		relationsAvailability: {
			resourceIds: 'unavailable',
			knowledgeNodeIds: 'unavailable',
			taskIds: 'unavailable',
			assessmentIds: 'unavailable',
			mentorSessionIds: 'unavailable',
		},
		...overrides,
	};
}

/** 一份合法的创建草稿。 */
export function draftPayload(overrides: Partial<ProjectDraft> = {}): ProjectDraft {
	return {
		name: '线性代数',
		subject: '数学',
		goal: '掌握矩阵与向量',
		description: '第一阶段',
		status: 'active',
		...overrides,
	};
}

/** 一份合法的更新补丁。 */
export function patchPayload(overrides: Partial<ProjectPatch> = {}): ProjectPatch {
	return { name: '改名后的项目', ...overrides };
}

/** 与后端活动契约一致的 JSON（`backend/app/schemas/activities.py`）。 */
export function activityPayload(
	overrides: Record<string, unknown> = {},
): Record<string, unknown> {
	return {
		id: 'act-1',
		projectId: 'p-1',
		projectName: '线性代数',
		kind: 'task',
		title: '完成了任务「读第 2 章」',
		detail: '任务已标记为完成',
		outcome: null,
		relatedId: 't-1',
		occurredAt: '2026-11-10T15:45:57.259Z',
		...overrides,
	};
}

/** 与后端评估摘要契约一致的 JSON（`backend/app/schemas/assessments.py`）。 */
export function assessmentPayload(
	overrides: Record<string, unknown> = {},
): Record<string, unknown> {
	return {
		id: 'a-1',
		projectId: 'p-1',
		title: '阶段自测',
		description: '',
		kind: 'quiz',
		status: 'completed',
		score: 2,
		maxScore: 2,
		knowledgeNodeIds: ['n-1'],
		questionCount: 1,
		createdAt: '2026-11-10T15:45:57.259Z',
		updatedAt: '2026-11-10T15:45:57.259Z',
		completedAt: '2026-11-10T15:45:57.259Z',
		...overrides,
	};
}

/** 作答视图里的题目（不含正确答案）。 */
function assessmentQuestionPayload(overrides: Record<string, unknown> = {}) {
	return {
		id: 'q-1',
		position: 1,
		kind: 'single-choice',
		prompt: '1+1=?',
		options: ['1', '2'],
		points: 2,
		...overrides,
	};
}

/** 评估详情（作答视图）。 */
export function assessmentDetailPayload(
	overrides: Record<string, unknown> = {},
): Record<string, unknown> {
	return {
		assessment: assessmentPayload(),
		questions: [assessmentQuestionPayload()],
		...overrides,
	};
}

/** 评估结果（含正确答案与本人作答）。 */
export function assessmentResultPayload(
	overrides: Record<string, unknown> = {},
): Record<string, unknown> {
	return {
		assessment: assessmentPayload(),
		questions: [
			{
				questionId: 'q-1',
				position: 1,
				kind: 'single-choice',
				prompt: '1+1=?',
				options: ['1', '2'],
				correctIndex: 1,
				selectedIndex: 1,
				isCorrect: true,
				points: 2,
				pointsAwarded: 2,
			},
		],
		...overrides,
	};
}

/** 与后端章节响应契约一致的 JSON（`backend/app/schemas/knowledge.py`）。 */
export function chapterPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		id: 'ch-1',
		projectId: 'p-1',
		title: '第一章',
		description: '',
		position: 0,
		nodeIds: [],
		createdAt: '2026-11-10T15:45:57.259Z',
		updatedAt: '2026-11-10T15:45:57.259Z',
		...overrides,
	};
}

/** 与后端知识点响应契约一致的 JSON（`mastery` 缺省 = 没有证据）。 */
export function knowledgeNodePayload(
	overrides: Record<string, unknown> = {},
): Record<string, unknown> {
	return {
		id: 'n-1',
		chapterId: 'ch-1',
		projectId: 'p-1',
		title: '向量',
		objective: '',
		position: 0,
		prerequisiteIds: [],
		resourceIds: [],
		createdAt: '2026-11-10T15:45:57.259Z',
		updatedAt: '2026-11-10T15:45:57.259Z',
		...overrides,
	};
}

/**
 * 与后端任务响应契约一致的 JSON。
 *
 * 字段集合 = 后端 `TaskResponse`（`backend/app/schemas/tasks.py`），
 * 即前端 `LearningTask` 去掉 `knowledgeNodeIds`——该字段后端尚未提供，
 * 解析层必须回退成空数组，不能编造知识点。
 */
export function taskPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		id: 't-1',
		projectId: 'p-1',
		title: '完成第 2 章习题',
		detail: '',
		status: 'todo',
		priority: 'normal',
		dueDate: null,
		estimatedMinutes: 30,
		createdAt: '2026-11-10T15:45:57.259Z',
		updatedAt: '2026-11-10T15:45:57.259Z',
		completedAt: null,
		...overrides,
	};
}

/**
 * 与后端资源响应契约一致的 JSON。
 *
 * 字段集合 = 前端 `Resource` 类型的 13 个字段（`sourceLocation` 可缺省）。
 */
export function resourcePayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		id: 'r-1',
		title: '线性代数及其应用',
		type: 'document',
		category: '教材',
		sourceName: 'Linear Algebra and Its Applications',
		sourceUrl: null,
		updatedAt: '2026-11-10T15:45:57.259Z',
		projectIds: [],
		sourceLocation: null,
		modelSummary: '',
		sourceExcerpt: null,
		summaryBasis: 'none',
		keywords: [],
		...overrides,
	};
}

/** 与后端计划条目契约一致的 JSON（`backend/app/schemas/plan.py`）。 */
export function planEntryPayload(
	overrides: Record<string, unknown> = {},
): Record<string, unknown> {
	return {
		id: 'pe-1',
		taskId: 't-1',
		projectId: 'p-1',
		projectName: '线性代数',
		title: '完成第 2 章习题',
		status: 'todo',
		priority: 'normal',
		dueDate: null,
		estimatedMinutes: 30,
		completedAt: null,
		plannedDate: '2026-11-20',
		...overrides,
	};
}

/** 未安排候选：没有 `id` 与 `plannedDate`。 */
export function planCandidatePayload(
	overrides: Record<string, unknown> = {},
): Record<string, unknown> {
	const payload = planEntryPayload(overrides);
	delete payload.id;
	delete payload.plannedDate;
	return payload;
}

/** 与后端计划摘要契约一致的 JSON。 */
export function planSummaryPayload(
	overrides: Record<string, unknown> = {},
): Record<string, unknown> {
	return {
		asOf: '2026-11-20',
		duePlanned: 2,
		dueCompleted: 1,
		duePlannedMinutes: 70,
		dueCompletedMinutes: 30,
		overdue: 1,
		futurePlanned: 1,
		completionRate: 50,
		...overrides,
	};
}

/** 一次区间查询的完整响应：安排 + 摘要 + 未安排候选。 */
export function planViewPayload(
	overrides: Record<string, unknown> = {},
): Record<string, unknown> {
	return {
		entries: [planEntryPayload()],
		summary: planSummaryPayload(),
		unscheduledTasks: [planCandidatePayload({ taskId: 't-2', title: '推导特征值' })],
		...overrides,
	};
}
