import { describe, expect, it } from 'vitest';

import {
	NOT_IMPLEMENTED_TEXT,
	UNAVAILABLE_TEXT,
	unavailableText,
} from './unavailable-text';
import { ApiNotImplementedError } from '@/api/domain/learning';

/**
 * 取数失败措辞的回归测试。
 *
 * 盯住的是一条硬规则：**「这个领域没有后端接口」和「这次请求没成功」
 * 必须说成两句话**。
 *
 * 早期实现只有一个 `数据未能载入，暂时无法统计。`，两种失败共用一句话。
 * 在 api 模式下这会把「任务领域尚未接入后端」说成「数据没载入」，
 * 用户会以为是自己网络的问题——而重试永远不会成功。
 */
describe('unavailableText', () => {
	it('尚未接入后端：说「尚未接入后端」，不说「未能载入」', () => {
		const text = unavailableText(new ApiNotImplementedError('tasks'));

		expect(text).toBe(NOT_IMPLEMENTED_TEXT);
		expect(text).toContain('尚未接入后端');
		expect(text).not.toContain('未能载入');
	});

	it('普通取数失败：说「数据未能载入」', () => {
		const text = unavailableText(new Error('boom'));

		expect(text).toBe(UNAVAILABLE_TEXT);
		expect(text).toContain('未能载入');
		expect(text).not.toContain('尚未接入后端');
	});

	it('没有错误对象时按普通失败处理，不冒充「尚未接入后端」', () => {
		expect(unavailableText(undefined)).toBe(UNAVAILABLE_TEXT);
		expect(unavailableText(null)).toBe(UNAVAILABLE_TEXT);
	});

	it('布尔值不是异常：不得被当成「尚未接入后端」', () => {
		// `isError` 是布尔、`error` 才是异常；混用会让措辞凭空变成
		// 「尚未接入后端」，而实际取数并没有失败。
		expect(unavailableText(false)).toBe(UNAVAILABLE_TEXT);
		expect(unavailableText(true)).toBe(UNAVAILABLE_TEXT);
	});
});
