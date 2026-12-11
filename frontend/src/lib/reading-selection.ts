import type { ResourceTextParagraph } from '@/domain/learning';

/**
 * Attribution of a DOM selection inside one rendered reading unit.
 *
 * A unit may render several server paragraphs together (fenced code blocks,
 * loose lists, hard-cut continuations). The selected text alone cannot tell
 * which server paragraph the learner actually pointed at: repeated text is
 * common, and a cross-paragraph selection can spell another paragraph's text.
 * Attribution therefore derives from DOM positions against a verified scale:
 * either one element per paragraph (lists), the verbatim code text split at
 * known offsets, or the exact rendered text of a hard-cut paragraph. When the
 * structure does not verify, the selection is refused instead of guessed.
 */
export type SelectionAttribution =
	| { paragraphId: string }
	| { reason: 'cross_paragraph' | 'unverifiable' };

interface Segment {
	paragraphId: string;
	start: number;
	end: number;
}

interface Scale {
	text: string;
	segments: Segment[];
}

const FENCE_OPEN = /^ {0,3}(?:`{3,}|~{3,})[^\n]*(?:\n|$)/;
const FENCE_CLOSE_LINE = /^ {0,3}(?:`{3,}|~{3,})\s*$/;
const LIST_ITEM = /^ {0,3}(?:[-+*]|\d{1,9}[.)])\s+/;

function buildScale(
	paragraphs: ResourceTextParagraph[],
	contents: string[],
	paragraphSeparator: string,
): Scale {
	let text = '';
	const segments: Segment[] = [];
	paragraphs.forEach((paragraph, index) => {
		if (index > 0 && paragraphs[index - 1].continues !== true) {
			text += paragraphSeparator;
		}
		const start = text.length;
		text += contents[index];
		segments.push({ paragraphId: paragraph.paragraphId, start, end: text.length });
	});
	return { text, segments };
}

/** Character offset from `root` to a range boundary, or null when outside. */
function offsetAt(root: Node, container: Node, offset: number): number | null {
	if (!root.contains(container)) return null;
	const probe = document.createRange();
	try {
		probe.setStart(root, 0);
		probe.setEnd(container, offset);
	} catch {
		return null;
	}
	return probe.toString().length;
}

function locate(offset: number, segments: Segment[]): Segment | null {
	for (const segment of segments) {
		if (offset >= segment.start && offset < segment.end) return segment;
	}
	const last = segments[segments.length - 1];
	return last && offset === last.end ? last : null;
}

function mapRange(
	root: Node,
	range: Range,
	scale: Scale,
	outsideReason: 'cross_paragraph' | 'unverifiable',
): SelectionAttribution {
	const start = offsetAt(root, range.startContainer, range.startOffset);
	const end = offsetAt(root, range.endContainer, range.endOffset);
	if (start === null || end === null) return { reason: outsideReason };
	if (end <= start) return { reason: 'unverifiable' };
	const segment = locate(start, scale.segments);
	if (!segment) return { reason: 'unverifiable' };
	return end <= segment.end
		? { paragraphId: segment.paragraphId }
		: { reason: 'cross_paragraph' };
}

function stripOpeningFence(text: string): string {
	const match = FENCE_OPEN.exec(text);
	return match ? text.slice(match[0].length) : text;
}

function stripClosingFence(text: string): string {
	const lines = text.split('\n');
	if (lines.length > 0 && FENCE_CLOSE_LINE.test(lines[lines.length - 1])) {
		lines.pop();
		return lines.join('\n');
	}
	return text;
}

/** Code body of each server chunk, with the unit's opening/closing fence removed. */
function codeContents(paragraphs: ResourceTextParagraph[]): string[] {
	const contents = paragraphs.map((paragraph) => paragraph.text);
	contents[0] = stripOpeningFence(contents[0]);
	contents[contents.length - 1] = stripClosingFence(contents[contents.length - 1]);
	return contents;
}

