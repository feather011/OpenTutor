/**
 * 默认值归一化（与 Python 端逐条一致）。
 *
 * JSON Schema 的 `default` 只是注释；只在键缺失时补默认值，绝不覆盖显式 `null`。
 */

type JsonObject = Record<string, unknown>;

function asObject(value: unknown): JsonObject | null {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
		? (value as JsonObject)
		: null;
}

function asArray(value: unknown): unknown[] | null {
	return Array.isArray(value) ? value : null;
}

function setDefault(container: JsonObject, key: string, value: unknown): void {
	if (!(key in container)) container[key] = structuredClone(value);
}

function normalizeComponent(component: JsonObject): void {
	setDefault(component, 'span', 1);
	const type = component.type;
	if (type === 'numeric_value') {
		setDefault(component, 'precision', 2);
		setDefault(component, 'unit', '');
	} else if (type === 'table') {
		for (const row of asArray(component.rows) ?? []) {
			const record = asObject(row);
			if (record !== null) setDefault(record, 'precision', 2);
		}
	} else if (type === 'line_chart' || type === 'scatter_plot') {
		setDefault(component, 'precision', 2);
		setDefault(component, 'xLabel', '');
		setDefault(component, 'yLabel', '');
		const axis = asObject(component.x);
		if (axis !== null && axis.kind === 'step') setDefault(axis, 'window', 100);
	} else if (type === 'bar_chart') {
		setDefault(component, 'precision', 2);
		setDefault(component, 'yLabel', '');
	}
}

export function normalizeDocument(document: JsonObject): JsonObject {
	const normalized = structuredClone(document);

	for (const key of ['parameters', 'derivedVariables', 'stateVariables']) {
		setDefault(normalized, key, []);
	}
	for (const variable of asArray(normalized.parameters) ?? []) {
		const record = asObject(variable);
		if (record !== null) setDefault(record, 'unit', '');
	}
	for (const key of ['derivedVariables', 'stateVariables']) {
		for (const variable of asArray(normalized[key]) ?? []) {
			const record = asObject(variable);
			if (record !== null) setDefault(record, 'unit', '');
		}
	}

	const metadata = asObject(normalized.metadata);
	if (metadata !== null) {
		setDefault(metadata, 'summary', '');
		setDefault(metadata, 'domain', 'general');
		setDefault(metadata, 'assumptions', []);
		setDefault(metadata, 'limitations', []);
		setDefault(metadata, 'sourceStatus', 'none');
		setDefault(metadata, 'sources', []);
	}

	for (const scene of asArray(normalized.scenes) ?? []) {
		const record = asObject(scene);
		if (record === null) continue;
		if (!('layout' in record)) record.layout = { type: 'stack' };
		const layout = asObject(record.layout);
		if (layout !== null && layout.type === 'grid') setDefault(layout, 'gap', 16);
		for (const component of asArray(record.components) ?? []) {
			const componentRecord = asObject(component);
			if (componentRecord !== null) normalizeComponent(componentRecord);
		}
	}

	if (!('simulation' in normalized)) {
		normalized.simulation = null;
	} else {
		const simulation = asObject(normalized.simulation);
		if (simulation !== null) setDefault(simulation, 'maxSteps', 1000);
	}

	return normalized;
}

export function normalizeV2Document(document: JsonObject): JsonObject {
	const normalized = normalizeDocument(document);
	setDefault(normalized, 'parameterPresets', []);
	for (const scene of asArray(normalized.scenes) ?? []) {
		const record = asObject(scene);
		if (record === null) continue;
		for (const component of asArray(record.components) ?? []) {
			const componentRecord = asObject(component);
			if (componentRecord === null) continue;
			const type = componentRecord.type;
			if (type === 'line_chart' || type === 'scatter_plot' || type === 'bar_chart') {
				setDefault(componentRecord, 'y', { domain: 'auto' });
			}
		}
	}
	return normalized;
}
