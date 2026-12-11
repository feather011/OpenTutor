import type { ResourceTextParagraph } from '@/domain/learning';

/**
 * Group server paragraphs for Markdown display only.
 *
 * The server's paragraph ids and text remain authoritative for citations. A
 * fenced code block (or a loose list) may span several server paragraphs because
 * the server splits on blank lines; those paragraphs are rendered together so
 * Markdown sees the complete construct. The unit keeps every original paragraph
 * so selection and citation scroll can still map back to a stable id.
 */
export interface ReadingUnit {
	paragraphs: ResourceTextParagraph[];
	markdown: string;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const LIST_ITEM = /^ {0,3}(?:[-+*]|\d{1,9}[.)])\s+/;
/**
 * Mirrors `MAX_PARAGRAPH_CHARS` in `backend/app/domain/resource_text.py`. The
 * server cuts any longer paragraph into exactly this many characters, so such a
 * chunk must be concatenated with its continuation instead of a blank line.
 */
const PARAGRAPH_CHAR_LIMIT = 2000;

function joinGroupText(group: ResourceTextParagraph[]): string {
	return group
		.map((paragraph, position) => {
			if (position === 0) return paragraph.text;
			const previous = group[position - 1];
			return `${previous.text.length === PARAGRAPH_CHAR_LIMIT ? '' : '\n\n'}${paragraph.text}`;
		})
		.join('');
}

function fenceOpenAfter(text: string, open: boolean): boolean {
	for (const line of text.split('\n')) {
		if (FENCE.test(line)) {
			open = !open;
		}
	}
	return open;
}

function isListItem(text: string): boolean {
	const first = text.split('\n').find((line) => line.trim().length > 0) ?? '';
	return LIST_ITEM.test(first);
}

const LINK = /(!?)\[([^\]]*)\]\(([^()\s]*)(?:\s+"[^"]*")?\)/g;

/** Absolute web targets are safe to keep; everything else is relative to the source document. */
function isAbsoluteResourceUrl(url: string): boolean {
	return url.startsWith('#') || /^(https?:|mailto:|tel:)/i.test(url);
}

function stripRelativeLinks(line: string): string {
	let current = line;
	// Run twice so a link wrapping a relative image (`[![alt](a.png)](doc.md)`) unwraps fully.
	for (let pass = 0; pass < 2; pass += 1) {
		const next = current.replace(LINK, (match, _bang, text: string, url: string) =>
			isAbsoluteResourceUrl(url) ? match : text,
		);
		if (next === current) break;
		current = next;
	}
	return current;
}

/**
 * Resource links point at files next to the original document, so they cannot be
 * resolved on the OpenTutor origin. Display keeps their text (and image alt), but
 * drops the target instead of leaving Streamdown's "blocked" placeholder.
 * Only handles inline Markdown links; reference-style definitions are left as-is.
 */
export function stripRelativeResourceLinks(markdown: string): string {
	let inFence = false;
	return markdown
		.split('\n')
		.map((line) => {
			if (FENCE.test(line)) {
				inFence = !inFence;
				return line;
			}
			if (inFence) return line;
			return line
				.split(/(`[^`]*`)/)
				.map((segment, index) => (index % 2 === 1 ? segment : stripRelativeLinks(segment)))
				.join('');
		})
		.join('\n');
}

export function buildReadingUnits(paragraphs: ResourceTextParagraph[]): ReadingUnit[] {
	const units: ReadingUnit[] = [];
	let index = 0;
	while (index < paragraphs.length) {
		const first = paragraphs[index];
		let end = index + 1;
		if (fenceOpenAfter(first.text, false)) {
			let open = true;
			while (end < paragraphs.length && open) {
				open = fenceOpenAfter(paragraphs[end].text, open);
				end += 1;
			}
		} else {
			if (isListItem(first.text)) {
				while (end < paragraphs.length && isListItem(paragraphs[end].text)) end += 1;
			}
			// A chunk at the character limit was hard-cut by the server; its
			// continuation belongs to the same paragraph.
			while (end < paragraphs.length && paragraphs[end - 1].text.length === PARAGRAPH_CHAR_LIMIT) {
				end += 1;
			}
		}
		const group = paragraphs.slice(index, end);
		units.push({
			paragraphs: group,
			markdown: stripRelativeResourceLinks(joinGroupText(group)),
		});
		index = end;
	}
	return units;
}

/** Plain text approximation used only to map a selection inside a grouped unit. */
export function normalizeMarkdownText(text: string): string {
	return text
		.split('\n')
		.filter((line) => !FENCE.test(line))
		.map((line) =>
			line
				.replace(/^ {0,3}(?:#{1,6}|>|[-+*]|\d{1,9}[.)])\s+/, '')
				.replace(/^\s*\|?[\s:|-]+\|?\s*$/, ''),
		)
		.join('\n')
		.replace(/!\[([^\]]*)]\([^)]*\)/g, '$1')
		.replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
		.replace(/[*_~`]/g, '')
		.replace(/<[^>]+>/g, '')
		.replace(/\s+/g, ' ')
		.trim();
}

export function paragraphIdForSelection(
	unit: ReadingUnit,
	selectedText: string,
): string | null {
	if (unit.paragraphs.length === 1) {
		return unit.paragraphs[0].paragraphId;
	}
	const selected = normalizeMarkdownText(selectedText);
	if (!selected) return null;
	const matches = unit.paragraphs.filter((paragraph) =>
		normalizeMarkdownText(paragraph.text).includes(selected),
	);
	return matches.length === 1 ? matches[0].paragraphId : null;
}
