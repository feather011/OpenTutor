// @vitest-environment jsdom
/**
 * `QueryErrorState` 的错误态回归测试。
 *
 * 盯住的是「失败」与「空」的区分：
 *
 * - `ApiNotImplementedError` 必须显示「尚未接入真实后端」，不得显示成
 *   「暂无数据」，也**不得**给重试入口（重试也不会有后端接口）；
 * - 普通失败必须走 `describeApiError` 的措辞，并给出重试入口。
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { QueryErrorState } from './QueryErrorState';
import { ApiNotImplementedError, ApiRequestError } from '@/api/domain/learning';

afterEach(() => {
	cleanup();
});

describe('QueryErrorState', () => {
	it('尚未接入后端：给出专门提示，且没有重试按钮', () => {
		const onRetry = vi.fn();
		render(<QueryErrorState error={new ApiNotImplementedError('tasks')} onRetry={onRetry} />);
		expect(screen.getByText('该领域尚未接入真实后端，当前无法提供数据。')).toBeTruthy();
		expect(screen.getByText('当前数据源模式下该领域还没有后端接口。')).toBeTruthy();
		expect(screen.queryByText('重试')).toBeNull();
		expect(screen.queryByText(/暂无数据/)).toBeNull();
	});

	it('已知错误：原样展示措辞，并给出重试入口', () => {
		const onRetry = vi.fn();
		render(
			<QueryErrorState
				error={new ApiRequestError('网络不可达', { status: 0, code: 'network_error' })}
				onRetry={onRetry}
			/>,
		);
		expect(screen.getByText('网络不可达')).toBeTruthy();
		fireEvent.click(screen.getByText('重试'));
		expect(onRetry).toHaveBeenCalledTimes(1);
	});

	it('来路不明的异常：通用提示 + 重试入口', () => {
		render(<QueryErrorState error={new Error('boom')} onRetry={vi.fn()} />);
		expect(screen.getByText('数据加载失败，请重试。')).toBeTruthy();
		expect(screen.getByText('重试')).toBeTruthy();
	});

	it('没有 onRetry 时不渲染重试按钮', () => {
		render(<QueryErrorState error={new Error('boom')} />);
		expect(screen.queryByText('重试')).toBeNull();
	});
});
