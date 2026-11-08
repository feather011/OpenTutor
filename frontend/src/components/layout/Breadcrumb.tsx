import { ChevronRightIcon } from 'lucide-react';
import { Link } from 'react-router-dom';

import { cn } from '@/lib/utils';

/** 面包屑的一节。最后一节通常是当前页，不可点击。 */
export interface BreadcrumbItem {
	label: string;
	/** 存在时可点击返回上级页面。 */
	to?: string;
}

type BreadcrumbProps = {
	items: BreadcrumbItem[];
	className?: string;
};

/**
 * 面包屑：给二级及更深的页面指出上级位置。
 *
 * 项目详情、资源详情、实验详情都会用到它，因此做成通用组件而不是每页各写一份。
 */
export function Breadcrumb({ items, className }: BreadcrumbProps) {
	if (items.length === 0) {
		return null;
	}

	return (
		<nav aria-label="面包屑" className={cn('min-w-0', className)}>
			<ol className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
				{items.map((item, index) => {
					const isLast = index === items.length - 1;
					return (
						<li key={`${item.label}-${index}`} className="flex min-w-0 items-center gap-1">
							{index > 0 && (
								<ChevronRightIcon className="size-3.5 shrink-0 text-text-tertiary" />
							)}
							{item.to && !isLast ? (
								<Link
									to={item.to}
									className="truncate rounded transition-colors hover:text-foreground hover:underline"
								>
									{item.label}
								</Link>
							) : (
								<span
									aria-current={isLast ? 'page' : undefined}
									className="truncate font-medium text-foreground"
								>
									{item.label}
								</span>
							)}
						</li>
					);
				})}
			</ol>
		</nav>
	);
}
