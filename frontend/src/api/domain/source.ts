/**
 * 数据源模式解析。
 *
 * 前端的"数据从哪来"是**一次显式配置**，不是散落在各处的运行时判断。
 * 本模块在**模块加载时**一次性解析配置，之后所有模块读到的是同一份结果——
 * 运行期间不存在"这个模块读到 mock、那个模块读到 api"的可能。
 *
 * 配置来自两个环境变量（Vite 只把 `VITE_` 前缀的变量暴露给前端代码）：
 *
 * | 变量 | 取值 | 含义 |
 * | --- | --- | --- |
 * | `VITE_OT_DATA_SOURCE` | `mock` / `api` / `hybrid` | 数据源模式，默认 `mock` |
 * | `VITE_OT_HYBRID_DOMAINS` | 逗号分隔的领域名 | `hybrid` 模式下哪些领域走 API |
 *
 * 约定：
 *
 * - 配置非法时**立即抛错**（`DataSourceConfigError`），绝不静默回落到 `mock`：
 *   一个拼错的模式名会让人以为在测真实后端，实际却在读演示数据；
 * - `api` 模式下所有领域都解析为 `api`，**永不**回落 `mock`。
 *   "该领域尚无 API 实现"由分派层（`learning.ts`）显式抛错，不在这里偷偷换数据源；
 * - 业务页面、组件与 hooks **不得**直接读这两个环境变量，只能经由本模块。
 */

/* ------------------------------- 类型定义 ------------------------------- */

/** 数据源模式：三种，互斥。 */
export const DATA_SOURCE_MODES = ['mock', 'api', 'hybrid'] as const;

/**
 * 数据源模式。
 *
 * - `mock`：所有领域都走 Mock；
 * - `api`：所有领域都走真实 API；
 * - `hybrid`：逐领域选择。
 */
export type DataSourceMode = (typeof DATA_SOURCE_MODES)[number];

/** 解析后的**单一**数据源：混合模式在解析之后只剩这两种结果。 */
export type ResolvedSource = 'mock' | 'api';

/**
 * 领域数据的**可用性**。
 *
 * 比 `ResolvedSource` 多一档：解析为 `api` 只说明「配置要求走真实后端」，
 * 不说明「这个领域真的有后端接口」。没有后端接口的领域在 api / hybrid 模式下取数会
 * 显式失败（`ApiNotImplementedError`），界面必须如实说「尚未接入后端」，
 * 不能先显示成「真实数据」。
 */
export type DomainAvailability = 'mock' | 'api' | 'not-implemented';

/**
 * 可独立选择数据源的领域。
 *
 * 词表与 `learning.mock.ts` 的功能分组一一对应（学习项目、资源、知识结构、任务、
 * 评估记录、活动、导师会话、实验、学习计划、个人设置），
 * 拼写采用 camelCase，与前端其它 camelCase 字段保持一致。
 */
export const DATA_DOMAINS = [
	'projects',
	'resources',
	'knowledge',
	'tasks',
	'assessments',
	'activities',
	'mentorSessions',
	'learningBook',
	'experiments',
	'studyPlan',
	'profile',
] as const;

/** 领域标识。 */
export type DataDomain = (typeof DATA_DOMAINS)[number];

/* -------------------------------- 常量 -------------------------------- */

/** 数据源模式的环境变量名。 */
export const ENV_DATA_SOURCE = 'VITE_OT_DATA_SOURCE';

/** hybrid 领域列表的环境变量名。 */
export const ENV_HYBRID_DOMAINS = 'VITE_OT_HYBRID_DOMAINS';

/** 未配置 `VITE_OT_DATA_SOURCE` 时使用的默认模式。 */
export const DEFAULT_DATA_SOURCE_MODE: DataSourceMode = 'mock';

/* -------------------------------- 错误 -------------------------------- */

/** 数据源配置非法。抛出它意味着"配置写错了"，而不是"数据源不可用"。 */
export class DataSourceConfigError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'DataSourceConfigError';
	}
}

/* ------------------------------ 解析原语 ------------------------------ */

/** 环境变量读取结果。 */
type EnvRecord = Readonly<Record<string, string | undefined>>;

/**
 * 解析数据源模式。
 *
 * - 未配置（`undefined`）或只有空白时使用默认模式 `mock`；
 * - 取值大小写不敏感、前后空白会被忽略；
 * - 其它取值一律报错，**不回落**到默认模式。
 */
export function parseDataSourceMode(raw: string | undefined): DataSourceMode {
	const value = raw?.trim();
	if (!value) {
		return DEFAULT_DATA_SOURCE_MODE;
	}

	const normalized = value.toLowerCase();
	const matched = DATA_SOURCE_MODES.find((mode) => mode === normalized);
	if (!matched) {
		throw new DataSourceConfigError(
			`${ENV_DATA_SOURCE} 的取值 "${raw}" 不是合法的数据源模式；` +
				`合法取值为 ${DATA_SOURCE_MODES.join(' / ')}。`,
		);
	}
	return matched;
}

