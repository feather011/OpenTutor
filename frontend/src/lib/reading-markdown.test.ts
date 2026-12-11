import { describe, expect, it } from 'vitest';

import type { ResourceTextParagraph } from '@/domain/learning';
import {
	buildReadingUnits,
	normalizeMarkdownText,
	paragraphIdForSelection,
	stripRelativeResourceLinks,
} from '@/lib/reading-markdown';

function paragraph(paragraphId: string, text: string): ResourceTextParagraph {
	return { paragraphId, text };
}

describe('reading markdown units', () => {
	it('groups a fenced code block split by blank server paragraphs', () => {
		const units = buildReadingUnits([
			paragraph('p0', '```js\nconst a = 1;'),
			paragraph('p1', 'const b = 2;\n```'),
			paragraph('p2', '# 标题'),
		]);
		expect(units).toHaveLength(2);
		expect(units[0].paragraphs.map((item) => item.paragraphId)).toEqual(['p0', 'p1']);
		expect(units[0].markdown).toContain('const a = 1;');
		expect(units[0].markdown).toContain('const b = 2;');
		expect(units[0].markdown).toContain('\n\n');
		expect(units[1].paragraphs[0].paragraphId).toBe('p2');
	});

	it('keeps a code block closed in one server paragraph as a single unit', () => {
		const units = buildReadingUnits([
			paragraph('p0', '```js\nconst a = 1;\n```'),
			paragraph('p1', '正文'),
		]);
		expect(units).toHaveLength(2);
		expect(units[0].paragraphs).toHaveLength(1);
	});

	it('groups loose list items but not unrelated prose', () => {
		const units = buildReadingUnits([
			paragraph('p0', '- 条目一'),
			paragraph('p1', '- 条目二'),
			paragraph('p2', '普通段落'),
		]);
		expect(units).toHaveLength(2);
		expect(units[0].paragraphs.map((item) => item.paragraphId)).toEqual(['p0', 'p1']);
		expect(units[0].markdown).toContain('- 条目一');
		expect(units[0].markdown).toContain('- 条目二');
		expect(units[1].paragraphs[0].paragraphId).toBe('p2');
	});

	it('maps a selection inside a grouped unit to one server paragraph', () => {
		const units = buildReadingUnits([
			paragraph('p0', '```js\nconst a = 1;'),
			paragraph('p1', 'const b = 2;\n```'),
		]);
		const unit = units[0];
		expect(paragraphIdForSelection(unit, 'const b = 2;')).toBe('p1');
		expect(paragraphIdForSelection(unit, 'const a = 1;\n\nconst b = 2;')).toBeNull();
	});

	it('keeps every paragraph when a single list item is followed by other content', () => {
		const units = buildReadingUnits([
			paragraph('p0', '- 唯一条目'),
			paragraph('p1', '| 列 A | 列 B |\n| --- | --- |\n| 值 1 | 值 2 |'),
		]);
		expect(units.map((unit) => unit.paragraphs.map((item) => item.paragraphId))).toEqual([
			['p0'],
			['p1'],
		]);
		expect(units[1].markdown).toContain('| 值 1 | 值 2 |');
	});

	it('rejoins a paragraph the server hard-cut at its character limit', () => {
		const text = `${'a'.repeat(2000)}${'b'.repeat(20)}`;
		const units = buildReadingUnits([
			paragraph('p0', text.slice(0, 2000)),
			paragraph('p1', text.slice(2000)),
		]);
		expect(units).toHaveLength(1);
		expect(units[0].paragraphs.map((item) => item.paragraphId)).toEqual(['p0', 'p1']);
		expect(units[0].markdown).toBe(text);
	});

	it('rejoins a hard-cut chunk inside a fenced code block without a blank line', () => {
		const first = `\`\`\`text\n${'x'.repeat(1992)}`;
		const second = `${'y'.repeat(10)}\n\`\`\``;
		expect(first).toHaveLength(2000);
		const units = buildReadingUnits([paragraph('p0', first), paragraph('p1', second)]);
		expect(units).toHaveLength(1);
		expect(units[0].markdown).toBe(`${first}${second}`);
	});

	it('drops targets of document-relative links but keeps their text', () => {
		expect(stripRelativeResourceLinks('[相对](guide.md) 与 [远程](https://example.com)。')).toBe(
			'相对 与 [远程](https://example.com)。',
		);
		expect(stripRelativeResourceLinks('[锚点](#section) 和 [邮件](mailto:a@b.c)')).toBe(
			'[锚点](#section) 和 [邮件](mailto:a@b.c)',
		);
		expect(stripRelativeResourceLinks('![图](img/a.png) 与 ![远](https://e.com/a.png)')).toBe(
			'图 与 ![远](https://e.com/a.png)',
		);
	});

	it('leaves code spans and fenced code blocks untouched', () => {
		const text = ['链接 `[x](a.md)` 保留写法', '```', '[y](b.md)', '```'].join('\n');
		expect(stripRelativeResourceLinks(text)).toBe(text);
	});

	it('normalizes markdown syntax for selection matching', () => {
		expect(normalizeMarkdownText('## 标题\n\n- **重点** [链接](x.md)')).toBe('标题 重点 链接');
	});
});
