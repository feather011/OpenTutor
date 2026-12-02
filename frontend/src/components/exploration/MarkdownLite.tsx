/**
 * Markdown-lite：只支持契约允许的极小子集。
 *
 * 段落、`**bold**`、`*italic*`、`-` 列表、行内 `code`。
 * 链接、图片、标题、表格、HTML、CSS 与脚本不会被解释，按纯文本显示；
 * 不使用 dangerouslySetInnerHTML，也不引入完整 Markdown/Mermaid 管线。
 */

import { Fragment, type ReactNode } from 'react';

type Block = { kind: 'paragraph'; text: string } | { kind: 'list'; items: string[] };

function blocksOf(text: string): Block[] {
	const lines = text.replaceAll('\r\n', '\n').split('\n');
	const blocks: Block[] = [];
	let paragraph: string[] = [];
	let list: string[] = [];

	const flushParagraph = () => {
		if (paragraph.length > 0) {
			blocks.push({ kind: 'paragraph', text: paragraph.join(' ').trim() });
			paragraph = [];
		}
	};
	const flushList = () => {
		if (list.length > 0) {
			blocks.push({ kind: 'list', items: list });
			list = [];
		}
	};

	for (const line of lines) {
		if (line.trim() === '') {
			flushParagraph();
			flushList();
			continue;
		}
		if (line.startsWith('- ')) {
			flushParagraph();
			list.push(line.slice(2));
			continue;
		}
		flushList();
		paragraph.push(line);
	}
	flushParagraph();
	flushList();
	return blocks;
}

function inline(text: string): ReactNode[] {
	const nodes: ReactNode[] = [];
	let index = 0;
	let key = 0;
	const push = (node: ReactNode) => {
		nodes.push(<Fragment key={key++}>{node}</Fragment>);
	};
	while (index < text.length) {
		if (text.startsWith('**', index)) {
			const end = text.indexOf('**', index + 2);
			if (end > index + 2) {
				push(<strong>{text.slice(index + 2, end)}</strong>);
				index = end + 2;
				continue;
			}
		}
		if (text[index] === '`') {
			const end = text.indexOf('`', index + 1);
			if (end > index + 1) {
				push(<code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">{text.slice(index + 1, end)}</code>);
				index = end + 1;
				continue;
			}
		}
		if (text[index] === '*') {
			const end = text.indexOf('*', index + 1);
			if (end > index + 1 && !text.startsWith('**', end)) {
				push(<em>{text.slice(index + 1, end)}</em>);
				index = end + 1;
				continue;
			}
		}
		const next = text.slice(index).search(/(\*\*|`|\*)/);
		if (next < 0) {
			push(text.slice(index));
			break;
		}
		if (next === 0) {
			push(text[index]);
			index += 1;
		} else {
			push(text.slice(index, index + next));
			index += next;
		}
	}
	return nodes;
}

export function MarkdownLite({ text }: { text: string }) {
	const blocks = blocksOf(text);
	if (blocks.length === 0) return null;
	return (
		<div className="space-y-2 text-sm leading-relaxed">
			{blocks.map((block, blockIndex) =>
				block.kind === 'list' ? (
					<ul key={blockIndex} className="list-disc space-y-1 pl-5">
						{block.items.map((item, itemIndex) => (
							<li key={itemIndex}>{inline(item)}</li>
						))}
					</ul>
				) : (
					<p key={blockIndex}>{inline(block.text)}</p>
				),
			)}
		</div>
	);
}
