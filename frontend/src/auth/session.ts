/**
 * 当前身份的**单一来源**。
 *
 * 全仓只有这一个模块读写"当前身份"：API 层（`@/api/http`）、页面与组件都从这里取。
 * 它刻意**不**放在 `@/hooks/use-learning-data` 里——两个页面测试用没有
 * `importOriginal` 的封闭 `vi.mock('@/hooks/use-learning-data')` 替换整个模块，
 * 会话 hook 放进去会直接报"mock 上没有该导出"。
 *
 * 两种模式下的身份来源不同（见 `@/auth/mode`）：
 *
 * - `session`（默认）：内存值，登录后与服务启动时由 `GET /api/auth/me` 覆盖。
 *   **不**读取 `localStorage`——客户端可写的自由文本不能作为缓存维度，否则
 *   换账号后会读到上一个账号的缓存；
 * - `header`（开发期）：`localStorage['opentutor.user-id']`，缺省 `dev-user`。
 *   **每次读取都重新读**：开发时在 devtools 里改值应当立刻生效。
 *
 * 对应 spec：
 * - The frontend keeps one source of truth for the current identity
 * - The frontend identity is confirmed by the service
 * - The identity used for cache scoping is the account identity issued by the service
 * - The development identity mode scopes caches by the local development identity
 */

import { useSyncExternalStore } from 'react';

import { getAuthMode } from '@/auth/mode';

/* -------------------------------- 常量 -------------------------------- */

/** 开发身份值在 localStorage 中的键。**仅** header 模式使用。 */
export const DEV_IDENTITY_STORAGE_KEY = 'opentutor.user-id';

/** 未设置开发身份时使用的缺省值（仅 header 模式）。 */
export const DEFAULT_DEVELOPMENT_IDENTITY = 'dev-user';

/* ------------------------------ 开发身份读取 ------------------------------ */

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function safeStorage(): StorageLike | null {
	try {
		return globalThis.localStorage ?? null;
	} catch {
		// 隐私模式等场景下访问 localStorage 会抛错。
		return null;
	}
}

/**
 * 读取开发身份值。
 *
 * 两端空白会被去掉；空值退回 `dev-user`；`localStorage` 不可用时同样退回缺省值。
 * **绝不返回空字符串**——发送空身份只会换来一个 401。
 */
export function readDevelopmentIdentity(storage: StorageLike | null = safeStorage()): string {
	try {
		const stored = storage ? storage.getItem(DEV_IDENTITY_STORAGE_KEY) : null;
		const value = stored?.trim();
		return value ? value : DEFAULT_DEVELOPMENT_IDENTITY;
	} catch {
		return DEFAULT_DEVELOPMENT_IDENTITY;
	}
}

/** 写入开发身份值；`null` 表示移除该键（重新回到缺省值）。返回是否发生变化。 */
function writeDevelopmentIdentity(
	userId: string | null,
	storage: StorageLike | null = safeStorage(),
): boolean {
	const before = readDevelopmentIdentity(storage);
	try {
		if (userId === null || userId.trim() === '') {
			storage?.removeItem(DEV_IDENTITY_STORAGE_KEY);
		} else {
			storage?.setItem(DEV_IDENTITY_STORAGE_KEY, userId.trim());
		}
	} catch {
		// 写不进去（隐私模式、配额满）时保持原值，界面上的身份仍以内存值为准。
	}
	return readDevelopmentIdentity(storage) !== before;
}

/* ------------------------------ 身份订阅存储 ------------------------------ */

type Listener = () => void;

/** session 模式的当前身份。header 模式不使用它（每次从 localStorage 读）。 */
let sessionIdentity: string | null = null;

/**
 * 身份代际：每次身份**真正变化**就 +1。
 *
 * 用于判断一个迟到的响应是否还属于发起它时的身份——例如登录前发出的请求在登录
 * 完成后才返回 401，不应该把刚建立的身份清掉（审计 A6）。
 */
let identityEpoch = 0;

const listeners = new Set<Listener>();

/** 当前身份代际。请求发出时记下，处理 401 时比对。 */
export function getIdentityEpoch(): number {
	return identityEpoch;
}

function notify(): void {
	for (const listener of listeners) {
		listener();
	}
}

/**
 * 当前身份；未登录（或 session 模式下尚未确认）时为 `null`。
 *
 * 这是 **API 层与缓存键**唯一应当使用的取值入口。
 */
export function getCurrentIdentity(): string | null {
	if (getAuthMode() === 'header') {
		return readDevelopmentIdentity();
	}
	return sessionIdentity;
}

/**
 * 设置当前身份。
 *
 * - session 模式：只改内存值，并由订阅者触发缓存失效；
 * - header 模式：写 localStorage（开发身份的唯一来源），每次读取都会读到新值。
 *
 * 传 `null` 表示"未登录"。
 */
export function setCurrentIdentity(userId: string | null): void {
	if (getAuthMode() === 'header') {
		if (writeDevelopmentIdentity(userId)) {
			identityEpoch += 1;
			notify();
		}
		return;
	}

	const normalized = userId?.trim() ? userId.trim() : null;
	if (normalized === sessionIdentity) {
		return;
	}
	sessionIdentity = normalized;
	identityEpoch += 1;
	notify();
}

/** 清空当前身份（会话丢失、登出）。 */
export function clearCurrentIdentity(): void {
	setCurrentIdentity(null);
}

/** 订阅身份变化，返回取消订阅函数。 */
export function subscribe(listener: Listener): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/**
 * 组件读取当前身份的 hook。
 *
 * 用 `useSyncExternalStore` 而不是 Context：身份需要在**非组件**的 API 层也能读到，
 * 而一个模块级的极简 store 比引入状态库更合适。
 */
export function useSession(): string | null {
	return useSyncExternalStore(subscribe, getCurrentIdentity, () => null);
}
