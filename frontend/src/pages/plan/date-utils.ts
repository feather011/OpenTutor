import { localDateKey, parseDateKey } from '@/lib/calendar-date';

/**
 * 学习计划里的日期工具。
 *
 * 全部使用**本地日期键**（`YYYY-MM-DD`）：计划存的是日期而不是时刻，
 * 与任务的截止日期同一口径，避免 UTC 跨日把"今天"算错。
 */

/** 本地日期键。 */
export function toDateKey(date: Date): string {
	return localDateKey(date);
}

/** 今天的日期键。 */
export { todayKey } from '@/lib/calendar-date';

/** 解析日期键为本地 Date；非法输入返回 `null`。 */
export { parseDateKey };

/** 日期键加减天数。 */
export function addDays(key: string, days: number): string {
	const date = parseDateKey(key);
	if (!date) {
		return key;
	}
	date.setDate(date.getDate() + days);
	return toDateKey(date);
}

/** 所在周的周一（周一为一周之首）。 */
export function weekStartOf(key: string): string {
	const date = parseDateKey(key);
	if (!date) {
		return key;
	}
	const offset = (date.getDay() + 6) % 7;
	date.setDate(date.getDate() - offset);
	return toDateKey(date);
}

/** 一周的 7 个日期键（周一 → 周日）。 */
export function weekDaysOf(key: string): string[] {
	const start = weekStartOf(key);
	return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

/** 日期键 → 「11月24日」。 */
export function formatDateKey(key: string): string {
	const date = parseDateKey(key);
	if (!date) {
		return key;
	}
	return `${date.getMonth() + 1}月${date.getDate()}日`;
}

/** 日期键 → 「周一」。 */
export function weekdayOf(key: string): string {
	const date = parseDateKey(key);
	if (!date) {
		return '';
	}
	return WEEKDAY_LABELS[(date.getDay() + 6) % 7] ?? '';
}
