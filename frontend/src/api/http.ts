/**
 * 唯一的 HTTP 入口。
 *
 * 学习领域与认证领域的请求**都**走这里：序列化、反序列化、身份处理、错误转换
 * 只有这一份实现。`auth.ts` 不得另起一个 `fetch` 调用点——否则 401 分流与错误
 * 解析会出现两份实现，登录页与其它页面的 401 语义必然不一致。
 *
 * 身份处理按 `@/auth/mode` 的配置分流：
 *
 * - `session`：不发送 `X-User-ID`，依赖浏览器携带的会话 Cookie
 *   （`credentials: 'same-origin'`）；
 * - `header`：发送 `X-User-ID`，取 `@/auth/session` 的开发身份。
 *
 * 401 处理按**错误码**分流（对应 spec：The frontend distinguishes an expired
 * session from rejected credentials）：
 *
 * - `authentication_required`：会话缺失/过期/撤销 → 清空当前身份（缓存失效由
 *   身份变化的订阅者负责），错误照常抛出；
 * - `invalid_credentials`：凭据被拒 → **不清身份、不清缓存**，原样抛给登录页；
 * - 其它状态码与网络错误：不转成未登录态。
 */

import { ApiRequestError } from './domain/errors';
import { getAuthMode, type AuthMode } from '@/auth/mode';
import { clearCurrentIdentity, getCurrentIdentity, getIdentityEpoch } from '@/auth/session';

/* -------------------------------- 常量 -------------------------------- */

/**
 * 后端业务前缀（design.md D12）。
 *
 * 写死为同源路径：开发环境由 Vite 代理把 `/api` 转发到后端，生产环境由反向
 * 代理承担同样职责，前端代码在这两种情况下都不需要改。
 */
export const API_BASE_PATH = '/api';

/** 开发身份请求头。仅 `header` 模式发送。 */
export const USER_ID_HEADER = 'X-User-ID';

/* -------------------------------- 类型 -------------------------------- */

export interface RequestOptions {
	method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
	/** 相对 `API_BASE_PATH` 的路径，例如 `/projects/xxx`。 */
	path: string;
	/** 查询参数；值为 `undefined` 的条目会被忽略。 */
	query?: Record<string, string | undefined>;
	/** 请求体；`undefined` 表示没有请求体。 */
	body?: unknown;
	/** 原始文件上传使用二进制请求体。 */
	binaryBody?: Blob;
	/** 二进制请求体的 Content-Type；缺省 `application/octet-stream`。 */
	contentType?: string;
	/** 少数二进制接口需要额外元数据头，例如文件的原始 MIME 类型。 */
	extraHeaders?: Record<string, string>;
	/**
	 * 领域特有的错误归一化。
	 *
	 * 例如学习项目的 422 要翻译成前端统一的字段级形状；认证领域不需要。
	 * 它在通用转换之后执行，因此可以放心假设错误已经是 `ApiRequestError`。
	 */
	normalizeError?: (error: ApiRequestError) => ApiRequestError;
}

/* ------------------------------ 请求路径 ------------------------------ */

/** 拼出完整请求路径。 */
export function buildUrl(path: string, query?: Record<string, string | undefined>): string {
	const search = new URLSearchParams();
	for (const [key, value] of Object.entries(query ?? {})) {
		if (value !== undefined) {
			search.append(key, value);
		}
	}
	const suffix = search.toString();
	return `${API_BASE_PATH}${path}${suffix ? `?${suffix}` : ''}`;
}

/* ------------------------------ 请求头 ------------------------------ */

/**
 * 构造请求头。
 *
 * session 模式**不发** `X-User-ID`：带一个不会被采纳的头只会让人误以为它在生效。
 *
 * `mode` 与 `identity` 可以显式传入，供测试在不改动模块级配置的前提下
 * 覆盖两种模式的分支。
 */
export function buildHeaders(
	options: Pick<RequestOptions, 'body'>,
	mode: AuthMode = getAuthMode(),
	identity: string | null = getCurrentIdentity(),
): Record<string, string> {
	const headers: Record<string, string> = { Accept: 'application/json' };

	if (mode === 'header' && identity) {
		headers[USER_ID_HEADER] = identity;
	}

	if (options.body !== undefined) {
		headers['Content-Type'] = 'application/json';
	}
	return headers;
}

/* ------------------------------ 请求入口 ------------------------------ */

/**
 * 唯一的请求入口。
 *
 * 负责：统一拼 URL、统一处理身份、统一 JSON 序列化、统一解析响应体、
 * 统一把失败转成 `ApiRequestError`。
 *
 * 空响应体（例如 `204 No Content`）返回 `null`——登出端点正是这种形状。
 */
