/**
 * 学习项目的业务规则（纯业务层）。
 *
 * 这一层只放**规则**，不放传输细节：它不知道 HTTP、不知道错误响应体，
 * 也不知道数据来自演示数据还是真实后端。Mock 实现与 API 实现共用这里的
 * 规则，两种数据源因此对同一份输入给出同一个结论。
 *
 * 规则的取值与后端保持一致（`backend/app/domain/projects.py`）：
 *
 * | 规则 | 后端常量 | 取值 |
 * | --- | --- | --- |
 * | 项目名称最大长度 | `NAME_MAX_LENGTH` | 200 |
 * | 学科标签最大长度 | `SUBJECT_MAX_LENGTH` | 200 |
 * | 没有学习证据时的摘要 | `NO_EVIDENCE_SUMMARY` | 见下方常量 |
 *
 * 摘要文案**刻意不依赖创建时间**：项目被改名、改状态之后，这句话依然成立——
 * 它描述的是「目前没有证据」这一事实，而不是「刚创建」这一时刻。
 */

import type { LearningProject } from './learning';

/** 项目名称最大长度（与后端 `NAME_MAX_LENGTH` 一致）。 */
export const PROJECT_NAME_MAX_LENGTH = 200;

/** 学科 / 领域标签最大长度（与后端 `SUBJECT_MAX_LENGTH` 一致）。 */
export const PROJECT_SUBJECT_MAX_LENGTH = 200;

/**
 * 没有任何学习证据时的进度摘要。
 *
 * 与后端 `NO_EVIDENCE_SUMMARY` 逐字一致：Mock 与 API 报告同一句话，
 * 换数据源不会让界面上出现两种措辞。
 */
export const NO_EVIDENCE_SUMMARY = '暂无学习证据：还没有评估记录或已完成任务，进度按 0 计入。';

/**
 * 一次输入违规。
 *
 * `field` 与 `message` 与后端报错时给出的信息一一对应，因此上层不需要
 * 区分数据源就能展示同一条提示。
 */
export interface ProjectInputViolation {
	/** 出错的字段名（`name` / `subject`）。 */
	field: string;
	/** 面向用户的提示。 */
	message: string;
}

/** 违规的两种类型：为空、超长。 */
export type ProjectInputKind = 'empty' | 'too_long';

/**
 * 全部规范违规的**唯一来源**。
 *
 * Mock 直接抛出这里的对象；API 客户端把后端的 422 响应**翻译**回这里的
 * 对象（后端自己也会给出同样的措辞，见 `backend/app/domain/projects.py`）。
 * 两边因此给出同一个 `message` 与同一个 `details` 形状，上层不用写两套
 * 错误处理，也不用区分数据源。
 */
const NAME_EMPTY: ProjectInputViolation = {
	field: 'name',
	message: '项目名称不能为空',
};

const NAME_TOO_LONG: ProjectInputViolation = {
	field: 'name',
	message: `项目名称不能超过 ${PROJECT_NAME_MAX_LENGTH} 个字符`,
};

const SUBJECT_TOO_LONG: ProjectInputViolation = {
	field: 'subject',
	message: `学科标签不能超过 ${PROJECT_SUBJECT_MAX_LENGTH} 个字符`,
};

/** 全部规范违规，按此顺序查找。 */
const ALL_VIOLATIONS: readonly ProjectInputViolation[] = [
	NAME_EMPTY,
	NAME_TOO_LONG,
	SUBJECT_TOO_LONG,
];

/**
 * 按「字段 + 违规类型」取规范违规；没有对应规则时返回 `null`。
 *
 * 学科标签允许为空（后端给的是默认值 `""`），因此 `subject` + `empty`
 * 没有对应规则。
 */
export function projectInputViolation(
	field: string,
	kind: ProjectInputKind,
): ProjectInputViolation | null {
	if (field === 'name') {
		return kind === 'empty' ? NAME_EMPTY : NAME_TOO_LONG;
	}
	if (field === 'subject') {
		return kind === 'too_long' ? SUBJECT_TOO_LONG : null;
	}
	return null;
}

/**
 * 按**提示文案**反查规范违规；不是本层定义的措辞时返回 `null`。
 *
 * 用于把后端领域层给出的错误消息（后端自己也会说「项目名称不能为空」）
 * 翻译成本层的规范违规。
 */
export function findProjectInputViolation(message: string): ProjectInputViolation | null {
	return ALL_VIOLATIONS.find((violation) => violation.message === message) ?? null;
}

