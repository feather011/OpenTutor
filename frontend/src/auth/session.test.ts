/**
 * 当前身份的单一来源。
 *
 * 对应 openspec changes/authentication-foundation 的 tasks 4.1 / 4.1a：
 *
 * - The frontend keeps one source of truth for the current identity
 * - The development identity mode scopes caches by the local development identity
 *
 * 从 `learning.api.test.ts` 迁移过来的原「用户身份注入」语义（trim、空白退回、
 * 每次重读、localStorage 不可用时退回）在**这里**覆盖，因为它们描述的是身份
 * 模块的行为，而不是 HTTP 客户端的行为。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
	DEFAULT_DEVELOPMENT_IDENTITY,
	DEV_IDENTITY_STORAGE_KEY,
	clearCurrentIdentity,
	getCurrentIdentity,
	getIdentityEpoch,
	readDevelopmentIdentity,
	setCurrentIdentity,
	subscribe,
} from './session';
import { createMemoryStorage } from '@/api/domain/test-support';

/* ------------------------------ 开发身份读取 ------------------------------ */

describe('开发身份读取（header 模式的身份来源）', () => {
	it('从 localStorage 取值', () => {
		const storage = createMemoryStorage({ [DEV_IDENTITY_STORAGE_KEY]: 'user-b' });

		expect(readDevelopmentIdentity(storage)).toBe('user-b');
	});

	it('首尾空白被裁剪', () => {
		const storage = createMemoryStorage({ [DEV_IDENTITY_STORAGE_KEY]: '  user-b  ' });

		expect(readDevelopmentIdentity(storage)).toBe('user-b');
	});

	it('空白值退回缺省值，绝不返回空身份', () => {
		const storage = createMemoryStorage({ [DEV_IDENTITY_STORAGE_KEY]: '   ' });

		expect(readDevelopmentIdentity(storage)).toBe(DEFAULT_DEVELOPMENT_IDENTITY);
		expect(readDevelopmentIdentity(storage)).not.toBe('');
	});

	it('未设置时退回缺省值', () => {
		expect(readDevelopmentIdentity(createMemoryStorage())).toBe(DEFAULT_DEVELOPMENT_IDENTITY);
	});

	it('localStorage 不可用（隐私模式抛错）时退回缺省值', () => {
		const storage = {
			getItem: () => {
				throw new Error('storage denied');
			},
			setItem: () => undefined,
			removeItem: () => undefined,
		};

		expect(readDevelopmentIdentity(storage)).toBe(DEFAULT_DEVELOPMENT_IDENTITY);
	});

	it('每次读取都重新取（运行期间改值立即生效）', () => {
		const storage = createMemoryStorage({ [DEV_IDENTITY_STORAGE_KEY]: 'user-a' });

		expect(readDevelopmentIdentity(storage)).toBe('user-a');
		storage.setItem(DEV_IDENTITY_STORAGE_KEY, 'user-b');
		expect(readDevelopmentIdentity(storage)).toBe('user-b');
	});
});

/* ------------------------------ session 模式的身份 ------------------------------ */

describe('session 模式的身份', () => {
	beforeEach(() => {
		clearCurrentIdentity();
		vi.stubGlobal('localStorage', createMemoryStorage());
	});

	it('没有确认身份时是未登录态', () => {
		expect(getCurrentIdentity()).toBeNull();
	});

	it('写入后能读回，且订阅者收到通知', () => {
		const seen: Array<string | null> = [];
		const unsubscribe = subscribe(() => seen.push(getCurrentIdentity()));

		setCurrentIdentity('user-a');

		expect(getCurrentIdentity()).toBe('user-a');
		expect(seen).toEqual(['user-a']);
		unsubscribe();
	});

	it('写入相同的值不会重复通知', () => {
		setCurrentIdentity('user-a');
		const seen: Array<string | null> = [];
		const unsubscribe = subscribe(() => seen.push(getCurrentIdentity()));

		setCurrentIdentity('user-a');

		expect(seen).toEqual([]);
		unsubscribe();
	});

	it('清空后回到未登录态并通知', () => {
		setCurrentIdentity('user-a');
		const seen: Array<string | null> = [];
		const unsubscribe = subscribe(() => seen.push(getCurrentIdentity()));

		clearCurrentIdentity();

		expect(getCurrentIdentity()).toBeNull();
		expect(seen).toEqual([null]);
		unsubscribe();
	});

	it('首尾空白被裁剪，空白值等于未登录', () => {
		setCurrentIdentity('  user-a  ');
		expect(getCurrentIdentity()).toBe('user-a');

		setCurrentIdentity('   ');
		expect(getCurrentIdentity()).toBeNull();
	});

	it('不读取 localStorage：客户端可写的自由文本不能当身份', () => {
		vi.stubGlobal(
			'localStorage',
			createMemoryStorage({ [DEV_IDENTITY_STORAGE_KEY]: 'someone-else' }),
		);

		expect(getCurrentIdentity()).toBeNull();
	});

	it('取消订阅后不再收到通知', () => {
		const seen: Array<string | null> = [];
		const unsubscribe = subscribe(() => seen.push(getCurrentIdentity()));
		unsubscribe();

		setCurrentIdentity('user-a');

		expect(seen).toEqual([]);
	});

	it('身份每次真正变化时代际递增，重复写入不变', () => {
		const before = getIdentityEpoch();

		setCurrentIdentity('user-a');
		expect(getIdentityEpoch()).toBe(before + 1);

		setCurrentIdentity('user-a');
		expect(getIdentityEpoch()).toBe(before + 1);

		clearCurrentIdentity();
		expect(getIdentityEpoch()).toBe(before + 2);
	});
});
