/**
 * 探索文档 v1：共享 golden vectors + 边界/安全用例。
 *
 * 期望值来自架构契约与 fixtures，不从实现反推。
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
	MAX_DOCUMENT_BYTES,
	SUPPORTED_ENGINE_VERSION,
	SUPPORTED_SCHEMA_VERSION,
	validateDocument,
	validateText,
	type Diagnostic,
} from './index';

import schemaCopy from './schema-v1.json';

const FIXTURE_ROOT = fileURLToPath(new URL('../../../../fixtures/exploration/', import.meta.url));
const GOLDEN = JSON.parse(readFileSync(`${FIXTURE_ROOT}golden-vectors.json`, 'utf8')) as Record<
	string,
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	any
>;

type JsonObject = Record<string, unknown>;

function split(pointer: string): string[] {
	return pointer.split('/').filter((part) => part.length > 0);
}

function apply(document: JsonObject, testCase: JsonObject): JsonObject {
	const result = structuredClone(document);
	for (const operation of (testCase.set as Array<{ path: string; value: unknown }>) ?? []) {
		const parts = split(operation.path);
		let parent: unknown = result;
		for (const token of parts.slice(0, -1)) {
			parent = Array.isArray(parent)
				? parent[Number(token)]
				: (parent as JsonObject)[token];
		}
		const last = parts[parts.length - 1];
		if (Array.isArray(parent)) {
			const index = Number(last);
			if (index === parent.length) parent.push(structuredClone(operation.value));
			else parent[index] = structuredClone(operation.value);
		} else {
			(parent as JsonObject)[last] = structuredClone(operation.value);
		}
	}
	for (const pointer of (testCase.remove as string[]) ?? []) {
		const parts = split(pointer);
		let parent: unknown = result;
		for (const token of parts.slice(0, -1)) {
			parent = Array.isArray(parent)
				? parent[Number(token)]
				: (parent as JsonObject)[token];
		}
		const last = parts[parts.length - 1];
		if (Array.isArray(parent)) parent.splice(Number(last), 1);
		else delete (parent as JsonObject)[last];
	}
	return result;
}

function codes(diagnostics: readonly Diagnostic[]): Array<[string, string]> {
	return diagnostics.map((item) => [item.code, item.path]);
}

describe('fixture and schema parity', () => {
	it('fixture versions match the runtime', () => {
		expect(GOLDEN.schemaVersion).toBe(SUPPORTED_SCHEMA_VERSION);
		expect(GOLDEN.engineVersion).toBe(SUPPORTED_ENGINE_VERSION);
	});

	it('bundled schema matches the review fixture', () => {
		const fixture = JSON.parse(readFileSync(`${FIXTURE_ROOT}schema/v1.json`, 'utf8'));
		expect(schemaCopy).toEqual(fixture);
	});
});

describe('reference documents', () => {
	it.each(GOLDEN.documents as Array<{ name: string; path: string }>)(
		'$name is valid',
		(testCase) => {
			const text = readFileSync(`${FIXTURE_ROOT}${testCase.path}`, 'utf8');
			const result = validateText(text);
			expect(result.diagnostics).toEqual([]);
			expect(result.document).not.toBeNull();
		},
	);
});

describe('default normalization', () => {
	it.each(GOLDEN.normalization as Array<{ name: string; input: JsonObject; expect: JsonObject }>)(
		'$name matches the contract',
		(testCase) => {
			const result = validateDocument(structuredClone(testCase.input));
			expect(result.diagnostics).toEqual([]);
			expect(result.document).toEqual(testCase.expect);
		},
	);
});

describe('invalid documents', () => {
	it.each(
		GOLDEN.invalidDocuments as Array<{
			name: string;
			errors: Array<{ code: string; path: string }>;
			set?: unknown;
			remove?: unknown;
		}>,
	)('$name', (testCase) => {
		const document = apply(GOLDEN.invalidBase as JsonObject, testCase as JsonObject);
		const result = validateDocument(document);
		expect(codes(result.diagnostics)).toEqual(
			testCase.errors.map((error) => [error.code, error.path]),
		);
	});
});

describe('raw JSON boundary', () => {
	it.each(
		GOLDEN.rawJson as Array<{
			name: string;
			text: string;
			errors: Array<{ code: string; path: string; details?: unknown }>;
		}>,
	)('$name', (testCase) => {
		const result = validateText(testCase.text);
		expect(codes(result.diagnostics)).toEqual(
			testCase.errors.map((error) => [error.code, error.path]),
		);
		const details = testCase.errors[0]?.details;
		if (details !== undefined) expect(result.diagnostics[0]?.details).toEqual(details);
	});

	it('rejects a duplicate nested key', () => {
		const result = validateText('{"metadata":{"title":"a","title":"b"}}');
		expect(codes(result.diagnostics)).toEqual([['duplicate_key', '']]);
		expect(result.diagnostics[0]?.details).toEqual({ key: 'title' });
	});
});

describe('diagnostic ordering', () => {
	it('sorts by path then code', () => {
		const testCase = GOLDEN.diagnostics[0] as JsonObject;
		const document = apply(GOLDEN.invalidBase as JsonObject, testCase);
		const result = validateDocument(document);
		expect(result.diagnostics.map((item) => item.path)).toEqual(testCase.order);
	});
});

describe('boundaries and safety', () => {
	const minimal = () => structuredClone(GOLDEN.normalization[0].input as JsonObject);

	it('rejects non-object documents', () => {
		expect(codes(validateText('[]').diagnostics)).toEqual([['invalid_document', '']]);
		expect(codes(validateDocument([]).diagnostics)).toEqual([['invalid_document', '']]);
	});

	it('rejects non-finite numbers', () => {
		const document = minimal();
		(document.derivedVariables as JsonObject[]) = [
			{
				id: 'd',
				label: 'D',
				expression: { type: 'literal', value: Number.NaN },
			},
		];
		expect(codes(validateDocument(document).diagnostics)).toContainEqual([
			'invalid_value',
			'/derivedVariables/0/expression/value',
		]);
	});

	it('accepts integral float versions', () => {
		const document = minimal();
		document.schemaVersion = 1.0;
		document.engineVersion = 1.0;
		expect(validateDocument(document).valid).toBe(true);
	});

	it('rejects an unsupported engine version', () => {
		const document = minimal();
		document.engineVersion = 2;
		expect(codes(validateDocument(document).diagnostics)).toEqual([
			['unsupported_engine_version', '/engineVersion'],
		]);
	});

	it('counts unicode code points for lengths', () => {
		const document = minimal();
		(document.metadata as JsonObject).title = '😀'.repeat(200);
		expect(validateDocument(document).valid).toBe(true);
		(document.metadata as JsonObject).title = '😀'.repeat(201);
		expect(codes(validateDocument(document).diagnostics)).toEqual([
			['invalid_value', '/metadata/title'],
		]);
	});

	it('enforces the raw text size limit', () => {
		expect(codes(validateText(' '.repeat(MAX_DOCUMENT_BYTES + 1)).diagnostics)).toEqual([
			['limit_exceeded', ''],
		]);
	});

	it('enforces the nesting depth limit', () => {
		expect(codes(validateText(`${'['.repeat(65)}${']'.repeat(65)}`).diagnostics)).toEqual([
			['limit_exceeded', ''],
		]);
	});

	it('rejects property access nodes', () => {
		const document = structuredClone(GOLDEN.invalidBase as JsonObject);
		(document.derivedVariables as JsonObject[])[0].expression = {
			type: 'member',
			object: { type: 'literal', value: 1 },
			property: 'x',
		};
		expect(codes(validateDocument(document).diagnostics)).toEqual([
			['invalid_value', '/derivedVariables/0/expression/type'],
		]);
	});

	it('allows dt only in state updates', () => {
		const document = structuredClone(GOLDEN.invalidBase as JsonObject);
		(document.derivedVariables as JsonObject[])[0].expression = { type: 'variable', id: 'dt' };
		expect(codes(validateDocument(document).diagnostics)).toEqual([
			['unknown_variable', '/derivedVariables/0/expression/id'],
		]);
	});

	it('binds formulas to derived variables only', () => {
		const document = structuredClone(GOLDEN.invalidBase as JsonObject);
		const scene = (document.scenes as JsonObject[])[0];
		(scene.components as JsonObject[]).push({ id: 'f', type: 'formula', variableId: 'p' });
		expect(codes(validateDocument(document).diagnostics)).toEqual([
			['wrong_variable_kind', '/scenes/0/components/3/variableId'],
		]);
	});

	it('rejects boolean bindings for numeric components', () => {
		const document = structuredClone(GOLDEN.invalidBase as JsonObject);
		(document.parameters as JsonObject[]).push({
			id: 'flag',
			label: 'F',
			type: 'boolean',
			defaultValue: true,
		});
		const scene = (document.scenes as JsonObject[])[0];
		(scene.components as JsonObject[])[0].variableId = 'flag';
		expect(codes(validateDocument(document).diagnostics)).toEqual([
			['wrong_variable_kind', '/scenes/0/components/0/variableId'],
		]);
	});

	it('reports both expressions in a two-variable cycle', () => {
		const document = structuredClone(GOLDEN.invalidBase as JsonObject);
		document.derivedVariables = [
			{ id: 'd', label: 'D', expression: { type: 'variable', id: 'e' } },
			{ id: 'e', label: 'E', expression: { type: 'variable', id: 'd' } },
		];
		expect(codes(validateDocument(document).diagnostics)).toEqual([
			['dependency_cycle', '/derivedVariables/0/expression'],
			['dependency_cycle', '/derivedVariables/1/expression'],
		]);
	});

	it('enforces the total chart point budget', () => {
		const document = structuredClone(GOLDEN.invalidBase as JsonObject);
		const scene = (document.scenes as JsonObject[])[0];
		scene.components = Array.from({ length: 20 }, (_, index) => ({
			id: `chart_${index}`,
			type: 'line_chart',
			x: { kind: 'parameter', parameterId: 'p', samples: 101 },
			series: [
				{ label: 'A', expression: { type: 'variable', id: 'd' } },
				{ label: 'B', expression: { type: 'variable', id: 'd' } },
			],
		}));
		expect(codes(validateDocument(document).diagnostics)).toEqual([
			['chart_budget_exceeded', ''],
		]);
	});

	it('does not mutate the input document', () => {
		const document = minimal();
		const snapshot = structuredClone(document);
		validateDocument(document);
		expect(document).toEqual(snapshot);
	});
});
