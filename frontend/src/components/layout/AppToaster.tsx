import { useEffect, useState } from 'react';

import { Toaster } from '@/components/ui/sonner';
import { useAppearance } from '@/hooks/use-appearance';
import { systemPrefersDark } from '@/lib/appearance';

/**
 * 全局提示条。
 *
 * 迁移过来的 `Toaster` 依赖 `next-themes` 的 `useTheme()`，而本项目的主题
 * 由自己的外观设置管理，因此这里显式把当前主题传进去——否则提示条会一直
 * 跟随系统主题，与界面不一致。
 */
export function AppToaster() {
	const { preference } = useAppearance();
	const [systemDark, setSystemDark] = useState(systemPrefersDark);

	useEffect(() => {
		if (preference !== 'system') {
			return;
		}
		const query = window.matchMedia('(prefers-color-scheme: dark)');
		const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
		query.addEventListener('change', onChange);
		return () => query.removeEventListener('change', onChange);
	}, [preference]);

	const theme = preference === 'system' ? (systemDark ? 'dark' : 'light') : preference;

	return <Toaster theme={theme} position="bottom-right" />;
}
