/**
 * 身份模式解析。
 *
 * 前端"当前身份从哪来"是**一次显式配置**，与后端 `OT_AUTH_MODE` 一一对应。
 * 本模块在**模块加载时**一次性解析配置，之后所有模块读到的是同一份结果。
 *
 * | 变量 | 取值 | 含义 |
 * | --- | --- | --- |
 * | `VITE_OT_AUTH_MODE` | `session` / `header` | 身份模式，默认 `session` |
 *
 * 两个模式的行为差异：
 *
 * - `session`（默认）：身份来自服务端会话 Cookie，由 `GET /api/auth/me` 确认；
 *   业务请求**不**发送 `X-User-ID`；
 * - `header`（**仅开发期**）：身份来自 `X-User-ID` 请求头，本地开发身份取自
 *   `localStorage['opentutor.user-id']`；业务请求不依赖会话 Cookie，也**不**调用
 *   `GET /api/auth/me`（该端点要求会话，在 header 模式下恒 401）。
 *
 * **两侧必须对齐**：后端 `OT_AUTH_MODE=header` 而前端 `session`（或反过来）会让
 * 全部请求 401。取值非法时立即抛错，**绝不静默回落**——与数据源模式同一套约定。
 */

/* ------------------------------- 类型定义 ------------------------------- */

/** 身份模式：两种，互斥。 */
export const AUTH_MODES = ['session', 'header'] as const;

/**
 * 身份模式。
 *
 * - `session`：服务端会话（默认，生产形态）；
 * - `header`：开发身份请求头（显式开启的开发开关）。
 */
export type AuthMode = (typeof AUTH_MODES)[number];

/* -------------------------------- 常量 -------------------------------- */

/** 身份模式的环境变量名。 */
export const ENV_AUTH_MODE = 'VITE_OT_AUTH_MODE';

/** 未配置 `VITE_OT_AUTH_MODE` 时使用的默认模式。 */
export const DEFAULT_AUTH_MODE: AuthMode = 'session';

/* -------------------------------- 错误 -------------------------------- */

/** 身份模式配置非法。抛出它意味着"配置写错了"，而不是"身份不可用"。 */
export class AuthModeConfigError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'AuthModeConfigError';
	}
}

/* ------------------------------ 解析原语 ------------------------------ */

/**
 * 解析身份模式。
 *
 * - 未配置（`undefined`）或只有空白时使用默认模式 `session`；
 * - 取值大小写不敏感、前后空白会被忽略；
 * - 其它取值一律报错，**不回落**到默认模式。
 */
export function parseAuthMode(raw: string | undefined): AuthMode {
	const value = raw?.trim();
	if (!value) {
		return DEFAULT_AUTH_MODE;
	}

	const normalized = value.toLowerCase();
	const matched = AUTH_MODES.find((mode) => mode === normalized);
	if (!matched) {
		throw new AuthModeConfigError(
			`${ENV_AUTH_MODE} 的取值 "${raw}" 不是合法的身份模式；` +
				`合法取值为 ${AUTH_MODES.join(' / ')}。` +
				`该取值必须与后端的 OT_AUTH_MODE 一致。`,
		);
	}
	return matched;
}

/* --------------------------- 模块级配置解析 --------------------------- */

/**
 * 读取构建期注入的环境变量。
 *
 * 与 `@/api/domain/source` 同构：Vite 注入 `import.meta.env`，非 Vite 环境
 * （测试、Node 脚本）按"没有配置"处理。
 */
function readEnv(): Readonly<Record<string, string | undefined>> {
	const injected = import.meta.env as Readonly<Record<string, string | undefined>> | undefined;
	return injected ?? {};
}

/** 模块加载时解析一次的结果；非法配置在这里就抛错。 */
export const AUTH_MODE: AuthMode = parseAuthMode(readEnv()[ENV_AUTH_MODE]);

/** 当前身份模式。 */
export function getAuthMode(): AuthMode {
	return AUTH_MODE;
}

/**
 * 把当前身份模式打进启动日志。
 *
 * 前后端模式不一致时前端会**全部** 401，而"哪里都没报错、就是没数据"是最难查的形态；
 * 一行启动日志让错配一眼可见。应用入口在渲染前调用它一次。
 *
 * `log` 可注入，便于测试断言；默认走 `console.info`。
 */
export function logAuthMode(log: (message: string) => void = console.info): void {
	const detail =
		AUTH_MODE === 'header'
			? '开发模式：请求带 X-User-ID，必须与后端 OT_AUTH_MODE=header 一致'
			: '默认模式：请求依赖会话 Cookie，必须与后端 OT_AUTH_MODE=session 一致';
	log(`[OpenTutor] 身份模式 = ${AUTH_MODE}（${ENV_AUTH_MODE}）。${detail}`);
}
