/**
 * AST 函数白名单与遍历辅助。
 *
 * `FUNCTION_ARITIES` 只描述允许的函数与 arity；求值语义在各端实现。
 * `expressionChildren` 统一 AST 子节点遍历，避免校验器/求值器各写一份。
 */

export const FUNCTION_ARITIES: Readonly<Record<string, readonly [number, number]>> = {
	abs: [1, 1],
	sqrt: [1, 1],
	exp: [1, 1],
	ln: [1, 1],
	log10: [1, 1],
	sin: [1, 1],
	cos: [1, 1],
	tan: [1, 1],
	min: [2, 8],
	max: [2, 8],
	clamp: [3, 3],
};

const CHILD_KEYS = ['operand', 'left', 'right', 'condition', 'then', 'else'] as const;

export function expressionChildren(node: Record<string, unknown>): unknown[] {
	const children: unknown[] = [];
	for (const key of CHILD_KEYS) {
		const child = node[key];
		if (child !== null && typeof child === 'object' && !Array.isArray(child)) {
			children.push(child);
		}
	}
	const args = node.args;
	if (Array.isArray(args)) {
		for (const argument of args) {
			if (argument !== null && typeof argument === 'object' && !Array.isArray(argument)) {
				children.push(argument);
			}
		}
	}
	return children;
}