function attributeCode(
	code: Element,
	range: Range,
	paragraphs: ResourceTextParagraph[],
): SelectionAttribution {
	// Streamdown drops empty code lines, so chunks separated by a blank line are
	// adjacent with a single newline; hard-cut chunks keep their exact join.
	const scale = buildScale(paragraphs, codeContents(paragraphs), '\n');
	const expected = scale.text.replace(/\n+$/, '');
	const rendered = (code.textContent ?? '').replace(/\n+$/, '');
	if (rendered !== expected) return { reason: 'unverifiable' };
	// A boundary outside the code body (for example selecting the whole unit)
	// includes more than one server paragraph.
	return mapRange(code, range, scale, 'cross_paragraph');
}

function directItemIndex(list: Element, node: Node): number | null {
	const element =
		node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
	const item = element?.closest('li');
	if (!item || item.parentElement !== list) return null;
	const index = Array.prototype.indexOf.call(list.children, item);
	return index >= 0 ? index : null;
}

/** A paragraph proves one top-level list item only if it has no later marker line. */
function isSingleListItem(paragraph: ResourceTextParagraph): boolean {
	const lines = paragraph.text.split('\n');
	if (!LIST_ITEM.test(lines[0] ?? '')) return false;
	return !lines.slice(1).some((line) => LIST_ITEM.test(line));
}

function topLevelLists(unit: Element): Element[] {
	return Array.from(unit.querySelectorAll('ul, ol')).filter(
		(element) => !element.parentElement?.closest('ul, ol'),
	);
}

function attributeList(
	unit: Element,
	range: Range,
	paragraphs: ResourceTextParagraph[],
): SelectionAttribution {
	// One rendered list with exactly one direct item per paragraph is the only
	// structure that proves the element-to-paragraph mapping. Multiple lists
	// (mixed bullet/ordered), multi-item paragraphs and nested lists are refused
	// rather than inferred from counts.
	const lists = topLevelLists(unit);
	if (lists.length !== 1) return { reason: 'unverifiable' };
	const list = lists[0];
	if (list.children.length !== paragraphs.length) return { reason: 'unverifiable' };
	if (!Array.from(list.children).every((child) => child.tagName === 'LI')) {
		return { reason: 'unverifiable' };
	}
	if (!paragraphs.every(isSingleListItem)) return { reason: 'unverifiable' };
	const start = directItemIndex(list, range.startContainer);
	const end = directItemIndex(list, range.endContainer);
	if (start === null || end === null) return { reason: 'unverifiable' };
	return start === end
		? { paragraphId: paragraphs[start].paragraphId }
		: { reason: 'cross_paragraph' };
}

function attributeText(
	unit: Element,
	range: Range,
	paragraphs: ResourceTextParagraph[],
): SelectionAttribution {
	const scale = buildScale(
		paragraphs,
		paragraphs.map((paragraph) => paragraph.text),
		'\n\n',
	);
	// Hard-cut prose renders verbatim; any removed Markdown syntax would make
	// source offsets unreliable, so refuse instead of guessing.
	if ((unit.textContent ?? '') !== scale.text) return { reason: 'unverifiable' };
	return mapRange(unit, range, scale, 'unverifiable');
}

export function attributeSelection(
	unit: Element,
	range: Range,
	paragraphs: ResourceTextParagraph[],
): SelectionAttribution {
	if (paragraphs.length === 0) return { reason: 'unverifiable' };
	if (paragraphs.length === 1) return { paragraphId: paragraphs[0].paragraphId };

	const code = unit.querySelector('pre code');
	if (code && FENCE_OPEN.test(paragraphs[0].text)) {
		return attributeCode(code, range, paragraphs);
	}
	if (topLevelLists(unit).length > 0) {
		return attributeList(unit, range, paragraphs);
	}
	return attributeText(unit, range, paragraphs);
}
