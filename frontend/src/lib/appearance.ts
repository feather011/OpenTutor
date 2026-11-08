import type { ThemePreference } from '@/domain/learning';

/**
 * 外观（主题）设置的本地持久化。
 *
 * 主题只有三个取值：浅色、深色、跟随系统。选择结果保存在 localStorage，
 * 并在首屏绘制之前由 `index.html` 里的内联脚本应用，因此不会出现浅色闪烁。
 */

export const APPEARANCE_STORAGE_KEY = 'opentutor.appearance.theme';

function isThemePreference(value: unknown): value is ThemePreference {
	return value === 'light' || value === 'dark' || value === 'system';
}

/** 读取已保存的主题偏好；没有保存过或存储不可用时返回「跟随系统」。 */
export function readThemePreference(): ThemePreference {
	try {
		const raw = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
		if (isThemePreference(raw)) {
			return raw;
		}
	} catch {
		// 隐私模式等场景下 localStorage 可能不可用，退回系统主题即可。
	}
	return 'system';
}

/** 保存主题偏好并立即生效。 */
export function writeThemePreference(preference: ThemePreference): void {
	try {
		window.localStorage.setItem(APPEARANCE_STORAGE_KEY, preference);
	} catch {
		// 存不下就不存，当前会话内仍然生效。
	}
	applyTheme(preference);
}

/** 系统当前是否偏好深色。 */
export function systemPrefersDark(): boolean {
	return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/**
 * 把主题偏好落到 DOM 上。
 *
 * 深色由根节点上的 `.dark` 类表示——设计令牌在 `styles/index.css` 里
 * 用 `:root` 与 `.dark` 两组变量定义，组件本身不感知主题。
 */
export function applyTheme(preference: ThemePreference): void {
	const dark = preference === 'dark' || (preference === 'system' && systemPrefersDark());
	document.documentElement.classList.toggle('dark', dark);
}
