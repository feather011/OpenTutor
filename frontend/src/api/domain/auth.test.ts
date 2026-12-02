/**
 * 认证客户端。
 *
 * 对应 openspec changes/authentication-foundation 的 tasks 4.3 / 4.7：
 *
 * - 登录后**再问一次**服务端"我是谁"，用服务端签发的 `userId` 覆盖当前身份；
 * - 开发身份模式下不调用 `/api/auth/me`；
 * - 凭据被拒不清身份。
 */

import { beforeEach, describe, expect, it } from 'vitest';

import { bootstrapSession, login, logout } from './auth';
import { installFetch, jsonResponse } from './test-support';
import { clearCurrentIdentity, getCurrentIdentity, setCurrentIdentity } from '@/auth/session';

function account(userId = 'server-id', username = 'alice'): Record<string, string> {
	return { userId, username };
}

beforeEach(() => {
	clearCurrentIdentity();
});

describe('登录', () => {
	it('登录成功后用服务端返回的 userId 覆盖当前身份', async () => {
		setCurrentIdentity('stale-local-value');
		const fetchStub = installFetch((call) =>
			call.url === '/api/auth/login'
				? jsonResponse(account(), 200)
				: jsonResponse(account(), 200),
		);

		const result = await login('alice', 'pw');

		expect(result).toEqual(account());
		expect(getCurrentIdentity()).toBe('server-id');
		// 先 POST 登录，再 GET /me 确认——两次都走同一个入口。
		expect(fetchStub.calls.map((call) => `${call.method} ${call.url}`)).toEqual([
			'POST /api/auth/login',
			'GET /api/auth/me',
		]);
		const body = JSON.parse(fetchStub.calls[0].body as string) as Record<string, unknown>;
		expect(body).toEqual({ username: 'alice', password: 'pw' });
	});

	it('凭据被拒时身份保持不变', async () => {
		setCurrentIdentity('user-a');
		installFetch(() =>
			jsonResponse({ code: 'invalid_credentials', message: '账号或密码不正确' }, 401),
		);

		await expect(login('alice', 'wrong')).rejects.toMatchObject({
			status: 401,
			code: 'invalid_credentials',
		});

		expect(getCurrentIdentity()).toBe('user-a');
	});

	it('确认身份的第二次请求失败时，登录仍然成功', async () => {
		installFetch((call) =>
			call.url === '/api/auth/login'
				? jsonResponse(account(), 200)
				: jsonResponse({ code: 'authentication_required', message: '缺少有效会话' }, 401),
		);

		const result = await login('alice', 'pw');

		// 登录响应本身就是服务端签发的账号，第二次确认失败不该把登录判为失败。
		expect(result).toEqual(account());
		expect(getCurrentIdentity()).toBe('server-id');
	});
});

describe('登出', () => {
	it('撤销服务端会话并清空当前身份', async () => {
		setCurrentIdentity('user-a');
		const fetchStub = installFetch(() => new Response(null, { status: 204 }));

		await logout();

		expect(fetchStub.calls[0].url).toBe('/api/auth/logout');
		expect(getCurrentIdentity()).toBeNull();
	});

	it('登出请求失败时保留身份，本地状态与服务端保持一致', async () => {
		setCurrentIdentity('user-a');
		installFetch(() => jsonResponse({ code: 'internal_error', message: '服务端内部错误' }, 500));

		await expect(logout()).rejects.toMatchObject({ status: 500 });

		// 服务端会话没有被撤销，界面不能显示"已退出"。
		expect(getCurrentIdentity()).toBe('user-a');
	});
});

describe('启动时确认会话', () => {
	it('session 模式：/me 的 userId 成为缓存维度', async () => {
		const fetchStub = installFetch(() => jsonResponse(account('issued-by-server')));

		const result = await bootstrapSession('session');

		expect(result?.userId).toBe('issued-by-server');
		expect(getCurrentIdentity()).toBe('issued-by-server');
		expect(fetchStub.calls[0].url).toBe('/api/auth/me');
	});

	it('session 模式：没有会话时清空身份并返回 null', async () => {
		setCurrentIdentity('leftover');
		installFetch(() =>
			jsonResponse({ code: 'authentication_required', message: '缺少有效会话' }, 401),
		);

		await expect(bootstrapSession('session')).resolves.toBeNull();

		expect(getCurrentIdentity()).toBeNull();
	});

	it('session 模式：网络错误原样抛出，不当作未登录', async () => {
		setCurrentIdentity('user-a');
		installFetch(() => {
			throw new TypeError('network down');
		});

		await expect(bootstrapSession('session')).rejects.toMatchObject({ code: 'network_error' });

		expect(getCurrentIdentity()).toBe('user-a');
	});

	it('启动检查的迟到 401 不清除登录后建立的身份', async () => {
		setCurrentIdentity(null);
		let release!: (response: Response) => void;
		installFetch(
			() =>
				new Promise<Response>((resolve) => {
					release = resolve;
				}),
		);

		// 启动检查在"未登录"时发出。
		const pending = bootstrapSession('session');
		// 用户登录完成，身份建立。
		setCurrentIdentity('user-new');
		// 旧请求这时才返回 401。
		release(jsonResponse({ code: 'authentication_required', message: '缺少有效会话' }, 401));

		await expect(pending).resolves.toBeNull();
		expect(getCurrentIdentity()).toBe('user-new');
	});

	it('header 模式：不调用 /api/auth/me', async () => {
		const fetchStub = installFetch(() => jsonResponse(account()));

		await expect(bootstrapSession('header')).resolves.toBeNull();

		expect(fetchStub.calls).toHaveLength(0);
	});
});
