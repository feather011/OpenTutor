/**
 * 认证相关的**唯一**客户端。
 *
 * 所有请求都走 `@/api/http` 的 `requestJson()`——**不存在第二个 `fetch` 调用点**。
 * 否则 401 分流与错误解析会有两份实现，登录页与其它页面的 401 语义必然不一致。
 *
 * 三条语义：
 *
 * - `login`：凭据换会话 Cookie，然后**再问一次服务端"我是谁"**，用服务端返回的
 *   `userId` 覆盖当前身份。缓存键的用户维度只能取这个服务端签发的标识；
 * - `logout`：撤销服务端会话并清空当前身份；
 * - `bootstrapSession`：应用启动时确认会话。`header` 模式下**不调用**
 *   `/api/auth/me`（该端点要求会话，在该模式下恒 401），也不把 401 当会话失效。
 */

import { ApiRequestError } from './errors';
import { invalidResponse, isRecord, requestJson } from '@/api/http';
import { getAuthMode, type AuthMode } from '@/auth/mode';
import { getIdentityEpoch, setCurrentIdentity } from '@/auth/session';


/* -------------------------------- 类型 -------------------------------- */

/** 服务端确认的当前账号。 */
export interface CurrentAccount {
	userId: string;
	username: string;
}

/* ------------------------------ 解析 ------------------------------ */

function parseAccount(raw: unknown): CurrentAccount {
	if (!isRecord(raw)) {
		throw invalidResponse('账号信息应当是对象');
	}
	const { userId, username } = raw;
	if (typeof userId !== 'string' || typeof username !== 'string') {
		throw invalidResponse('账号信息缺少 userId 或 username');
	}
	return { userId, username };
}

/* ------------------------------ 公开函数 ------------------------------ */

/**
 * 向服务端查询当前账号。
 *
 * 没有有效会话时服务端返回 401 `authentication_required`，这里原样抛出。
 */
export async function fetchCurrentAccount(): Promise<CurrentAccount> {
	const raw = await requestJson({ method: 'GET', path: '/auth/me' });
	return parseAccount(raw);
}

/**
 * 登录。
 *
 * 登录响应本身就是服务端签发的账号，**先**用它建立身份；随后再向 `/me` 确认一次。
 * 第二次请求失败时**不**把登录判为失败——否则 Cookie 一旦没被浏览器接受，
 * 用户会看到"缺少有效会话：请先登录"，而实际上凭据是对的、会话也已经建好。
 *
 * 凭据错误（401 `invalid_credentials`）原样抛出，**不清**当前身份、**不清**缓存。
 */
export async function login(username: string, password: string): Promise<CurrentAccount> {
	const raw = await requestJson({
		method: 'POST',
		path: '/auth/login',
		body: { username, password },
	});
	const account = parseAccount(raw);
	setCurrentIdentity(account.userId);

	try {
		const confirmed = await fetchCurrentAccount();
		setCurrentIdentity(confirmed.userId);
		return confirmed;
	} catch {
		// 确认失败不影响登录结果：身份已经由登录响应建立。
		// 请求层的 401 分流可能已经把它清掉，这里恢复一次——确认请求不是业务请求，
		// 它的 401 不能代表"会话失效"。
		setCurrentIdentity(account.userId);
		return account;
	}
}

/** 登出：撤销服务端会话，成功后才清空当前身份。 */
export async function logout(): Promise<void> {
	// 只有服务端确认撤销（204）才清本地身份。若请求失败就静默清掉，界面会显示"已退出"
	// 而服务端会话仍然有效，刷新页面又会恢复登录——本地状态与服务端不一致。
	await requestJson({ method: 'POST', path: '/auth/logout' });
	setCurrentIdentity(null);
}

/**
 * 应用启动时确认会话。
 *
 * - `session` 模式：调用 `/api/auth/me` 并把服务端确认的身份写入当前身份；
 *   没有会话时清空身份并返回 `null`；
 * - `header` 模式：**不调用**该端点（它要求会话，在 header 模式下恒 401），
 *   当前身份就是本地开发身份，直接返回 `null`。
 *
 * 网络错误等其它失败原样抛出，由调用方决定如何呈现——它们不代表"没登录"。
 *
 * `mode` 可以显式传入，供测试在不改动模块级配置的前提下覆盖两条分支。
 */
export async function bootstrapSession(
	mode: AuthMode = getAuthMode(),
): Promise<CurrentAccount | null> {
	if (mode !== 'session') {
		return null;
	}

	// 记下发起时的身份代际：启动检查与用户登录是并发的，若登录先完成并建立了身份，
	// 这个 401 就是"登录前发出的旧请求"，不能把刚建立的身份清掉（与 http.ts 同一规则）。
	const epoch = getIdentityEpoch();

	try {
		const account = await fetchCurrentAccount();
		setCurrentIdentity(account.userId);
		return account;
	} catch (error) {
		if (
			error instanceof ApiRequestError &&
			error.code === 'authentication_required' &&
			epoch === getIdentityEpoch()
		) {
			setCurrentIdentity(null);
			return null;
		}
		if (error instanceof ApiRequestError && error.code === 'authentication_required') {
			// 身份已经被别处更新（通常是登录成功）：不要把结果当成"未登录"。
			return null;
		}
		throw error;
	}
}
