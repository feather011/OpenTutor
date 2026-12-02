/**
 * 领域数据的**展示状态**判定。
 *
 * 为什么需要这一层：
 *
 * - **静态可用性**（`domainAvailability`）说的是「这个领域走哪条数据源」：
 *   演示数据、真实数据、还是尚未接入后端；
 * - **运行期错误**说的是「这一次取数失败了」，而且失败的原因有两种：领域本身
 *   还没接后端（`ApiNotImplementedError`），还是后端/网络出了别的错。
 *
 * 把两者合成**一个**可以贴标签的状态，页面才不会出现「徽标说真实数据、正文说
 * 没接入后端」这种自相矛盾的标注。
 *
 * 这里只做判定，不做渲染：文案在 `@/lib/labels`，渲染在 `SourceNotice`。
 */

import { ApiNotImplementedError } from '@/api/domain/learning';
import type { DomainAvailability } from '@/api/domain/learning';
import { availabilityLabels } from '@/lib/labels';

/**
 * 可以直接贴到界面上的状态。
 *
 * 比 `DomainAvailability` 多一档 `error`：可用性是**加载时**定下来的，
 * 而「这一次取数失败」是**运行期**才知道的。
 */
export type DomainDisplayState = 'mock' | 'api' | 'not-implemented' | 'error';

/**
 * 一组领域标注项的汇总形态。
 *
 * - `all-mock`：全部是演示数据；
 * - `all-api`：全部是真实数据；
 * - `all-not-implemented`：全部尚未接入后端；
 * - `all-error`：全部加载失败；
 * - `mixed-mock-api`：演示数据与真实数据混在一起；
 * - `mixed-unavailable`：混入了「尚未接入后端」或「未能载入」的领域。
 */
export type DomainStateKind =
	| 'all-mock'
	| 'all-api'
	| 'all-not-implemented'
	| 'all-error'
	| 'mixed-mock-api'
	| 'mixed-unavailable';

/**
 * 把「可用性 + 本次取数错误」合成一个展示状态。
 *
 * - 有错误时以错误为准：`ApiNotImplementedError` → `'not-implemented'`，
 *   其它错误 → `'error'`；
 * - 没有错误时就是可用性本身。
 *
 * **布尔值不算错误**：调用方很容易把 TanStack Query 的 `isError`（布尔）当成
 * `error`（异常）传进来。`false` 会被误判成「取数失败」，让一个健康的领域
 * 显示成「未能载入」——这比不标注更糟。因此这里显式排除布尔值。
 */
export function resolveDomainDisplayState(
	availability: DomainAvailability,
	error?: unknown,
): DomainDisplayState {
	if (error !== undefined && error !== null && typeof error !== 'boolean') {
		return error instanceof ApiNotImplementedError ? 'not-implemented' : 'error';
	}
	return availability;
}

/** 一组标注项的汇总结果。 */
export interface DomainStateSummary {
	/** 汇总形态。 */
	kind: DomainStateKind;
	/** 徽标文案。 */
	badgeLabel: string;
	/** 逐领域的说明（形如「项目：真实数据 · 任务：演示数据」）。 */
	domainSummary: string;
}

/**
 * 汇总一组领域标注项。
 *
 * 判定顺序很重要：**先看是不是全都一样**，再看是不是混入了不可用的领域。
 * 「混入了 `not-implemented` 或 `error`」比「混用了 mock 与 api」更严重，
 * 因此它优先决定 `kind`。
 */
export function summarizeDomainStates(
	entries: ReadonlyArray<{ name: string; state: DomainDisplayState }>,
): DomainStateSummary {
	const states = entries.map((entry) => entry.state);
	const has = (state: DomainDisplayState) => states.includes(state);

	let kind: DomainStateKind;
	if (states.every((state) => state === 'mock')) {
		kind = 'all-mock';
	} else if (states.every((state) => state === 'api')) {
		kind = 'all-api';
	} else if (states.every((state) => state === 'not-implemented')) {
		kind = 'all-not-implemented';
	} else if (states.every((state) => state === 'error')) {
		kind = 'all-error';
	} else if (!has('not-implemented') && !has('error')) {
		kind = 'mixed-mock-api';
	} else {
		kind = 'mixed-unavailable';
	}

	const badgeLabel: Record<DomainStateKind, string> = {
		'all-mock': availabilityLabels.mock,
		'all-api': availabilityLabels.api,
		'all-not-implemented': availabilityLabels['not-implemented'],
		'all-error': availabilityLabels.error,
		'mixed-mock-api': '部分演示数据',
		'mixed-unavailable': '部分数据不可用',
	};

	const domainSummary = entries
		.map((entry) => `${entry.name}：${availabilityLabels[entry.state]}`)
		.join(' · ');

	return { kind, badgeLabel: badgeLabel[kind], domainSummary };
}