export async function requestJson(options: RequestOptions): Promise<unknown> {
	const url = buildUrl(options.path, options.query);
	const headers = buildHeaders(options);
	Object.assign(headers, options.extraHeaders);
	if (options.binaryBody !== undefined) {
		headers['Content-Type'] = options.contentType ?? 'application/octet-stream';
	}
	const payload =
		options.binaryBody ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
	// 记下发请求时的身份代际：401 回来时如果身份已经变过，说明这是上一个身份的
	// 迟到响应，不能拿它清掉刚建立的新身份（审计 A6）。
	const epoch = getIdentityEpoch();

	let response: Response;
	try {
		response = await fetch(url, {
			method: options.method,
			headers,
			body: payload,
			// 同源请求默认会带 Cookie；显式写出来，避免将来改成跨域时静默失效。
			credentials: 'same-origin',
		});
	} catch (cause) {
		throw new ApiRequestError('无法连接到后端服务，请确认后端已经启动。', {
			status: 0,
			code: 'network_error',
			cause,
		});
	}

	// 读取响应体本身也可能失败（连接被中断、响应体被截断……）。
	// 它必须和「连不上后端」一样转成 `ApiRequestError`。
	let raw: string;
	try {
		raw = await response.text();
	} catch (cause) {
		throw new ApiRequestError(`读取后端响应失败（HTTP ${response.status}），请重试。`, {
			status: 0,
			code: 'network_error',
			cause,
		});
	}

	let parsed: unknown = null;
	let parseFailed = false;
	if (raw.trim()) {
		try {
			parsed = JSON.parse(raw) as unknown;
		} catch {
			parseFailed = true;
		}
	}

	if (!response.ok) {
		const error = toApiError(response, parsed, raw, parseFailed);
		const normalized = options.normalizeError ? options.normalizeError(error) : error;
		throw handleUnauthorized(normalized, epoch);
	}

	if (response.status === 204 || raw.trim() === '') {
		return null;
	}

	if (parseFailed || parsed === null) {
		throw invalidResponse('响应体不是合法的 JSON');
	}

	return parsed;
}

/** 流式请求的选项（目前只有导师消息）。 */
export interface StreamRequestOptions {
	method: 'POST';
	path: string;
	body?: unknown;
	signal?: AbortSignal;
}

/**
 * 发起流式请求并返回原始 Response。
 *
 * 错误处理与 `requestJson` 共用同一套契约：非 2xx 时解析统一错误体并抛出
 * `ApiRequestError`，401 仍按身份代际分流。调用方负责读取 `response.body`。
 */
export async function requestEventStream(options: StreamRequestOptions): Promise<Response> {
	return requestRawResponse(options, 'text/event-stream');
}

/** 下载原文件，沿用普通请求的身份和错误处理。 */
export async function requestBlob(path: string): Promise<Blob> {
	const response = await requestRawResponse({ method: 'GET', path }, 'application/octet-stream');
	try {
		return await response.blob();
	} catch (cause) {
		throw new ApiRequestError('下载原文件失败，请重试。', {
			status: 0,
			code: 'network_error',
			cause,
		});
	}
}

async function requestRawResponse(
	options: Omit<StreamRequestOptions, 'method'> & { method: 'GET' | 'POST' },
	accept: string,
): Promise<Response> {
	const url = buildUrl(options.path);
	const headers = buildHeaders({ body: options.body });
	headers.Accept = accept;
	const payload = options.body === undefined ? undefined : JSON.stringify(options.body);
	const epoch = getIdentityEpoch();

	let response: Response;
	try {
		response = await fetch(url, {
			method: options.method,
			headers,
			body: payload,
			credentials: 'same-origin',
			signal: options.signal,
		});
	} catch (cause) {
		throw new ApiRequestError('无法连接到后端服务，请确认后端已经启动。', {
			status: 0,
			code: 'network_error',
			cause,
		});
	}

	if (!response.ok) {
		let raw = '';
		let parsed: unknown = null;
		let parseFailed = false;
		try {
			raw = await response.text();
			if (raw.trim()) {
				try {
					parsed = JSON.parse(raw) as unknown;
				} catch {
					parseFailed = true;
				}
			}
		} catch {
			parseFailed = true;
		}
		const error = toApiError(response, parsed, raw, parseFailed);
		throw handleUnauthorized(error, epoch);
	}

	return response;
}

/* ------------------------------ 错误转换 ------------------------------ */

/** 响应体不符合契约时抛出的错误。 */
export function invalidResponse(message: string): ApiRequestError {
	return new ApiRequestError(`后端响应不符合契约：${message}`, {
		status: 0,
		code: 'invalid_response',
	});
}

export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

/**
 * 401 分流。
 *
 * 只有会话失效才清身份；**凭据被拒不清**——那会让"密码输错一次"变成"被登出"。
 * header 模式下不存在会话，因此不做任何清理。
 *
 * `epoch` 是请求发出时的身份代际：如果此刻身份已经变过（例如登录刚完成），
 * 这个 401 属于上一个身份的迟到响应，**不清**当前身份（审计 A6）。
 */
function handleUnauthorized(error: ApiRequestError, epoch: number): ApiRequestError {
	if (
		error.status === 401 &&
		error.code === 'authentication_required' &&
		getAuthMode() === 'session' &&
		epoch === getIdentityEpoch()
	) {
		clearCurrentIdentity();
	}
	return error;
}

/** 把失败响应转成 `ApiRequestError`。 */
function toApiError(
	response: Response,
	parsed: unknown,
	raw: string,
	parseFailed: boolean,
): ApiRequestError {
	if (!parseFailed && isRecord(parsed)) {
		const code = typeof parsed.code === 'string' ? parsed.code : 'http_error';
		const message =
			typeof parsed.message === 'string' ? parsed.message : `请求失败（HTTP ${response.status}）`;
		return new ApiRequestError(message, {
			status: response.status,
			code,
			details: parsed.details,
		});
	}

	// 错误体不是统一契约（例如代理返回的 HTML 错误页）：保留原文片段，
	// 但不要把整页 HTML 当成错误消息抛给界面。
	const snippet = raw.trim().slice(0, 200);
	return new ApiRequestError(
		snippet
			? `请求失败（HTTP ${response.status}）：${snippet}`
			: `请求失败（HTTP ${response.status}）`,
		{ status: response.status, code: 'http_error' },
	);
}
