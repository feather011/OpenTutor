// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import type { ResourceTextParagraph } from '@/domain/learning';
import { attributeSelection } from '@/lib/reading-selection';

function paragraph(
	paragraphId: string,
	text: string,
	continues = false,
): ResourceTextParagraph {
	return { paragraphId, text, continues };
}

function unit(html: string): HTMLElement {
	const element = document.createElement('div');
	element.innerHTML = html;
	return element;
}

function rangeOnText(node: Node, start: number, end: number): Range {
	const range = document.createRange();
	range.setStart(node.firstChild as Node, start);
	range.setEnd(node.firstChild as Node, end);
	return range;
}

describe('reading selection attribution', () => {
	it('returns the only paragraph of a single-segment unit', () => {
		const element = unit('<p>same same</p>');
		const result = attributeSelection(
			element,
			rangeOnText(element.firstElementChild as Node, 5, 9),
			[paragraph('p0', 'same same')],
		);
		expect(result).toEqual({ paragraphId: 'p0' });
	});

	it('refuses a cross-paragraph code selection whose text matches another paragraph', () => {
		const element = unit('<pre><code>alpha\nbeta\nalpha beta</code></pre>');
		const code = element.querySelector('code') as Node;
		const range = rangeOnText(code, 0, 'alpha\nbeta'.length);
		const result = attributeSelection(element, range, [
			paragraph('p0', '```\nalpha'),
			paragraph('p1', 'beta'),
			paragraph('p2', 'alpha beta\n```'),
		]);
		expect(result).toEqual({ reason: 'cross_paragraph' });
	});

	it('maps repeated code lines to their actual segment', () => {
		const element = unit('<pre><code>dup\ndup</code></pre>');
		const code = element.querySelector('code') as Node;
		const paragraphs = [paragraph('p0', '```\ndup'), paragraph('p1', 'dup\n```')];
		expect(attributeSelection(element, rangeOnText(code, 0, 3), paragraphs)).toEqual({
			paragraphId: 'p0',
		});
		expect(attributeSelection(element, rangeOnText(code, 4, 7), paragraphs)).toEqual({
			paragraphId: 'p1',
		});
	});

	it('refuses a code selection that crosses the chunk boundary', () => {
		const element = unit('<pre><code>ab\ncd</code></pre>');
		const code = element.querySelector('code') as Node;
		const result = attributeSelection(element, rangeOnText(code, 1, 4), [
			paragraph('p0', '```\nab'),
			paragraph('p1', 'cd\n```'),
		]);
		expect(result).toEqual({ reason: 'cross_paragraph' });
	});

	it('maps hard-cut prose offsets and refuses the cut itself', () => {
		const first = 'a'.repeat(2000);
		const second = 'BCDE';
		const element = unit(`<p>${first}${second}</p>`);
		const text = element.firstElementChild as Node;
		const paragraphs = [paragraph('p0', first, true), paragraph('p1', second)];
		expect(attributeSelection(element, rangeOnText(text, 2000, 2004), paragraphs)).toEqual({
			paragraphId: 'p1',
		});
		expect(attributeSelection(element, rangeOnText(text, 1998, 2002), paragraphs)).toEqual({
			reason: 'cross_paragraph',
		});
	});

	it('refuses when the rendered text does not equal the server chunks', () => {
		const element = unit('<p>bold</p>');
		const result = attributeSelection(
			element,
			rangeOnText(element.firstElementChild as Node, 0, 4),
			[paragraph('p0', '**bold**', true), paragraph('p1', 'tail')],
		);
		expect(result).toEqual({ reason: 'unverifiable' });
	});

	it('maps list items by element position, not by text', () => {
		const element = unit('<ul><li>alpha</li><li>beta</li></ul>');
		const items = element.querySelectorAll('li');
		const paragraphs = [paragraph('p0', '- alpha'), paragraph('p1', '- beta')];
		const same = document.createRange();
		same.setStart(items[1].firstChild as Node, 0);
		same.setEnd(items[1].firstChild as Node, 4);
		expect(attributeSelection(element, same, paragraphs)).toEqual({ paragraphId: 'p1' });

		const across = document.createRange();
		across.setStart(items[0].firstChild as Node, 0);
		across.setEnd(items[1].firstChild as Node, 4);
		expect(attributeSelection(element, across, paragraphs)).toEqual({
			reason: 'cross_paragraph',
		});
	});

	it('maps repeated list item text by element index', () => {
		const element = unit('<ul><li>dup</li><li>dup</li></ul>');
		const items = element.querySelectorAll('li');
		const paragraphs = [paragraph('p0', '- dup'), paragraph('p1', '- dup')];
		const first = document.createRange();
		first.setStart(items[0].firstChild as Node, 0);
		first.setEnd(items[0].firstChild as Node, 3);
		expect(attributeSelection(element, first, paragraphs)).toEqual({ paragraphId: 'p0' });
		const second = document.createRange();
		second.setStart(items[1].firstChild as Node, 0);
		second.setEnd(items[1].firstChild as Node, 3);
		expect(attributeSelection(element, second, paragraphs)).toEqual({ paragraphId: 'p1' });
	});

	it('refuses a paragraph that contributes more than one list item', () => {
		const element = unit('<ul><li>alpha</li><li>beta</li><li>gamma</li></ul>');
		const items = element.querySelectorAll('li');
		const result = attributeSelection(element, rangeOnText(items[1] as Node, 0, 4), [
			paragraph('p0', '- alpha\n- beta'),
			paragraph('p1', '- gamma'),
		]);
		expect(result).toEqual({ reason: 'unverifiable' });
	});

	it('refuses adjacent lists with different types', () => {
		const element = unit(
			'<ul><li>alpha</li><li>beta</li></ul><ol><li>gamma</li></ol>',
		);
		const items = element.querySelectorAll('li');
		const result = attributeSelection(element, rangeOnText(items[1] as Node, 0, 4), [
			paragraph('p0', '- alpha\n- beta'),
			paragraph('p1', '1. gamma'),
		]);
		expect(result).toEqual({ reason: 'unverifiable' });
	});

	it('refuses nested list items', () => {
		const element = unit('<ul><li>alpha<ul><li>beta</li></ul></li></ul>');
		const items = element.querySelectorAll('li');
		const result = attributeSelection(element, rangeOnText(items[1] as Node, 0, 4), [
			paragraph('p0', '- alpha\n  - beta'),
			paragraph('p1', '- gamma'),
		]);
		expect(result).toEqual({ reason: 'unverifiable' });
	});

	it('refuses a list whose element count does not match the paragraphs', () => {
		const element = unit('<ul><li>alpha beta</li></ul>');
		const items = element.querySelector('li');
		const result = attributeSelection(
			element,
			rangeOnText(items as Node, 0, 5),
			[paragraph('p0', '- alpha'), paragraph('p1', 'beta')],
		);
		expect(result).toEqual({ reason: 'unverifiable' });
	});


	it('keeps hard-cut code chunks verbatim and maps each side', () => {
		const element = unit('<pre><code>abcdef</code></pre>');
		const code = element.querySelector('code') as Node;
		const paragraphs = [paragraph('p0', '```\nabc', true), paragraph('p1', 'def\n```')];
		expect(attributeSelection(element, rangeOnText(code, 4, 6), paragraphs)).toEqual({
			paragraphId: 'p1',
		});
		expect(attributeSelection(element, rangeOnText(code, 2, 4), paragraphs)).toEqual({
			reason: 'cross_paragraph',
		});
	});

	it('refuses when code text does not match the chunk contents', () => {
		const element = unit('<pre><code>alpha</code></pre>');
		const code = element.querySelector('code') as Node;
		const result = attributeSelection(element, rangeOnText(code, 0, 5), [
			paragraph('p0', '```\nbeta'),
			paragraph('p1', 'gamma\n```'),
		]);
		expect(result).toEqual({ reason: 'unverifiable' });
	});
});
