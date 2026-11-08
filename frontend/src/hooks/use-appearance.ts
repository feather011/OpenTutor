import { useCallback, useEffect, useState } from 'react';

import type { ThemePreference } from '@/domain/learning';
import { applyTheme, readThemePreference, writeThemePreference } from '@/lib/appearance';

/**
 * 读取并设置当前的外观偏好。
 *
 * 偏好保存在 localStorage；选择「跟随系统」时，系统主题切换会被实时跟随。
 */
export function useAppearance() {
	const [preference, setPreferenceState] = useState<ThemePreference>(() =>
		readThemePreference(),
	);

	useEffect(() => {
		applyTheme(preference);
	}, [preference]);

	useEffect(() => {
		if (preference !== 'system') {
			return;
		}
		const query = window.matchMedia('(prefers-color-scheme: dark)');
		const onChange = () => applyTheme('system');
		query.addEventListener('change', onChange);
		return () => query.removeEventListener('change', onChange);
	}, [preference]);

	const setPreference = useCallback((next: ThemePreference) => {
		setPreferenceState(next);
		writeThemePreference(next);
	}, []);

	return { preference, setPreference };
}
