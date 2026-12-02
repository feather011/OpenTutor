/**
 * 「问导师」的选中列表合并规则。
 *
 * 会话里可能残留已删除或移出项目的资料；如果原样提交，后端会整次拒绝，
 * 学习者就完全无法从这个入口向导师提问。
 */

import { describe, expect, it } from 'vitest';

import type { Resource } from '@/domain/learning';
import { mergeResourceSelection, staleResourceIds } from '@/domain/mentor-sources';

const RESOURCE = { id: 'r-1' } as Resource;
const OTHER = { id: 'r-2' } as Resource;

describe('mergeResourceSelection', () => {
	it('保留仍然可选的旧选择，并把新资料追加到最后', () => {
		expect(mergeResourceSelection(['r-1'], ['r-1', 'r-2', 'r-new'], 'r-new')).toEqual([
			'r-1',
			'r-new',
		]);
	});

	it('丢弃已删除或移出项目的旧选择', () => {
		expect(mergeResourceSelection(['r-gone', 'r-1'], ['r-1'], 'r-1')).toEqual(['r-1']);
	});

	it('新资料已在选择中时不重复', () => {
		expect(mergeResourceSelection(['r-1', 'r-2'], ['r-1', 'r-2'], 'r-1')).toEqual([
			'r-1',
			'r-2',
		]);
	});

	it('旧选择全部失效时只提交新资料', () => {
		expect(mergeResourceSelection(['r-gone'], ['r-2'], 'r-2')).toEqual(['r-2']);
	});
});

describe('staleResourceIds', () => {
	it('资料列表还没加载时不把任何选择判为失效', () => {
		expect(staleResourceIds(['r-1'], undefined)).toEqual([]);
	});

	it('列出已选但不在项目里的资料', () => {
		expect(staleResourceIds(['r-1', 'r-gone'], [RESOURCE, OTHER])).toEqual(['r-gone']);
	});
});
