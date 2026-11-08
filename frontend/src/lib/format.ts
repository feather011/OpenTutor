/**
 * 展示层用的格式化助手。
 *
 * 领域层只保存原始数据，所有面向用户的文本转换都发生在这里。
 */

const dateFormatter = new Intl.DateTimeFormat('zh-CN', {
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
});

const dateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	hour12: false,
});

const timeFormatter = new Intl.DateTimeFormat('zh-CN', {
	hour: '2-digit',
	minute: '2-digit',
	hour12: false,
});

/** 格式化为「2026/11/08」。 */
export function formatDate(iso: string): string {
	return dateFormatter.format(new Date(iso));
}

/** 格式化为「11/08 14:30」。 */
export function formatDateTime(iso: string): string {
	return dateTimeFormatter.format(new Date(iso));
}

/** 格式化为「14:30」。 */
export function formatTime(iso: string): string {
	return timeFormatter.format(new Date(iso));
}

/**
 * 相对时间：刚刚 / 3 小时前 / 2 天前 / 具体日期。
 *
 * 用于「最近活动」这类按时间倒序的列表。
 */
export function formatRelativeTime(iso: string, now: Date = new Date()): string {
	const timestamp = new Date(iso).getTime();
	const diffMs = now.getTime() - timestamp;

	if (diffMs < 0) {
		return formatDateTime(iso);
	}
	const minutes = Math.floor(diffMs / 60_000);
	if (minutes < 1) {
		return '刚刚';
	}
	if (minutes < 60) {
		return `${minutes} 分钟前`;
	}
	const hours = Math.floor(minutes / 60);
	if (hours < 24) {
		return `${hours} 小时前`;
	}
	const days = Math.floor(hours / 24);
	if (days < 7) {
		return `${days} 天前`;
	}
	return formatDate(iso);
}

/** 把分钟数格式化为「45 分钟」或「1 小时 30 分钟」。 */
export function formatDuration(minutes: number): string {
	if (minutes < 60) {
		return `${minutes} 分钟`;
	}
	const hours = Math.floor(minutes / 60);
	const rest = minutes % 60;
	return rest === 0 ? `${hours} 小时` : `${hours} 小时 ${rest} 分钟`;
}

/** 把日期键（YYYY-MM-DD）格式化为「11 月 8 日 周六」。 */
export function formatDayLabel(dateKey: string): string {
	const date = new Date(`${dateKey}T00:00:00`);
	return new Intl.DateTimeFormat('zh-CN', {
		month: 'long',
		day: 'numeric',
		weekday: 'short',
	}).format(date);
}

/** 距今 N 天的时间戳（毫秒）。 */
export function timestampDaysAgo(days: number, now: Date = new Date()): number {
	return now.getTime() - days * 24 * 60 * 60 * 1000;
}

/** 格式化为「2026 年 11 月 8 日 星期六」。 */
export function formatFullDate(date: Date = new Date()): string {
	return new Intl.DateTimeFormat('zh-CN', {
		year: 'numeric',
		month: 'long',
		day: 'numeric',
		weekday: 'long',
	}).format(date);
}

/** 根据当前时间给出问候语。 */
export function greetingFor(date: Date = new Date()): string {
	const hour = date.getHours();
	if (hour < 6) {
		return '夜深了';
	}
	if (hour < 12) {
		return '早上好';
	}
	if (hour < 18) {
		return '下午好';
	}
	return '晚上好';
}

/** 今天对应的日期键（YYYY-MM-DD）。 */
export function todayKey(now: Date = new Date()): string {
	const year = now.getFullYear();
	const month = `${now.getMonth() + 1}`.padStart(2, '0');
	const day = `${now.getDate()}`.padStart(2, '0');
	return `${year}-${month}-${day}`;
}