/**
 * 规范化项目名称：裁剪首尾空白。
 *
 * 只做规范化，不做判断——判断见 {@link checkProjectName}。
 */
export function normalizeProjectName(raw: string): string {
	return raw.trim();
}

/**
 * 按 **Unicode 码点** 数长度，而不是 UTF-16 码元。
 *
 * 后端请求模型的 `max_length` 由 pydantic 判定，用的是 Python `len`，即
 * **码点数**；JS 的 `String.length` 数的是 **UTF-16 码元**。两者对 BMP 字符
 * （汉字、字母、空格）完全一致，但对星平面字符（例如 emoji）不同：
 * `'😀'.length === 2`，而它只占 **一个** 码点。
 *
 * 若用 `String.length`，前端会比后端**更严**：150 个 emoji（150 码点 /
 * 300 码元）后端放行、前端判为超长——同一份输入在 Mock 与 API 两种数据源
 * 下结论相反，正是本模块要消除的分叉。
 */
function codePointLength(value: string): number {
	return [...value].length;
}

/**
 * 校验项目名称，返回违规信息；合法时返回 `null`。
 *
 * 规则与后端一致：
 *
 * - 原始长度不能超过 200（后端：请求模型的 `max_length`）；
 * - 裁剪后不能为空（后端：`_require_name`）；
 * - 裁剪后的长度不能超过 200（后端：`_require_name`）。
 *
 * **判定顺序必须与后端一致**：后端的 HTTP 路径先过请求模型（按**原始**长度
 * 拦），再进领域层（裁剪后判空）。前端若先判空，同一份「201 个空格」在
 * Mock 下会被说成「不能为空」，而后端说的是「不能超过 200 个字符」。
 *
 * 两条长度检查是**后端两处检查的对应**，不是重复：后端一处量原始字符串，
 * 一处量裁剪后的结果。裁剪只会让长度变小，因此第二条永远不会单独
 * 触发——但**不要**因此把它删掉：删掉之后本函数就只检查原始长度，将来若
 * 后端改成按裁剪后的长度判定，前端会静默变宽松。
 * `project-rules.test.ts` 里有专门钉住这个语义的用例。
 */
export function checkProjectName(raw: string): ProjectInputViolation | null {
	if (codePointLength(raw) > PROJECT_NAME_MAX_LENGTH) {
		return NAME_TOO_LONG;
	}
	const value = normalizeProjectName(raw);
	if (!value) {
		return NAME_EMPTY;
	}
	if (codePointLength(value) > PROJECT_NAME_MAX_LENGTH) {
		return NAME_TOO_LONG;
	}
	return null;
}

/**
 * 规范化学科标签：裁剪首尾空白。
 *
 * 学科标签可以为空（后端给的是默认值 `""`），因此这里不判断非空。
 */
export function normalizeProjectSubject(raw: string): string {
	return raw.trim();
}

/**
 * 校验学科标签，返回违规信息；合法时返回 `null`。
 *
 * 学科标签没有「不能为空」这一条（后端给的是默认值 `""`），因此只有长度
 * 检查；长度按**码点**计，与后端 pydantic 一致（见 {@link codePointLength}）。
 */
export function checkProjectSubject(raw: string): ProjectInputViolation | null {
	if (codePointLength(raw) > PROJECT_SUBJECT_MAX_LENGTH) {
		return SUBJECT_TOO_LONG;
	}
	const value = normalizeProjectSubject(raw);
	if (codePointLength(value) > PROJECT_SUBJECT_MAX_LENGTH) {
		return SUBJECT_TOO_LONG;
	}
	return null;
}

/** 把 ISO 时间字符串解析成时间戳；解析不了时按 0 处理（排在最后）。 */
function toTimestamp(value: string): number {
	const parsed = Date.parse(value);
	return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * 项目列表的**统一**排序规则。
 *
 * - 创建时间倒序（新的在前）；
 * - 创建时间相同时按 id 升序（结果稳定，且与「后端按 id 倒序」不同——
 *   统一规则定义在前端，两种数据源都按它执行）。
 */
export function compareProjects(a: LearningProject, b: LearningProject): number {
	const timeA = toTimestamp(a.createdAt);
	const timeB = toTimestamp(b.createdAt);
	if (timeA !== timeB) {
		return timeB - timeA;
	}
	if (a.id === b.id) {
		return 0;
	}
	return a.id < b.id ? -1 : 1;
}

/**
 * 按统一规则排序，返回**新数组**（不改动传入的数组）。
 */
export function sortProjects(projects: readonly LearningProject[]): LearningProject[] {
	return [...projects].sort(compareProjects);
}
