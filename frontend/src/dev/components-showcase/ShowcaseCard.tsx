import type { ReactNode } from 'react';

type ShowcaseCardProps = {
	/** Component id, matching the file name in `src/components/ui/`. */
	id: string;
	name: string;
	/** What the example demonstrates, or why it renders the way it does. */
	note?: string;
	children: ReactNode;
};

/**
 * One row of the component matrix: a titled, addressable box that hosts the
 * live example for a single migrated component.
 *
 * `data-showcase` is what the acceptance script looks for, so every migrated
 * component must be reachable through exactly one of these.
 */
export function ShowcaseCard({ id, name, note, children }: ShowcaseCardProps) {
	return (
		<section
			id={`showcase-${id}`}
			data-showcase={id}
			className="scroll-mt-20 rounded-xl border bg-card p-4 text-card-foreground"
		>
			<header className="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
				<h2 className="font-heading text-sm font-medium">{name}</h2>
				<code className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
					{id}.tsx
				</code>
				{note ? (
					<p className="w-full text-xs leading-relaxed text-muted-foreground">{note}</p>
				) : null}
			</header>
			<div className="flex flex-col gap-3">{children}</div>
		</section>
	);
}

/** Labels a single variation inside a card. */
export function Demo({ label, children }: { label?: string; children: ReactNode }) {
	return (
		<div className="flex flex-col gap-1.5">
			{label ? <span className="text-[11px] text-muted-foreground">{label}</span> : null}
			{children}
		</div>
	);
}
