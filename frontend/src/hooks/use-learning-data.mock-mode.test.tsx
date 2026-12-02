// @vitest-environment jsdom
/**
 * 演示数据模式不依赖登录。
 *
 * 对应审计 P1-3：默认配置（`VITE_OT_DATA_SOURCE=mock` + `VITE_OT_AUTH_MODE=session`）
 * 且没有后端时，身份确认必然失败；此时项目查询**仍然**要能取到演示数据，
 * 而不是被 `enabled` 挡成"还没有学习项目"。
 *
 * 身份要求只属于后端支撑的领域；这部分由 `use-learning-data.test.tsx` 覆盖。
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
	useLearningProject,
	useLearningProjects,
	useLearningResources,
	useLearningTasks,
} from './use-learning-data';
import * as learning from '@/api/domain/learning';
import { clearCurrentIdentity, setCurrentIdentity } from '@/auth/session';


function makeWrapper(client: QueryClient) {
	return function Wrapper({ children }: { children: ReactNode }) {
		return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
	};
}

function newClient(): QueryClient {
	return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

beforeEach(() => {
	clearCurrentIdentity();
});

afterEach(() => {
	cleanup();
});

describe('演示数据模式（未登录）', () => {
	it('项目列表能加载，不是空状态', async () => {
		const { result } = renderHook(() => useLearningProjects(), {
			wrapper: makeWrapper(newClient()),
		});

		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		expect(result.current.data?.length ?? 0).toBeGreaterThan(0);
	});

	it('项目详情能加载', async () => {
		const projects = await learning.listProjects();
		const projectId = projects[0]?.id;
		expect(projectId).toBeTruthy();

		const { result } = renderHook(() => useLearningProject(projectId), {
			wrapper: makeWrapper(newClient()),
		});

		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		expect(result.current.data?.id).toBe(projectId);
	});

	it('资源在演示数据模式下同样不需要登录', async () => {
		const { result } = renderHook(() => useLearningResources(), {
			wrapper: makeWrapper(newClient()),
		});

		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		expect(result.current.data?.length ?? 0).toBeGreaterThan(0);
	});

	it('任务在演示数据模式下同样不需要登录', async () => {
		const { result } = renderHook(() => useLearningTasks(), {
			wrapper: makeWrapper(newClient()),
		});

		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		expect(result.current.data?.length ?? 0).toBeGreaterThan(0);
	});

	it('演示数据的键不随身份变化（数据与用户无关）', async () => {
		const client = newClient();
		const { result } = renderHook(() => useLearningProjects(), {
			wrapper: makeWrapper(client),
		});
		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		const before = client.getQueryCache().getAll().map((query) => query.queryKey);
		expect(before).toHaveLength(1);

		act(() => {
			setCurrentIdentity('user-a');
		});

		// 身份出现后键不变：演示数据没有用户维度，不该因此重新取数。
		expect(client.getQueryCache().getAll().map((query) => query.queryKey)).toEqual(before);
	});
});
