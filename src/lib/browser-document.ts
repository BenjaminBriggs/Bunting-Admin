/**
 * Reference implementation of the browser document.
 *
 * Browsers never receive the config artifact. A trusted server evaluates the
 * artifact for one visitor and sends the browser this document instead: the
 * resolved value of each flag marked `"browser": true` (available to web),
 * and nothing else. The admin never serves it; it builds it here only to generate the
 * conformance vectors that every server producer (the JavaScript server SDK,
 * the container, any later server SDK) must reproduce.
 *
 * The format is specified on the docs site's browser document reference
 * page, and `conformance/browser-document.schema.json` is its JSON Schema.
 */

import { isValidWireValue } from '@/lib/artifact-decoder';
import { assignVariant } from '@/lib/bucketing';
import {
	encodeFingerprint,
	enumeratePaths,
	type FingerprintEnv,
} from '@/lib/fingerprint';
import {
	evaluateFlag,
	type EvaluationContext,
	type FlagEvaluationResult,
} from '@/lib/flag-evaluation';
import type { ConfigArtifact, Environment, FlagType, FlagValue } from '@/types';

export const BROWSER_DOCUMENT_FORMAT = 1;

export interface BrowserDocumentFlag {
	type: FlagType;
	/** The artifact's wire encoding: date and json values are strings. */
	value: FlagValue;
	/** Present, with `group`, only when a test decided the value. */
	test?: string;
	group?: string;
}

export interface BrowserDocument {
	format: typeof BROWSER_DOCUMENT_FORMAT;
	app_identifier: string;
	environment: Environment;
	config_version: string;
	flags: Record<string, BrowserDocumentFlag>;
	/** Only when the producer runs with debugging on. */
	debug?: {
		/** Each flag's resolution path, labelled as in the conformance bundle. */
		reasons: Record<string, string>;
		/** The config fingerprint for this context, over every flag. */
		fingerprint: string;
	};
}

/**
 * The resolution path `evaluateFlag` took, in the labels the fingerprint's
 * path list and the conformance bundle use: `<environment> default`,
 * `conditional variant (order N)`, `test "<test>" group "<group>"` and
 * `rollout "<rollout>"`. The winning test group is re-derived with the same
 * `assignVariant` the evaluator used; this is a label, not a second decision.
 */
export function describeResolution(
	result: FlagEvaluationResult,
	environment: Environment,
	context: EvaluationContext,
	artifact: Pick<ConfigArtifact, 'tests'>,
): string {
	if (result.reason === 'default') {
		return `${environment} default`;
	}
	const variant = result.variant;
	if (!variant) {
		throw new Error(
			`evaluateFlag returned reason "${result.reason}" with no variant`,
		);
	}
	if (result.reason === 'conditional') {
		return `conditional variant (order ${variant.order})`;
	}
	if (result.reason === 'test') {
		return `test "${variant.test}" group "${testGroup(result, context, artifact)}"`;
	}
	return `rollout "${variant.rollout}"`;
}

/** The test group that decided a `reason: 'test'` result. */
function testGroup(
	result: FlagEvaluationResult,
	context: EvaluationContext,
	artifact: Pick<ConfigArtifact, 'tests'>,
): string {
	const name = result.variant?.test;
	const test = name ? artifact.tests[name] : undefined;
	if (!test) {
		throw new Error(`test "${String(name)}" is missing from the artifact`);
	}
	const group = assignVariant(test.salt, context.localId, test.groups ?? []);
	if (!group) {
		throw new Error(`test "${name}" decided a value with no group`);
	}
	return group;
}

/**
 * The fingerprint selection (winning path index) for every flag in the
 * artifact, for `encodeFingerprint`.
 */
export function fingerprintSelections(
	artifact: ConfigArtifact,
	environment: FingerprintEnv,
	context: EvaluationContext,
): Record<string, number> {
	const selections: Record<string, number> = {};
	for (const [key, flag] of Object.entries(artifact.flags)) {
		const result = evaluateFlag(flag, environment, context, artifact);
		const label = describeResolution(result, environment, context, artifact);
		const index = enumeratePaths(artifact, flag, environment).findIndex(
			(path) => path.reason === label,
		);
		if (index < 0) {
			throw new Error(
				`selection index not found for flag "${key}" (source "${label}")`,
			);
		}
		selections[key] = index;
	}
	return selections;
}

/**
 * Build the browser document for one context. `artifact` is the decoded
 * artifact (as `decodeArtifact` returns it), so skipped flags are already
 * gone. Flags appear in code-point order of their keys; only flags with
 * `browser: true` appear at all.
 */
