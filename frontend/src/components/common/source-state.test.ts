/**
 * `source-state` 的领域展示状态判定回归测试。
 *
 * 这里盯住的是**纯判定逻辑**，不涉及渲染：
 *
 * - `resolveDomainDisplayState`：有错误时以错误为准（`ApiNotImplementedError`
 *   → 「尚未接入后端」，其它异常 → 「未能载入」），没有错误时就是可用性本身；
 * - `summarizeDomainStates`：六种汇总形态各自的徽标与逐领域摘要格式。
 */

import { describe, expect, it } from 'vitest';

import { resolveDomainDisplayState, summarizeDomainStates } from './source-state';
import { ApiNotImplementedError } from '@/api/domain/learning';

describe('resolveDomainDisplayState', () => {
	it('没有错误时原样返回可用性', () => {
		expect(resolveDomainDisplayState('mock')).toBe('mock');
		expect(resolveDomainDisplayState('api')).toBe('api');
		expect(resolveDomainDisplayState('not-implemented')).toBe('not-implemented');
	});

	it('显式传 undefined / null 错误时也按「没有错误」处理', () => {
		expect(resolveDomainDisplayState('mock', undefined)).toBe('mock');
		expect(resolveDomainDisplayState('api', null)).toBe('api');
	});

	it('传 ApiNotImplementedError 时返回 not-implemented（覆盖可用性）', () => {
		expect(resolveDomainDisplayState('mock', new ApiNotImplementedError('tasks'))).toBe(
			'not-implemented',
		);
		expect(resolveDomainDisplayState('api', new ApiNotImplementedError('tasks'))).toBe(
			'not-implemented',
		);
	});

	it('传其它异常时返回 error', () => {
		expect(resolveDomainDisplayState('api', new Error('boom'))).toBe('error');
		expect(resolveDomainDisplayState('mock', new TypeError('bad'))).toBe('error');
	});

	/**
	 * 回归：TanStack Query 的 `isError` 是**布尔**、`error` 才是异常。
	 * 两者一旦混用，`false` 会被当成「取数失败」，让一个健康的领域显示成
	 * 「未能载入」——比不标注更糟（mock 模式下会凭空出现错误提示）。
	 */
	it('布尔值不算错误：传 false / true 时状态仍为可用性本身', () => {
		expect(resolveDomainDisplayState('mock', false)).toBe('mock');
		expect(resolveDomainDisplayState('api', false)).toBe('api');
		expect(resolveDomainDisplayState('not-implemented', false)).toBe('not-implemented');
		expect(resolveDomainDisplayState('mock', true)).toBe('mock');
		expect(resolveDomainDisplayState('api', true)).toBe('api');
	});
});

describe('summarizeDomainStates', () => {
	it('all-mock：全部是演示数据', () => {
		const summary = summarizeDomainStates([
			{ name: '项目', state: 'mock' },
			{ name: '任务', state: 'mock' },
		]);

		expect(summary.kind).toBe('all-mock');
		expect(summary.badgeLabel).toBe('演示数据');
		expect(summary.domainSummary).toBe('项目：演示数据 · 任务：演示数据');
	});

	it('all-api：全部是真实数据', () => {
		const summary = summarizeDomainStates([
			{ name: '项目', state: 'api' },
			{ name: '任务', state: 'api' },
		]);

		expect(summary.kind).toBe('all-api');
		expect(summary.badgeLabel).toBe('真实数据');
		expect(summary.domainSummary).toBe('项目：真实数据 · 任务：真实数据');
	});

	it('all-not-implemented：全部尚未接入后端', () => {
		const summary = summarizeDomainStates([
			{ name: '任务', state: 'not-implemented' },
			{ name: '评估记录', state: 'not-implemented' },
		]);

		expect(summary.kind).toBe('all-not-implemented');
		expect(summary.badgeLabel).toBe('尚未接入后端');
		expect(summary.domainSummary).toBe('任务：尚未接入后端 · 评估记录：尚未接入后端');
	});

	it('all-error：全部加载失败', () => {
		const summary = summarizeDomainStates([
			{ name: '项目', state: 'error' },
			{ name: '任务', state: 'error' },
		]);

		expect(summary.kind).toBe('all-error');
		expect(summary.badgeLabel).toBe('未能载入');
		expect(summary.domainSummary).toBe('项目：未能载入 · 任务：未能载入');
	});

	it('mixed-mock-api：演示数据与真实数据混在一起', () => {
		const summary = summarizeDomainStates([
			{ name: '项目', state: 'api' },
			{ name: '任务', state: 'mock' },
		]);

		expect(summary.kind).toBe('mixed-mock-api');
		expect(summary.badgeLabel).toBe('部分演示数据');
		expect(summary.domainSummary).toBe('项目：真实数据 · 任务：演示数据');
	});

	it('mixed-unavailable：混入尚未接入后端或未能载入的领域', () => {
		const summary = summarizeDomainStates([
			{ name: '项目', state: 'api' },
			{ name: '任务', state: 'not-implemented' },
			{ name: '活动', state: 'error' },
		]);

		expect(summary.kind).toBe('mixed-unavailable');
		expect(summary.badgeLabel).toBe('部分数据不可用');
		expect(summary.domainSummary).toBe('项目：真实数据 · 任务：尚未接入后端 · 活动：未能载入');
	});

	it('单一领域时摘要就是该领域一项', () => {
		const summary = summarizeDomainStates([{ name: '项目', state: 'api' }]);

		expect(summary.kind).toBe('all-api');
		expect(summary.domainSummary).toBe('项目：真实数据');
	});
});
