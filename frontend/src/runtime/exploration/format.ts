/**
 * 展示格式化：精度、单位、布尔文案与缺失值。
 *
 * 契约要求：不用 locale 千分位、运行时数值不因显示而改变。
 */

import type { EvaluationValue } from './evaluator';

export function decimalsForStep(step: number | undefined): number {
	if (step === undefined || !Number.isFinite(step) || step <= 0) return 2;
	const text = step.toString();
	const exponent = text.indexOf('e-');
	if (exponent >= 0) return Math.min(6, Number(text.slice(exponent + 2)) || 0);
	const dot = text.indexOf('.');
	if (dot < 0) return 0;
	return Math.min(6, text.length - dot - 1);
}

export function formatDisplayValue(
	value: EvaluationValue | undefined,
	precision: number,
	unit = '',
): string {
	if (value === undefined) return '—';
	if (typeof value === 'boolean') return value ? '是' : '否';
	if (typeof value === 'string') return unit === '' ? value : `${value} ${unit}`;
	const digits = Math.max(0, Math.min(12, Math.trunc(precision)));
	let text = value.toFixed(digits);
	if (Number(text) === 0) text = text.replace(/^-/, '');
	return unit === '' ? text : `${text} ${unit}`;
}
