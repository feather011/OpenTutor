/**
 * 学习计划日期工具。
 *
 * 计划存的是**本地日期键**（`YYYY-MM-DD`），因此这些用例盯住三件事：
 * 跨月/跨年不跑偏、周以周一为首、非法输入不会造出一个假日期。
 */

import { describe, expect, it } from 'vitest';

import {
	addDays,
	formatDateKey,
	parseDateKey,
	toDateKey,
	todayKey,
	weekDaysOf,
	weekStartOf,
	weekdayOf,
} from './date-utils';

describe('日期键', () => {
	it('用本地时间格式化，不经过 UTC', () => {
		// 本地时间 2026-01-01 00:30：UTC 会把它变成 2025-12-31。
		expect(toDateKey(new Date(2026, 0, 1, 0, 30))).toBe('2026-01-01');
	});

	it('今天是一个合法的日期键', () => {
		expect(todayKey()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
	});

	it('非法输入返回 null，不硬凑一个日期', () => {
		expect(parseDateKey('2026-11-20')).toBeInstanceOf(Date);
		expect(parseDateKey('2026-1-1')).toBeNull();
		expect(parseDateKey('not-a-date')).toBeNull();
		expect(parseDateKey(null)).toBeNull();
		expect(parseDateKey('')).toBeNull();
	});
});

describe('加减天数', () => {
	it('跨月与跨年都正确', () => {
		expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
		expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
		expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
	});

	it('非法输入原样返回，不抛错也不造日期', () => {
		expect(addDays('nope', 1)).toBe('nope');
	});
});

describe('周', () => {
	it('周一为一周之首', () => {
		// 2026-11-18 是周三。
		expect(weekStartOf('2026-11-18')).toBe('2026-11-16');
		// 周日归到本周，而不是下一周。
		expect(weekStartOf('2026-11-22')).toBe('2026-11-16');
		// 周一就是它自己。
		expect(weekStartOf('2026-11-16')).toBe('2026-11-16');
	});

	it('返回 7 个连续日期键，跨月也连续', () => {
		expect(weekDaysOf('2026-11-18')).toEqual([
			'2026-11-16',
			'2026-11-17',
			'2026-11-18',
			'2026-11-19',
			'2026-11-20',
			'2026-11-21',
			'2026-11-22',
		]);
		expect(weekDaysOf('2026-12-31')[0]).toBe('2026-12-28');
		expect(weekDaysOf('2026-12-31')[6]).toBe('2027-01-03');
	});
});

describe('展示与比较', () => {
	it('日期键展示为「11月20日」', () => {
		expect(formatDateKey('2026-11-20')).toBe('11月20日');
		expect(formatDateKey('2027-01-03')).toBe('1月3日');
		expect(formatDateKey('bad')).toBe('bad');
	});

	it('星期几以周一为起点', () => {
		expect(weekdayOf('2026-11-16')).toBe('周一');
		expect(weekdayOf('2026-11-22')).toBe('周日');
		expect(weekdayOf('bad')).toBe('');
	});
});
