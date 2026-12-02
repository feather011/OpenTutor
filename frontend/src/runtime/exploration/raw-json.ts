/**
 * 严格原始 JSON 解析边界。
 *
 * 使用成熟的 `jsonc-parser` AST：关闭注释与尾随逗号，遍历对象属性节点拒绝重复键。
 * 解析错误路径固定为 `""`；重复键通过 `details.key` 暴露。
 */

import {
	getNodeValue,
	parseTree,
	printParseErrorCode,
	type Node,
	type ParseError,
} from 'jsonc-parser';

import type { Diagnostic } from './diagnostics';

const MAX_NESTING_DEPTH = 64;

export type RawJsonResult =
	| { readonly ok: true; readonly value: unknown }
	| { readonly ok: false; readonly diagnostic: Diagnostic };

function findDuplicate(node: Node): string | null {
	if (node.type === 'object') {
		const seen = new Set<string>();
		for (const property of node.children ?? []) {
			if (property.type !== 'property') continue;
			const [keyNode, valueNode] = property.children ?? [];
			if (keyNode === undefined) continue;
			const key = String(keyNode.value ?? '');
			if (seen.has(key)) return key;
			seen.add(key);
			if (valueNode !== undefined) {
				const nested = findDuplicate(valueNode);
				if (nested !== null) return nested;
			}
		}
		return null;
	}
	if (node.type === 'array') {
		for (const child of node.children ?? []) {
			const nested = findDuplicate(child);
			if (nested !== null) return nested;
		}
	}
	return null;
}

function tooDeep(value: unknown): boolean {
	const stack: Array<{ value: unknown; depth: number }> = [{ value, depth: 1 }];
	while (stack.length > 0) {
		const current = stack.pop();
		if (current === undefined) break;
		if (current.depth > MAX_NESTING_DEPTH) return true;
		if (Array.isArray(current.value)) {
			for (const child of current.value) {
				stack.push({ value: child, depth: current.depth + 1 });
			}
		} else if (current.value !== null && typeof current.value === 'object') {
			for (const child of Object.values(current.value as Record<string, unknown>)) {
				stack.push({ value: child, depth: current.depth + 1 });
			}
		}
	}
	return false;
}

export function parseRawJson(text: string): RawJsonResult {
	const errors: ParseError[] = [];
	const tree = parseTree(text, errors, {
		allowTrailingComma: false,
		disallowComments: true,
	});
	if (tree === undefined || errors.length > 0) {
		const first = errors[0];
		return {
			ok: false,
			diagnostic: {
				code: 'invalid_json',
				path: '',
				message: first === undefined ? '不是合法 JSON' : printParseErrorCode(first.error),
			},
		};
	}
	const duplicate = findDuplicate(tree);
	if (duplicate !== null) {
		return {
			ok: false,
			diagnostic: {
				code: 'duplicate_key',
				path: '',
				message: `重复的对象键：${duplicate}`,
				details: { key: duplicate },
			},
		};
	}
	const value = getNodeValue(tree) as unknown;
	if (tooDeep(value)) {
		return {
			ok: false,
			diagnostic: {
				code: 'limit_exceeded',
				path: '',
				message: `JSON 嵌套深度超过 ${MAX_NESTING_DEPTH}`,
			},
		};
	}
	return { ok: true, value };
}