/**
 * 解析 hybrid 的领域列表。
 *
 * - 未配置或只有空白时得到空列表（= hybrid 下所有领域都走 mock）；
 * - 逗号分隔，忽略每一项前后的空白，忽略空项（允许结尾多写一个逗号）；
 * - 出现未知领域时**报错**而不是跳过：一个拼错的领域名如果被跳过，
 *   表现就是"那个领域悄悄退回 mock"，正是本模块要杜绝的情况。
 */
export function parseHybridDomains(raw: string | undefined): DataDomain[] {
	const value = raw?.trim();
	if (!value) {
		return [];
	}

	const domains: DataDomain[] = [];
	for (const token of value.split(',')) {
		const name = token.trim();
		if (!name) {
			continue;
		}
		if (!DATA_DOMAINS.includes(name as DataDomain)) {
			throw new DataSourceConfigError(
				`${ENV_HYBRID_DOMAINS} 中的 "${name}" 不是合法的领域标识；` +
					`合法取值为 ${DATA_DOMAINS.join(' / ')}。`,
			);
		}
		if (!domains.includes(name as DataDomain)) {
			domains.push(name as DataDomain);
		}
	}
	return domains;
}

/**
 * 按模式与领域列表解析某个领域的数据源。
 *
 * 这是**唯一**的判定规则，三种模式都从这里走：
 *
 * - `mock`：一律 `mock`；
 * - `api`：一律 `api`——**没有**任何回落 `mock` 的分支；
 * - `hybrid`：命中领域列表的走 `api`，其余走 `mock`。
 */
export function resolveSourceFor(
	domain: DataDomain,
	mode: DataSourceMode,
	hybridDomains: readonly DataDomain[],
): ResolvedSource {
	switch (mode) {
		case 'mock':
			return 'mock';
		case 'api':
			return 'api';
		case 'hybrid':
			return hybridDomains.includes(domain) ? 'api' : 'mock';
	}
}

/* --------------------------- 模块级配置解析 --------------------------- */

/**
 * 读取构建期注入的环境变量。
 *
 * Vite 把 `VITE_` 前缀的变量注入 `import.meta.env`；在非 Vite 环境
 * （例如直接在 Node 里跑校验脚本）它不存在，此时按"没有配置"处理。
 */
function readEnv(): EnvRecord {
	const injected = import.meta.env as EnvRecord | undefined;
	return injected ?? {};
}

/** 模块加载时解析一次的结果；之后所有读取都从这里来。 */
const env = readEnv();

/** 解析后的数据源模式。非法配置在**模块加载时**就抛错。 */
const dataSourceMode = parseDataSourceMode(env[ENV_DATA_SOURCE]);

/**
 * 解析后的 hybrid 领域列表。
 *
 * **冻结**：这是模块内部的唯一一份列表，调用方拿到的也必须是同一份不可变
 * 视图。否则一次 `push` 就能把某个领域从 `mock` 悄悄切成 `api`——
 * 配置变成了运行期可被随意改写的状态，与"配置只在加载时解析一次"的前提冲突。
 */
const hybridDomains: readonly DataDomain[] = Object.freeze(
	parseHybridDomains(env[ENV_HYBRID_DOMAINS]),
);

/**
 * 当前的数据源模式。
 *
 * 非法模式配置会在这里（模块加载时）抛出 `DataSourceConfigError`，
 * 而不是等到第一次取数才失败。
 */
export function getDataSourceMode(): DataSourceMode {
	return dataSourceMode;
}

/**
 * `hybrid` 模式下走 API 的领域列表。
 *
 * 非 `hybrid` 模式下该配置不参与判定，但仍然会被解析与校验——
 * 一份写错的领域名应当立刻暴露，而不是等到某天切到 hybrid 才生效。
 *
 * 返回的是**冻结的**列表：调用方改不动它，也就不会出现"某次 `push` 之后
 * 分派结果变了、却没人知道为什么"的情况。
 */
export function getHybridDomains(): readonly DataDomain[] {
	return hybridDomains;
}

/**
 * 解析某个领域应该使用的数据源。
 *
 * 分派层（`learning.ts`）用它决定走 Mock 实现还是 API 实现：
 *
 * ```ts
 * const source = resolveSource('projects');
 * ```
 *
 * `api` 模式下本函数**只会**返回 `'api'`；"该领域尚无 API 实现"由分派层
 * 显式报错，绝不在这里回落成 `'mock'`。
 */
export function resolveSource(domain: DataDomain): ResolvedSource {
	return resolveSourceFor(domain, dataSourceMode, hybridDomains);
}

/**
 * 当前配置的完整快照。
 *
 * 便于日志与调试界面读取同一份配置；返回的是冻结对象，调用方改不动它。
 */
export function getDataSourceConfig(): Readonly<{
	mode: DataSourceMode;
	hybridDomains: readonly DataDomain[];
}> {
	return Object.freeze({ mode: dataSourceMode, hybridDomains });
}