export function buildBrowserDocument(
	artifact: ConfigArtifact,
	environment: Environment,
	context: EvaluationContext,
	options: { debug?: boolean } = {},
): BrowserDocument {
	const flags: Record<string, BrowserDocumentFlag> = {};
	const reasons: Record<string, string> = {};
	for (const key of Object.keys(artifact.flags).sort()) {
		const flag = artifact.flags[key];
		if (flag.browser !== true) {
			continue;
		}
		const result = evaluateFlag(flag, environment, context, artifact);
		const entry: BrowserDocumentFlag = { type: flag.type, value: result.value };
		if (result.reason === 'test') {
			entry.test = result.variant?.test;
			entry.group = testGroup(result, context, artifact);
		}
		flags[key] = entry;
		reasons[key] = describeResolution(result, environment, context, artifact);
	}

	const document: BrowserDocument = {
		format: BROWSER_DOCUMENT_FORMAT,
		app_identifier: artifact.app_identifier,
		environment,
		config_version: artifact.config_version,
		flags,
	};
	if (options.debug) {
		document.debug = {
			reasons,
			fingerprint: encodeFingerprint(
				artifact,
				environment,
				fingerprintSelections(artifact, environment, context),
			),
		};
	}
	return document;
}

// The artifact's date encoding: an ISO-8601 UTC instant with 0 to 3 fraction
// digits. The schema can't check that the calendar date exists; consumers do
// (see isValidWireValue).
const DATE_PATTERN =
	'^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d{1,3})?Z$';

const FLAG_TYPES: readonly FlagType[] = [
	'bool',
	'string',
	'int',
	'double',
	'date',
	'json',
];

/**
 * JSON Schema (2020-12) for what a producer must send. It is strict, unlike
 * the consumer rules in `readBrowserDocument`: a producer emits exactly these
 * keys, and a consumer tolerates more. The generator writes it to
 * `conformance/browser-document.schema.json`.
 */
export const BROWSER_DOCUMENT_SCHEMA = {
	$schema: 'https://json-schema.org/draft/2020-12/schema',
	title: 'Bunting browser document, format 1',
	description:
		'What a trusted server sends a browser instead of the config: the resolved values of the flags marked available to web, for one visitor.',
	type: 'object',
	required: [
		'format',
		'app_identifier',
		'environment',
		'config_version',
		'flags',
	],
	additionalProperties: false,
	properties: {
		format: { const: BROWSER_DOCUMENT_FORMAT },
		app_identifier: { type: 'string', minLength: 1 },
		environment: { enum: ['development', 'beta', 'production'] },
		config_version: { type: 'string', minLength: 1 },
		flags: {
			type: 'object',
			propertyNames: { minLength: 1 },
			additionalProperties: { $ref: '#/$defs/flag' },
		},
		debug: {
			type: 'object',
			required: ['reasons', 'fingerprint'],
			additionalProperties: false,
			properties: {
				reasons: {
					type: 'object',
					additionalProperties: { type: 'string' },
				},
				fingerprint: { type: 'string', minLength: 1 },
			},
		},
	},
	$defs: {
		flag: {
			type: 'object',
			required: ['type', 'value'],
			additionalProperties: false,
			properties: {
				type: { enum: FLAG_TYPES },
				value: true,
				test: { type: 'string', minLength: 1 },
				group: { type: 'string', minLength: 1 },
			},
			dependentRequired: { test: ['group'], group: ['test'] },
			allOf: [
				valueRule('bool', { type: 'boolean' }),
				valueRule('string', { type: 'string' }),
				valueRule('int', { type: 'integer' }),
				valueRule('double', { type: 'number' }),
				valueRule('date', { type: 'string', pattern: DATE_PATTERN }),
				valueRule('json', { type: 'string' }),
			],
		},
	},
} as const;

function valueRule(type: FlagType, value: Record<string, string>) {
	return {
		if: { properties: { type: { const: type } } },
		then: { properties: { value } },
	};
}

/** What a consumer (a browser client) makes of a document. */
export type BrowserDocumentReading =
	| { accepted: false; reason: string }
	| {
			accepted: true;
			/** Every flag a typed read can return, keyed by flag key. */
			readable: Record<string, { type: FlagType; value: FlagValue }>;
	  };

/**
 * The consumer rules, which a browser client implements and the conformance
 * bundle's `consumer_cases` pin. A consumer rejects a document only when
 * `format` isn't 1 or `flags` isn't an object; it ignores keys it doesn't
 * know, at any level. A flag with an unknown `type`, or a `value` that
 * isn't a valid wire value for its type (the artifact's rules, from
 * `isValidWireValue`), is unreadable: reads of it return the caller's
 * fallback, and every other flag still reads.
 */
export function readBrowserDocument(document: unknown): BrowserDocumentReading {
	if (!isRecord(document)) {
		return { accepted: false, reason: 'not an object' };
	}
	if (document.format !== BROWSER_DOCUMENT_FORMAT) {
		return { accepted: false, reason: 'unsupported format' };
	}
	if (!isRecord(document.flags)) {
		return { accepted: false, reason: 'flags must be an object' };
	}
	const readable: Record<string, { type: FlagType; value: FlagValue }> = {};
	for (const [key, entry] of Object.entries(document.flags)) {
		if (!isRecord(entry)) {
			continue;
		}
		const { type, value } = entry;
		if (
			typeof type === 'string' &&
			(FLAG_TYPES as readonly string[]).includes(type) &&
			isValidWireValue(type as FlagType, value)
		) {
			readable[key] = { type: type as FlagType, value: value as FlagValue };
		}
	}
	return { accepted: true, readable };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
