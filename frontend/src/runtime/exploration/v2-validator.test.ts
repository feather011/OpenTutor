import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
	MAX_DOCUMENT_BYTES,
	SUPPORTED_ENGINE_VERSION,
	SUPPORTED_SCHEMA_VERSION,
} from './limits';
import rawV1Schema from './schema-v1.json';
import rawV2Schema from './schema-v2.json';
import {
	validateDocument,
	validateDualDocument,
	validateDualText,
	validateText,
} from './validator';

const FIXTURE_ROOT = fileURLToPath(new URL('../../../../fixtures/exploration/', import.meta.url));
const V2_ROOT = `${FIXTURE_ROOT}v2/`;
const V2_GOLDEN = JSON.parse(readFileSync(`${V2_ROOT}golden-vectors.json`, 'utf8')) as Record<
	string,
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	any
>;
const V1_GOLDEN = JSON.parse(readFileSync(`${FIXTURE_ROOT}golden-vectors.json`, 'utf8')) as Record<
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

function codes(diagnostics: readonly { code: string; path: string }[]) {
	return diagnostics.map((item) => [item.code, item.path]);
}

describe('v2 schema copies', () => {
	it('fixture header identifies v2', () => {
		expect(V2_GOLDEN.fixtureVersion).toBe(1);
		expect(V2_GOLDEN.schemaVersion).toBe(2);
		expect(V2_GOLDEN.engineVersion).toBe(2);
	});

	it('fixture and frontend copies match the review copy', () => {
		const review = JSON.parse(
			readFileSync(
				fileURLToPath(
					new URL('../../../../docs/architecture/schemas/exploration-v2.schema.json', import.meta.url),
				),
				'utf8',
			),
		);
		const fixture = JSON.parse(readFileSync(`${V2_ROOT}schema/v2.json`, 'utf8'));
		expect(rawV2Schema).toEqual(review);
		expect(fixture).toEqual(review);
	});
});

describe('v2 documents', () => {
	it.each(V2_GOLDEN.documents as Array<{ name: string; path: string }>)(
		'$name is valid',
		(testCase) => {
			const result = validateDualText(readFileSync(`${V2_ROOT}${testCase.path}`, 'utf8'));
			expect(result.diagnostics).toEqual([]);
			expect(result.document).not.toBeNull();
		},
	);

	it.each(V2_GOLDEN.normalization as Array<{ name: string; input: JsonObject; expect: JsonObject }>)(
		'$name normalizes',
		(testCase) => {
			const result = validateDualDocument(structuredClone(testCase.input));
			expect(result.diagnostics).toEqual([]);
			expect(result.document).toEqual(testCase.expect);
		},
	);

	it.each(
		V2_GOLDEN.invalidDocuments as Array<{
			name: string;
			errors: Array<{ code: string; path: string }>;
		}>,
	)('$name rejects', (testCase) => {
		const result = validateDualDocument(apply(V2_GOLDEN.invalidBase as JsonObject, testCase));
		expect(codes(result.diagnostics)).toEqual(
			testCase.errors.map((error) => [error.code, error.path]),
		);
	});

	it.each(
		V2_GOLDEN.versionCompatibility as Array<{
			name: string;
			document?: JsonObject;
			path?: string;
			errors: Array<{ code: string; path: string }>;
		}>,
	)('$name version preflight', (testCase) => {
		const result =
			typeof testCase.path === 'string'
				? validateDualText(readFileSync(`${V2_ROOT}${testCase.path}`, 'utf8'))
				: validateDualDocument(structuredClone(testCase.document as JsonObject));
		expect(codes(result.diagnostics)).toEqual(
			testCase.errors.map((error) => [error.code, error.path]),
		);
	});
});

describe('v1 compatibility through the dual entry', () => {
	it.each(V1_GOLDEN.documents as Array<{ name: string; path: string }>)(
		'$name matches v1',
		(testCase) => {
			const text = readFileSync(`${FIXTURE_ROOT}${testCase.path}`, 'utf8');
			const v1 = validateText(text);
			const dual = validateDualText(text);
			expect(dual.diagnostics).toEqual(v1.diagnostics);
			expect(dual.document).toEqual(v1.document);
		},
	);

	it.each(V1_GOLDEN.normalization as Array<{ name: string; input: JsonObject }>)(
		'$name normalization matches v1',
		(testCase) => {
			const v1 = validateDocument(structuredClone(testCase.input));
			const dual = validateDualDocument(structuredClone(testCase.input));
			expect(dual.diagnostics).toEqual(v1.diagnostics);
			expect(dual.document).toEqual(v1.document);
		},
	);

	it.each(
		(V1_GOLDEN.invalidDocuments as Array<{ name: string }>).filter(
			(testCase) =>
				!(V2_GOLDEN.v1Compatibility.excludeInvalidNames as string[]).includes(testCase.name),
		),
	)('$name diagnostics match v1', (testCase) => {
		const document = apply(V1_GOLDEN.invalidBase as JsonObject, testCase as JsonObject);
		const v1 = validateDocument(document);
		const dual = validateDualDocument(structuredClone(document));
		expect(codes(dual.diagnostics)).toEqual(codes(v1.diagnostics));
	});

	it.each(V1_GOLDEN.rawJson as Array<{ name: string; text: string }>)(
		'$name raw parsing matches v1',
		(testCase) => {
			const v1 = validateText(testCase.text);
			const dual = validateDualText(testCase.text);
			expect(codes(dual.diagnostics)).toEqual(codes(v1.diagnostics));
		},
	);

	it('early limits precede version preflight', () => {
		expect(codes(validateDualText('x'.repeat(MAX_DOCUMENT_BYTES + 1)).diagnostics)).toEqual([
			['limit_exceeded', ''],
		]);
		const nested = '{"schemaVersion":2,"engineVersion":1,"x":' + '['.repeat(65) + ']'.repeat(65) + '}';
		expect(codes(validateDualText(nested).diagnostics)).toEqual([['limit_exceeded', '']]);
	});
});

describe('v1 entry stays frozen', () => {
	it('keeps v1 version diagnostics', () => {
		expect(validateDocument({ schemaVersion: 2, engineVersion: 1 }).diagnostics.map((item) => [item.code, item.path])).toEqual([
			['unsupported_schema_version', '/schemaVersion'],
		]);
		expect(validateDocument({ schemaVersion: 3, engineVersion: 3 }).diagnostics.map((item) => [item.code, item.path])).toEqual([
			['unsupported_engine_version', '/engineVersion'],
			['unsupported_schema_version', '/schemaVersion'],
		]);
	});

	it('fixture headers still identify v1', () => {
		expect(V1_GOLDEN.schemaVersion).toBe(SUPPORTED_SCHEMA_VERSION);
		expect(V1_GOLDEN.engineVersion).toBe(SUPPORTED_ENGINE_VERSION);
		expect(rawV1Schema.title).toContain('v1');
	});
});
