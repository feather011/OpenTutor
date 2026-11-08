import { MonitorIcon, MoonIcon, SunIcon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { ThemePreference } from '@/domain/learning';
import { useAppearance } from '@/hooks/use-appearance';

const THEME_OPTIONS = [
	{ value: 'light', label: '浅色', icon: SunIcon },
	{ value: 'dark', label: '深色', icon: MoonIcon },
	{ value: 'system', label: '跟随系统', icon: MonitorIcon },
] as const satisfies ReadonlyArray<{
	value: ThemePreference;
	label: string;
	icon: typeof SunIcon;
}>;

/**
 * 外观切换：浅色 / 深色 / 跟随系统。
 *
 * 选择会写入 localStorage，并在首屏绘制之前由 `index.html` 的内联脚本应用，
 * 因此刷新后不会闪回浅色。
 */
export function ThemeToggle() {
	const { preference, setPreference } = useAppearance();
	const current = THEME_OPTIONS.find((option) => option.value === preference) ?? THEME_OPTIONS[2];
	const CurrentIcon = current.icon;

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					variant="ghost"
					size="sm"
					data-testid="theme-toggle"
					className="w-full justify-start gap-2 group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:justify-center"
				>
					<CurrentIcon className="size-4 shrink-0" />
					<span className="truncate group-data-[collapsible=icon]:hidden">{current.label}</span>
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start" className="w-40">
				<DropdownMenuRadioGroup
					value={preference}
					onValueChange={(value) => setPreference(value as ThemePreference)}
				>
					{THEME_OPTIONS.map((option) => {
						const OptionIcon = option.icon;
						return (
							<DropdownMenuRadioItem key={option.value} value={option.value}>
								<OptionIcon className="size-4" />
								{option.label}
							</DropdownMenuRadioItem>
						);
					})}
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
