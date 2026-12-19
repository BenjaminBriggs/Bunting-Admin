import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

const dir = join(process.cwd(), 'conformance');
const read = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8'));

describe('conformance bundle', () => {
	it('has a manifest listing the seven sets with matching counts', () => {
		expect(existsSync(join(dir, 'manifest.json'))).toBe(true);
		const manifest = read('manifest.json');
		expect(Object.keys(manifest.sets).sort()).toEqual([
			'bootstrap',
			'bucketing',
			'decoding',
			'empty_fields',
			'evaluation',
			'fingerprint',
			'signature',
		]);
		expect(typeof manifest.version).toBe('string');
		const sets: Record<string, { file: string; count: number }> = manifest.sets;
		for (const set of Object.values(sets)) {
			const file = read(set.file);
			expect(file.version).toBe(manifest.version);
			expect(file.cases).toHaveLength(set.count);
		}
	});

	it('lists the server sets with matching counts', () => {
		const manifest = read('manifest.json');
		expect(Object.keys(manifest.server_sets).sort()).toEqual([
			'absent_fields',
			'browser_document',
		]);
		const sets: Record<string, { file: string; count: number }> =
			manifest.server_sets;
		for (const set of Object.values(sets)) {
			const file = read(set.file);
			expect(file.version).toBe(manifest.version);
			expect(file.cases).toHaveLength(set.count);
		}
	});

	it.each([
		['absent_fields', 'absent'],
		['empty_fields', 'empty'],
	])('%s pairs every control case with a default for the %s field', (set) => {
		const cases = read(`${set}.json`).cases as Array<{
			context: Record<string, unknown>;
			flag_key: string;
			expected_source: string;
		}>;
		const byFlag = new Map<string, string[]>();
		for (const c of cases) {
			byFlag.set(c.flag_key, [
				...(byFlag.get(c.flag_key) ?? []),
				c.expected_source,
			]);
		}
		for (const sources of byFlag.values()) {
			expect(sources).toEqual([
				'conditional variant (order 1)',
				'production default',
			]);
		}
	});

	it('browser documents carry only browser flags and read back whole', () => {
		const { readBrowserDocument } = require('@/lib/browser-document');
		const set = read('browser_document.json');
		expect(existsSync(join(dir, set.schema))).toBe(true);
		const browserKeys = Object.entries(
			set.artifact.flags as Record<string, { browser?: boolean }>,
		)
			.filter(([, flag]) => flag.browser === true)
			.map(([key]) => key)
			.sort();
		for (const c of set.cases) {
			expect(Object.keys(c.expected.flags)).toEqual(browserKeys);
			expect('debug' in c.expected).toBe(c.debug);
			const reading = readBrowserDocument(c.expected);
			expect(Object.keys(reading.readable)).toEqual(browserKeys);
		}
		expect(set.consumer_cases.length).toBeGreaterThan(0);
		for (const c of set.consumer_cases) {
			expect(readBrowserDocument(c.document)).toEqual(c.expected);
		}
	});

	it('decoding cases agree with the reference decoder', () => {
		const { decodeArtifact } = require('@/lib/artifact-decoder');
		const cases = read('decoding.json').cases as Array<{
			name: string;
			artifact_b64: string;
			expected: {
				accepted: boolean;
				flags?: Record<string, unknown>;
				skipped_flags?: string[];
			};
		}>;
		expect(cases.some((c) => c.expected.accepted)).toBe(true);
		expect(cases.some((c) => !c.expected.accepted)).toBe(true);
		for (const c of cases) {
			const text = Buffer.from(c.artifact_b64, 'base64').toString('utf8');
			const result = decodeArtifact(text);
			expect(result.accepted).toBe(c.expected.accepted);
			if (result.accepted) {
				expect(Object.keys(result.artifact.flags).sort()).toEqual(
					Object.keys(c.expected.flags ?? {}),
				);
				expect(result.skippedFlags).toHaveLength(
					c.expected.skipped_flags?.length ?? 0,
				);
			}
		}
	});

	it('evaluation pins the A/B remainder falling through (C3)', () => {
		const cases = read('evaluation.json').cases as Array<{
			flag_key: string;
			expected_source: string;
		}>;
		const sources = cases
			.filter((c) => c.flag_key === 'test/remainder_experiment')
			.map((c) => c.expected_source);
		expect(sources).toContain('conditional variant (order 2)');
		expect(sources.filter((s) => s.startsWith('test '))).toHaveLength(2);
	});

	it('bucketing vectors agree with bucketFor and cover >=100 swift-applicable UUID cases', () => {
		const { bucketFor } = require('@/lib/bucketing');
		const vectors = read('bucketing.json').cases as Array<{
			salt: string;
			identifier: string;
			bucket: number;
			swift_applicable?: boolean;
		}>;
		// Every case must match the reference bucketer (admin runs all of them).
		for (const v of vectors) {
			expect(bucketFor(v.salt, v.identifier)).toBe(v.bucket);
		}
		// The gate needs >=100 cases a UUID-based SDK can also run.
		const applicable = vectors.filter((v) => v.swift_applicable !== false);
		expect(applicable.length).toBeGreaterThanOrEqual(100);
		// Swift-applicable identifiers must be canonical uppercase UUIDs (the SDK
		// re-derives `salt:UUID.uuidString`, which is uppercase).
		const uuidRe =
			/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/;
		for (const v of applicable) {
			expect(v.identifier).toMatch(uuidRe);
		}
	});

	it('signature set has valid, tampered, wrong-kid, and wrong-key cases', () => {
		const kinds = read('signature.json').cases.map(
			(c: { kind: string }) => c.kind,
		);
		expect(kinds).toEqual(
			expect.arrayContaining(['valid', 'tampered', 'wrong_kid', 'wrong_key']),
		);
	});
});
