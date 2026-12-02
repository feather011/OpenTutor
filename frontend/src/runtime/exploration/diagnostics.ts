/**
 * 探索文档的稳定诊断码与 JSON Pointer。
 *
 * 与 Python 校验器共享同一组 `code`/`path`，并按 `path`、`code`、`message` 排序。
 * `message` 只为人读，不是跨端契约。
 */

export type DiagnosticDetails = Readonly<Record<string, unknown>>;

export interface Diagnostic {
	readonly code: string;
	readonly path: string;
	readonly message: string;
	readonly details?: DiagnosticDetails;
}

function escapeToken(token: string | number): string {
	return String(token).replaceAll('~', '~0').replaceAll('/', '~1');
}

export function jsonPointer(parts: readonly (string | number)[]): string {
	if (parts.length === 0) return '';
	return parts.map((part) => `/${escapeToken(part)}`).join('');
}

export function sortDiagnostics(items: readonly Diagnostic[]): Diagnostic[] {
	const unique = new Map<string, Diagnostic>();
	for (const item of items) {
		const key = `${item.path}\u0000${item.code}\u0000${item.message}`;
		if (!unique.has(key)) unique.set(key, item);
	}
	return [...unique.values()].sort((left, right) => {
		if (left.path !== right.path) return left.path < right.path ? -1 : 1;
		if (left.code !== right.code) return left.code < right.code ? -1 : 1;
		if (left.message !== right.message) return left.message < right.message ? -1 : 1;
		return 0;
	});
}
