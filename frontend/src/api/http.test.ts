/**
 * 唯一 HTTP 入口。
 *
 * 对应 openspec changes/authentication-foundation 的 tasks 4.2b / 4.3 / 4.4：
 *
 * - 身份请求头**只**在 header 模式下发送；
 * - 401 按**错误码**分流：会话失效清身份，凭据被拒原样抛出；
 * - 认证客户端与学习客户端走同一个入口（不存在第二个 fetch 调用点）。
 */

import { beforeEach, describe, expect, it } from 'vitest';

import { installFetch, jsonResponse } from './domain/test-support';
import { buildHeaders, requestJson, USER_ID_HEADER } from './http';
import { clearCurrentIdentity, getCurrentIdentity, setCurrentIdentity } from '@/auth/session';

beforeEach(() => {
	clearCurrentIdentity();
});

/* ------------------------------ 请求头按模式分流 ------------------------------ */

describe('身份请求头', () => {
	it('session 模式不发送 X-User-ID，即使内存里有身份', () => {
		const headers = buildHeaders({ body: undefined }, 'session', 'user-a');

		expect(headers[USER_ID_HEADER]).toBeUndefined();
	});

	it('header 模式发送开发身份', () => {
		const headers = buildHeaders({ body: undefined }, 'header', 'user-b');

		expect(headers[USER_ID_HEADER]).toBe('user-b');
	});

	it('header 模式下没有身份时不发送空头', () => {
		const headers = buildHeaders({ body: undefined }, 'header', null);

		expect(headers[USER_ID_HEADER]).toBeUndefined();
	});

	it('带请求体时才加 Content-Type', () => {
		expect(buildHeaders({ body: { name: 'x' } }, 'session', null)['Content-Type']).toBe(
			'application/json',
		);
		expect(buildHeaders({ body: undefined }, 'session', null)['Content-Type']).toBeUndefined();
	});
});

/* -------------------------------- 401 分流 -------------------------------- */

describe('401 分流', () => {
	it('会话失效：清空当前身份', async () => {
		setCurrentIdentity('user-a');
		installFetch(() =>
			jsonResponse({ code: 'authentication_required', message: '缺少有效会话' }, 401),
		);

		await expect(requestJson({ method: 'GET', path: '/projects' })).rejects.toMatchObject({
			status: 401,
			code: 'authentication_required',
		});

		expect(getCurrentIdentity()).toBeNull();
	});

	it('凭据被拒：不清身份、不清缓存', async () => {
		setCurrentIdentity('user-a');
		installFetch(() =>
			jsonResponse({ code: 'invalid_credentials', message: '账号或密码不正确' }, 401),
		);

		await expect(
			requestJson({ method: 'POST', path: '/auth/login', body: { username: 'a', password: 'b' } }),
		).rejects.toMatchObject({ status: 401, code: 'invalid_credentials' });

		expect(getCurrentIdentity()).toBe('user-a');
	});

	it('500 不转成未登录态', async () => {
		setCurrentIdentity('user-a');
		installFetch(() => jsonResponse({ code: 'internal_error', message: '服务端内部错误' }, 500));

		await expect(requestJson({ method: 'GET', path: '/projects' })).rejects.toMatchObject({
			status: 500,
		});

		expect(getCurrentIdentity()).toBe('user-a');
	});

	it('网络失败不转成未登录态', async () => {
		setCurrentIdentity('user-a');
		installFetch(() => {
			throw new TypeError('network down');
		});

		await expect(requestJson({ method: 'GET', path: '/projects' })).rejects.toMatchObject({
			status: 0,
			code: 'network_error',
		});

		expect(getCurrentIdentity()).toBe('user-a');
	});

	it('迟到的 401 不清除登录后建立的新身份', async () => {
		setCurrentIdentity(null);
		let release!: (response: Response) => void;
		installFetch(
			() =>
				new Promise<Response>((resolve) => {
					release = resolve;
				}),
		);

		// 请求在"未登录"时发出。
		const pending = requestJson({ method: 'GET', path: '/projects' });
		// 登录完成，身份建立。
		setCurrentIdentity('user-new');
		// 旧请求这时才返回 401。
		release(jsonResponse({ code: 'authentication_required', message: '缺少有效会话' }, 401));

		await expect(pending).rejects.toMatchObject({ status: 401 });
		expect(getCurrentIdentity()).toBe('user-new');
	});
});

/* -------------------------------- 空响应体 -------------------------------- */

describe('空响应体', () => {
	it('204 返回 null 而不是报"响应体不是合法的 JSON"', async () => {
		installFetch(() => new Response(null, { status: 204 }));

		await expect(requestJson({ method: 'POST', path: '/auth/logout' })).resolves.toBeNull();
	});
});

/* ------------------------------ 单一请求入口 ------------------------------ */

describe('单一请求入口', () => {
	it('所有请求都经由同一个 fetch 调用点', async () => {
		const fetchStub = installFetch(() => jsonResponse([]));

		await requestJson({ method: 'GET', path: '/projects' });
		await requestJson({ method: 'GET', path: '/auth/me' });

		expect(fetchStub.calls).toHaveLength(2);
		expect(fetchStub.mock).toHaveBeenCalledTimes(2);
	});
});
