import { decodeArtifact } from '@/lib/artifact-decoder';
import {
	BROWSER_DOCUMENT_FORMAT,
	buildBrowserDocument,
	readBrowserDocument,
} from '@/lib/browser-document';
import { assignVariant } from '@/lib/bucketing';
import type { EvaluationContext } from '@/lib/flag-evaluation';
import type { ConfigArtifact } from '@/types';

const env = (defaultValue: unknown, variants: unknown[] = []) => ({
	default: defaultValue,
	variants,
});

const flag = (
	type: string,
	defaultValue: unknown,
	variants: unknown[] = [],
	extra: Record<string, unknown> = {},
) => ({
	type,
	...extra,
	development: env(defaultValue),
	beta: env(defaultValue),
	production: env(defaultValue, variants),
});

const test = {
	name: 'paywall',
	type: 'test',
	salt: 'paywall-salt',
	conditions: [],
	groups: [
		{ name: 'control', percentage: 50 },
		{ name: 'treatment', percentage: 50 },
	],
};

function decoded(): ConfigArtifact {
	const result = decodeArtifact(
		JSON.stringify({
			schema_version: 1,
			config_version: '2026-12-19.1',
			published_at: '2026-12-19T00:00:00.000Z',
			app_identifier: 'app',
			flags: {
				'web/banner': flag('string', 'off', [], { browser: true }),
				'web/paywall': flag(
					'string',
					'none',
					[
						{
							type: 'test',
							order: 1,
							test: 'paywall',
							values: { control: 'old', treatment: 'new' },
						},
					],
					{ browser: true },
				),
				'web/not_ios_17': flag(
					'bool',
					false,
					[
						{
							type: 'conditional',
							order: 1,
							value: true,
							conditions: [
								{
									type: 'os_version',
									operator: 'does_not_equals',
									values: ['17.0'],
								},
							],
						},
					],
					{ browser: true },
				),
				'server/secret': flag('bool', true),
				'server/string_true': flag('bool', true, [], { browser: 'true' }),
			},
			tests: { paywall: test },
			rollouts: {},
		}),
	);
	if (!result.artifact) {
		throw new Error('fixture rejected');
	}
	return result.artifact;
}

const context = (localId: string): EvaluationContext => ({
	environment: 'production',
	localId,
	userAttributes: { platform: 'web', language: 'en' },
});

const LOCAL_ID = 'AAAAAAAA-0000-4000-8000-000000000001';

describe('buildBrowserDocument', () => {
	it('sends only flags marked browser: true, in key order', () => {
		const doc = buildBrowserDocument(
			decoded(),
			'production',
			context(LOCAL_ID),
		);
		expect(doc.format).toBe(BROWSER_DOCUMENT_FORMAT);
		expect(doc.app_identifier).toBe('app');
		expect(doc.environment).toBe('production');
		expect(doc.config_version).toBe('2026-12-19.1');
		expect(Object.keys(doc.flags)).toEqual([
			'web/banner',
			'web/not_ios_17',
			'web/paywall',
		]);
		expect(doc.debug).toBeUndefined();
	});

	it('names the test and group when a test decided the value', () => {
		const doc = buildBrowserDocument(
			decoded(),
			'production',
			context(LOCAL_ID),
		);
		const group = assignVariant('paywall-salt', LOCAL_ID, test.groups);
		expect(doc.flags['web/paywall']).toEqual({
			type: 'string',
			value: group === 'control' ? 'old' : 'new',
			test: 'paywall',
			group,
		});
		expect(doc.flags['web/banner']).toEqual({ type: 'string', value: 'off' });
	});

	it('never matches a condition on a field the server cannot see', () => {
		const doc = buildBrowserDocument(
			decoded(),
			'production',
			context(LOCAL_ID),
		);
		expect(doc.flags['web/not_ios_17'].value).toBe(false);
	});

	it('adds reasons and a fingerprint only with debug on', () => {
		const doc = buildBrowserDocument(
			decoded(),
			'production',
			context(LOCAL_ID),
			{ debug: true },
		);
		expect(doc.debug?.reasons['web/banner']).toBe('production default');
		expect(doc.debug?.reasons['web/paywall']).toMatch(
			/^test "paywall" group "(control|treatment)"$/,
		);
		expect(Object.keys(doc.debug?.reasons ?? {})).toEqual(
			Object.keys(doc.flags),
		);
		expect(doc.debug?.fingerprint).toMatch(/^2026-12-19\.1\.[0-9A-F]+$/);
	});
});

describe('readBrowserDocument', () => {
	const produced = () =>
		buildBrowserDocument(decoded(), 'production', context(LOCAL_ID));

	it('reads every flag of a produced document', () => {
		const reading = readBrowserDocument(produced());
		expect(reading.accepted).toBe(true);
		if (reading.accepted) {
			expect(Object.keys(reading.readable)).toEqual(
				Object.keys(produced().flags),
			);
		}
	});

	it.each([
		['format 2', { format: 2, flags: {} }, 'unsupported format'],
		['no flags', { format: 1 }, 'flags must be an object'],
		['null', null, 'not an object'],
	])('rejects %s', (_name, document, reason) => {
		expect(readBrowserDocument(document)).toEqual({ accepted: false, reason });
	});

	it('skips flags it cannot read and keeps the rest', () => {
		const reading = readBrowserDocument({
			format: 1,
			flags: {
				good: { type: 'int', value: 3, extra: 'ignored' },
				fractional: { type: 'int', value: 3.5 },
				unknown: { type: 'color', value: 'red' },
			},
			extra: true,
		});
		expect(reading).toEqual({
			accepted: true,
			readable: { good: { type: 'int', value: 3 } },
		});
	});
});
