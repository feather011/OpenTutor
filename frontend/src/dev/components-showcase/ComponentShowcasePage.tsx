import { MoonIcon, SunIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';


import { Button } from '@/components/ui/button';
import { Toaster } from '@/components/ui/sonner';
import { BasicsSection } from '@/dev/components-showcase/sections/basics';
import { DataSection } from '@/dev/components-showcase/sections/data';
import { FormsSection } from '@/dev/components-showcase/sections/forms';
import { InteractionSection } from '@/dev/components-showcase/sections/interaction';
import { LayoutSection } from '@/dev/components-showcase/sections/layout';
import { MarkdownSection } from '@/dev/components-showcase/sections/markdown';
import { MessageScrollerSection } from '@/dev/components-showcase/sections/message-scroller';

const SECTIONS = [
	{ id: 'basics', label: '基础' },
	{ id: 'forms', label: '表单' },
	{ id: 'interaction', label: '交互' },
	{ id: 'layout', label: '布局' },
	{ id: 'data', label: '数据展示' },
	{ id: 'markdown', label: 'Markdown' },
	{ id: 'message-scroller', label: '消息滚动' },
];

/**
 * Development-only component showcase.
 *
 * Every migrated component in `src/components/ui/` is rendered here with a
 * real example so the migration can be verified by looking at behaviour rather
 * than by proving that an import resolves. This module is only reachable when
 * `import.meta.env.DEV` is true — it is not part of the production routes.
 */
export function ComponentShowcasePage() {
	const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));

	const toggleTheme = () => {
		const next = !dark;
		setDark(next);
		document.documentElement.classList.toggle('dark', next);
	};

	return (
		<div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
			<header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b bg-background px-6 py-3">
				<div className="min-w-0 flex-1">
					<h1 className="font-heading text-base font-medium">组件展示 / Component Showcase</h1>
					<p className="text-xs text-muted-foreground">
						仅开发环境可访问 · 40 个迁移组件的真实渲染与交互验证
					</p>
				</div>
				<nav className="flex flex-wrap items-center gap-1">
					{SECTIONS.map((section) => (
						<Button key={section.id} variant="ghost" size="xs" asChild>
							<a href={`#section-${section.id}`}>{section.label}</a>
						</Button>
					))}
				</nav>
				<Button variant="outline" size="sm" onClick={toggleTheme} data-testid="theme-toggle">
					{dark ? <SunIcon /> : <MoonIcon />}
					{dark ? '切到浅色' : '切到深色'}
				</Button>
			</header>

			<main className="flex flex-col gap-8 px-6 py-6">
				<SectionAnchor id="basics" title="基础" count="button · badge · alert · button-group · kbd · separator · skeleton · spinner">
					<BasicsSection />
				</SectionAnchor>
				<SectionAnchor id="forms" title="表单" count="input · textarea · label · checkbox · switch · select · field · input-group · calendar">
					<FormsSection />
				</SectionAnchor>
				<SectionAnchor id="interaction" title="交互" count="dialog · sheet · drawer · popover · tooltip · dropdown-menu · collapsible · tabs · toggle · sonner">
					<InteractionSection />
				</SectionAnchor>
				<SectionAnchor id="layout" title="布局" count="card · item · empty · resizable · sidebar">
					<LayoutSection />
				</SectionAnchor>
				<SectionAnchor id="data" title="数据展示" count="table · avatar · progress · attachment · bubble · message · marker">
					<DataSection />
				</SectionAnchor>
				<SectionAnchor id="markdown" title="Markdown" count="components/markdown">
					<MarkdownSection />
				</SectionAnchor>
				<SectionAnchor id="message-scroller" title="消息滚动" count="message-scroller">
					<MessageScrollerSection />
				</SectionAnchor>
			</main>

			<Toaster />
		</div>
	);
}

function SectionAnchor({
	id,
	title,
	count,
	children,
}: {
	id: string;
	title: string;
	count: string;
	children: ReactNode;
}) {
	return (
		<section id={`section-${id}`} className="scroll-mt-24">
			<div className="mb-3 flex flex-wrap items-baseline gap-2">
				<h2 className="font-heading text-lg font-medium">{title}</h2>
				<span className="text-xs text-muted-foreground">{count}</span>
			</div>
			{children}
		</section>
	);
}
