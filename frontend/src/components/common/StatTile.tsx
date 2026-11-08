import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { Card, CardContent } from '@/components/ui/card';

/**
 * 统计块：工作台与项目概览共用的数字卡片。
 *
 * 数值本身不说明来源，因此额外提供 `hint` 位置放说明文字——
 * 演示数据必须在这里说清楚，不能让数字看起来像真实测量结果。
 */
export type StatTileProps = {
	label: string;
	value: ReactNode;
	hint?: ReactNode;
	icon: LucideIcon;
	/** 存在时整块可点击并跳转到对应页面。 */
	to?: string;
};

export function StatTile({ label, value, hint, icon: Icon, to }: StatTileProps) {
	const body = (
		<>
			<div className="flex items-start justify-between gap-3">
				<div className="flex min-w-0 flex-col gap-1.5">
					<span className="text-xs text-text-tertiary">{label}</span>
					<span className="font-heading text-2xl leading-none font-semibold tabular-nums">
						{value}
					</span>
				</div>
				<span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-muted">
					<Icon className="size-4 text-text-tertiary" />
				</span>
			</div>
			{hint && <p className="text-xs text-text-tertiary">{hint}</p>}
		</>
	);

	return (
		<Card
			size="sm"
			data-testid="stat-tile"
			className={to ? 'transition-colors hover:bg-muted/40' : undefined}
		>
			<CardContent className="flex flex-col gap-2">
				{to ? (
					<Link to={to} className="flex flex-col gap-2 rounded">
						{body}
					</Link>
				) : (
					body
				)}
			</CardContent>
		</Card>
	);
}
