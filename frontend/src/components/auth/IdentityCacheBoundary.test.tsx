// @vitest-environment jsdom
/**
 * 身份变化时丢弃上一个身份的学习缓存。
 *
 * 对应 spec：Changing the current identity discards previously cached learning data。
 * 审计指出这段逻辑此前没有任何测试——删掉它测试仍然全绿。
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { IdentityCacheBoundary } from './IdentityCacheBoundary';
import { clearCurrentIdentity, setCurrentIdentity } from '@/auth/session';


const LEARNING_KEY = ['learning', 'projects', 'user-a'] as const;
const OTHER_KEY = ['other', 'unrelated'] as const;

function newClient(): QueryClient {
	return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function seed(client: QueryClient): void {
	client.setQueryData([...LEARNING_KEY], [{ id: 'project-of-a' }]);
	client.setQueryData([...OTHER_KEY], 'keep-me');
}

function renderBoundary(client: QueryClient): void {
	render(
		<QueryClientProvider client={client}>
			<IdentityCacheBoundary client={client} />
		</QueryClientProvider>,
	);
}

beforeEach(() => {
	clearCurrentIdentity();
});

afterEach(() => {
	cleanup();
});

describe('IdentityCacheBoundary', () => {
	it('身份变化时按前缀丢弃学习缓存，但不碰其它查询', () => {
		const client = newClient();
		seed(client);
		renderBoundary(client);

		act(() => {
			setCurrentIdentity('user-b');
		});

		expect(client.getQueryData([...LEARNING_KEY])).toBeUndefined();
		expect(client.getQueryData([...OTHER_KEY])).toBe('keep-me');
	});

	it('首次挂载不清缓存（身份没有变化）', () => {
		const client = newClient();
		seed(client);

		renderBoundary(client);

		expect(client.getQueryData([...LEARNING_KEY])).toEqual([{ id: 'project-of-a' }]);
	});

	it('登出（identity 变为 null）同样清学习缓存', () => {
		setCurrentIdentity('user-a');
		const client = newClient();
		seed(client);
		renderBoundary(client);

		act(() => {
			clearCurrentIdentity();
		});

		expect(client.getQueryData([...LEARNING_KEY])).toBeUndefined();
	});
});
