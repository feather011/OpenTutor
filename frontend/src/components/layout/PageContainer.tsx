import * as React from 'react';

import { cn } from '@/lib/utils';

type PageContainerProps = {
	title?: React.ReactNode;
	description?: React.ReactNode;
	actions?: React.ReactNode;
	/** 面包屑，渲染在标题上方。 */
	breadcrumb?: React.ReactNode;
	className?: string;
	children?: React.ReactNode;
};

/**
 * Standard page frame: a constrained column with an optional header block.
 * Every business page should render inside this so the spacing stays
 * consistent as more screens are added.
 */
export function PageContainer({
	title,
	description,
	actions,
	breadcrumb,
	className,
	children,
}: PageContainerProps) {
	return (
		<div className={cn('flex min-h-0 flex-1 flex-col', className)}>
			{(title || description || actions || breadcrumb) && (
				<header className="flex flex-col gap-1 border-b px-6 py-5">
					{breadcrumb && <div className="mb-2">{breadcrumb}</div>}
					<div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:gap-4">
						<div className="flex min-w-0 flex-1 flex-col gap-1">
							{title && (
								<h1 className="font-heading text-lg leading-tight font-medium break-words">
									{title}
								</h1>
							)}
							{description && (
								<p className="text-sm break-words text-muted-foreground">{description}</p>
							)}
						</div>
						{actions && (
							<div className="flex shrink-0 flex-wrap items-center gap-2 sm:ml-auto">
								{actions}
							</div>
						)}
					</div>
				</header>
			)}
			<div className="flex min-h-0 flex-1 flex-col px-6 py-5">{children}</div>
		</div>
	);
}
