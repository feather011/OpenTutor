/**
 * 传输层错误契约。
 *
 * `ApiRequestError` 是「请求后端失败」的唯一错误类型：后端返回的业务错误、
 * 网络层失败、响应体不合契约、响应体读取失败，全部转成它，调用方按 `code`
 * 判断原因即可。
 *
 * 它定义在**独立模块**里而不是 `learning.api.ts` 里，因为 Mock 实现也需要
 * 抛出**同一个**错误类：Mock 没有服务端，但对外的契约必须与 API 一致，
 * 否则上层要写两套错误处理。
 */

import type { ProjectInputViolation } from '@/domain/project-rules';

/**
 * 后端返回的业务错误，或请求根本没到达后端。
 *
 * `code` 与后端的错误码一一对应（`authentication_required` / `not_found` /
 * `invalid_input` / `method_not_allowed` / `internal_error`），
 * 网络层失败用 `network_error`，响应体不合契约用 `invalid_response`。
 */
export class ApiRequestError extends Error {
	/** HTTP 状态码；网络层失败（没有状态码）时为 0。 */
	readonly status: number;

	/** 错误码：后端给的是后端错误码，其余由本模块定义。 */
	readonly code: string;

	/** 后端附带的结构化信息（字段级校验错误等），没有则为 `undefined`。 */
	readonly details?: unknown;

	constructor(
		message: string,
		options: { status: number; code: string; details?: unknown; cause?: unknown },
	) {
		super(message, options.cause === undefined ? undefined : { cause: options.cause });
		this.name = 'ApiRequestError';
		this.status = options.status;
		this.code = options.code;
		this.details = options.details;
	}
}

/**
 * 规范输入违规的 `details` 结构。
 *
 * 这是**前端统一的**字段级错误形状：`{ errors: [{ field, message }] }`。
 * Mock 直接构造它；API 客户端把后端的 422 响应翻译成它（后端的
 * `details.errors` 用的是 pydantic 的 `{ type, loc, msg, input }` 形状，
 * 领域层错误则根本不带 `details`）。翻译之后两种数据源给出同一个错误体。
 */
export function invalidInputDetails(violation: ProjectInputViolation): {
	errors: Array<{ field: string; message: string }>;
} {
	return { errors: [{ field: violation.field, message: violation.message }] };
}

/**
 * 输入非法：422 `invalid_input`，`details` 用前端统一的字段级形状。
 *
 * Mock 没有服务端，但按**同一份契约**拒绝非法输入（422 + `invalid_input` +
 * 同一份 `details`），这样上层换数据源时不用改错误处理。
 */
export function invalidInputError(violation: ProjectInputViolation): ApiRequestError {
	return new ApiRequestError(violation.message, {
		status: 422,
		code: 'invalid_input',
		details: invalidInputDetails(violation),
	});
}

/**
 * 取一个**已知**错误的用户可见提示；不是已知错误时返回 `null`。
 *
 * 「已知」= 本模块定义的 `ApiRequestError`：后端返回的业务错误（422 的字段级
 * 提示已经被翻译成统一措辞）、传输层失败（网络不可达、响应体读不出）。
 * 它的 `message` 大多是**面向人**的措辞，可以直接展示——**除非它为空**：
 * 空消息同样返回 `null`，交给调用方落通用提示。
 *
 * 有两类已知错误**不**原样展示，它们的 `message` 里含有不该出现在界面上的
 * 内容：
 *
 * - `http_error`：响应体不是统一契约（例如代理返回的 HTML 错误页），
 *   `message` 里嵌了最多 200 字的**原始响应体**。这里只保留状态码；
 *   状态码为 0（拿不到）时退化成一句不带状态码的提示；
 * - `invalid_response`：响应体不符合契约，`message` 是开发者口径
 *   （「后端响应不符合契约：progress.basis 取值非法：…」），会泄露内部字段名，
 *   而且用户无从处理——返回 `null`，交给调用方落一句通用提示并留痕。
 *
 * 返回 `null` 的情形因此是"来路不明的异常"（代码缺陷、第三方库抛错等）、
 * `invalid_response`，以及"已知错误但 `message` 为空"。调用方此时应当给一句
 * 通用兜底提示，**不要**把异常文本直接抛给用户——那既可能是英文堆栈，也可能
 * 包含不该出现在界面上的内部信息；同时应当把原始异常记录下来，否则线上问题
 * 无从定位。
 */
export function describeApiError(error: unknown): string | null {
	if (!(error instanceof ApiRequestError)) {
		return null;
	}
	if (error.code === 'invalid_response') {
		return null;
	}
	if (error.code === 'http_error') {
		// 原始响应体不外泄，只把状态码给用户。
		//
		// 状态码为 0（拿不到状态码）时退化成一句不带状态码的提示——宁可少说，
		// 也不能对用户说「HTTP 0」。API 客户端自己构造的 `http_error` 一定带
		// 真实状态码，这个分支是给**直接构造** `ApiRequestError` 的调用方兜底，
		// 因此用例直接构造这种错误来覆盖它。
		return error.status > 0 ? `请求失败（HTTP ${error.status}），请重试。` : '请求失败，请重试。';
	}
	return error.message || null;
}
