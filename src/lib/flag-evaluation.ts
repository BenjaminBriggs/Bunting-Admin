/**
 * JSON Spec compliant flag evaluation algorithm
 * Based on "Flag evaluation walkthrough" section lines 500-551
 *
 * Reference implementation mirroring the SDK's evaluation order. Evaluation is
 * synchronous: the admin has no async data source for it.
 */

import { UNRECOGNIZED } from '@/lib/artifact-decoder';
import { assignVariant, isInRollout } from '@/lib/bucketing';
import { logger } from '@/lib/logger';
import type {
	Condition,
	ConditionOperator,
	ConfigArtifact,
	Environment,
	EnvironmentFlag,
	FlagValue,
	FlagVariant,
	Rollout,
	Test,
} from '@/types';

// Device/user attributes evaluated against conditions. The known keys are
// strings; the index signature allows custom attributes.
export interface UserAttributes {
	app_version?: string;
	os_version?: string;
	build_number?: string;
	language?: string;
	platform?: string;
	device_model?: string;
	device_class?: string;
	region?: string;
	// SDK-populated reserved attributes (e.g. `{ manufacturer: 'apple' }`), keyed
	// by attribute name. `custom_attribute` conditions target these first, before
	// falling back to an app-supplied resolver (which the admin reference
	// evaluator has none of — see evaluateCustomCondition).
	reserved_attributes?: Record<string, string>;
	[key: string]: unknown;
}

export interface EvaluationContext {
	environment: Environment;
	localId: string;
	userAttributes: UserAttributes;
}

export interface FlagEvaluationResult {
	value: FlagValue;
	variant?: FlagVariant;
	reason: 'default' | 'conditional' | 'test' | 'rollout';
}

/**
 * Evaluate a flag for a given environment and user context
 * Implements the exact algorithm from JSON Spec lines 502-511
 *
 * `artifact` supplies the test/rollout definitions a `test`/`rollout` variant
 * refers to (mirrors the SDK's `FlagEvaluator`, which reads them off the
 * decoded `BuntingConfiguration`). Only `tests`/`rollouts` are needed, not the
 * full artifact.
 */
export function evaluateFlag(
	flag: EnvironmentFlag,
	environment: Environment,
	context: EvaluationContext,
	artifact: Pick<ConfigArtifact, 'tests' | 'rollouts'>,
): FlagEvaluationResult {
	// Step 1: Load the environment object
	const envConfig = flag[environment];

	// Step 2: Sort variants by order ascending (lowest first)
	const variants = [...(envConfig.variants ?? [])].sort(
		(a, b) => a.order - b.order,
	);

	// Step 3: Evaluate each variant in order
	for (const variant of variants) {
		// An unrecognized placeholder from artifact-decoder.ts never matches.
		if ((variant.type as string) === UNRECOGNIZED) {
			continue;
		}
		if (variant.type === 'conditional') {
			// Conditional variant: evaluate all conditions
			if (evaluateConditions(variant.conditions ?? [], context)) {
				return {
					value: variant.value ?? envConfig.default,
					variant,
					reason: 'conditional',
				};
			}
		} else if (variant.type === 'test') {
			// Test variant: bucket into the referenced test's groups and read the
			// variant's per-group value. Mirrors FlagEvaluator.swift's evaluateTest.
			const test = variant.test ? artifact.tests[variant.test] : undefined;
			if (test) {
				const value = evaluateTestVariant(test, variant, context);
				if (value !== undefined) {
					return { value, variant, reason: 'test' };
				}
			}
		} else {
			// Rollout variant: bucket into the referenced rollout's percentage.
			// Mirrors FlagEvaluator.swift's evaluateRollout.
			const rollout = variant.rollout
				? artifact.rollouts[variant.rollout]
				: undefined;
			if (
				rollout &&
				evaluateRolloutMembership(rollout, context) &&
				variant.value !== undefined
			) {
				return { value: variant.value, variant, reason: 'rollout' };
			}
		}
	}

	// Step 4: No variant matched, return default value
	return {
		value: envConfig.default,
		reason: 'default',
	};
}

/**
 * Resolve a `test` variant's value: preconditions → deterministic bucketing
 * into `test.groups` → the group's value in `variant.values`.
 *
 * Returns undefined, so evaluation falls through to the next variant and then
 * the default, when the user is not in the test: preconditions fail, the
 * bucket lands past the groups' total (groups summing to under 100 leave a
 * remainder), the assigned group has no value in this variant, or the test
 * has no groups at all.
 */
function evaluateTestVariant(
	test: Test,
	variant: FlagVariant,
	context: EvaluationContext,
): FlagValue | undefined {
	if (
		test.conditions.length > 0 &&
		!evaluateConditions(test.conditions, context)
	) {
		return undefined;
	}

	const groupName = assignVariant(
		test.salt,
		context.localId,
		test.groups ?? [],
	);
	if (!groupName) {
		return undefined;
	}
	return variant.values?.[groupName];
}

/** Preconditions pass and the bucket falls within `rollout.percentage`. */
function evaluateRolloutMembership(
	rollout: Rollout,
	context: EvaluationContext,
): boolean {
	if (
		rollout.conditions.length > 0 &&
		!evaluateConditions(rollout.conditions, context)
	) {
		return false;
	}
	return isInRollout(rollout.salt, context.localId, rollout.percentage);
}

/**
 * Evaluate all conditions (AND logic - all must pass)
 */
export function evaluateConditions(
	conditions: Condition[],
	context: EvaluationContext,
): boolean {
	for (const condition of conditions) {
		if (!evaluateCondition(condition, context)) {
			return false; // Short-circuit on first failure
		}
	}
	return true; // All conditions passed
}

/**
 * Evaluate a single condition based on JSON Spec condition types
 */
export function evaluateCondition(
	condition: Condition,
	context: EvaluationContext,
): boolean {
	const { type, operator, values } = condition;

	switch (type) {
		case 'app_version':
			return evaluateVersionCondition(
				context.userAttributes.app_version,
				operator,
				values,
			);

		case 'os_version':
			return evaluateVersionCondition(
				context.userAttributes.os_version,
				operator,
				values,
			);

		case 'build_number':
			return evaluateVersionCondition(
				context.userAttributes.build_number,
				operator,
				values,
			);

		case 'language':
			return evaluateListCondition(
				context.userAttributes.language,
				operator,
				values,
			);

		case 'platform':
			return evaluateListCondition(
				context.userAttributes.platform,
				operator,
				values,
			);

		case 'device_class':
			return evaluateListCondition(
				context.userAttributes.device_class,
				operator,
				values,
			);

		case 'device_model':
			return evaluateListCondition(
				context.userAttributes.device_model,
				operator,
				values,
			);

		case 'region':
			return evaluateListCondition(
				context.userAttributes.region,
				operator,
				values,
			);

		case 'custom_attribute':
			return evaluateCustomCondition(condition, context);

		default:
			// A condition artifact-decoder.ts could not understand (unknown type
			// or operator, malformed values) is expected in decoded artifacts and
			// fails closed without noise.
			if ((type as string) === UNRECOGNIZED) {
				return false;
			}
			// All ConditionType values are handled above; this guards malformed
			// runtime data whose `type` escapes the union.
			logger.warn({ type: String(type) }, 'Unknown condition type');
			return false;
	}
}

/**
 * Evaluate version-based conditions (app_version, os_version)
 *
 * A missing or empty value never matches, whatever the operator: an empty
 * string is not a version, and must not compare as 0.
 */
function evaluateVersionCondition(
	userValue: string | undefined,
	operator: ConditionOperator,
	values: string[],
): boolean {
	if (!userValue || values.length === 0) {
		return false;
	}

	const targetVersion = values[0];

	switch (operator) {
		case 'equals':
			return userValue === targetVersion;
		case 'does_not_equals':
			return userValue !== targetVersion;
		case 'greater_than':
			return compareVersions(userValue, targetVersion) > 0;
		case 'greater_than_or_equal':
			return compareVersions(userValue, targetVersion) >= 0;
		case 'less_than':
			return compareVersions(userValue, targetVersion) < 0;
		case 'less_than_or_equal':
			return compareVersions(userValue, targetVersion) <= 0;
		case 'between': {
			if (values.length < 2) {
				return false;
			}
			const minVersion = values[0];
			const maxVersion = values[1];
			return (
				compareVersions(userValue, minVersion) >= 0 &&
				compareVersions(userValue, maxVersion) <= 0
			);
		}
		default:
			return false;
	}
}

/**
 * Evaluate list-based conditions (platform, device_model, etc.)
 *
 * A missing or empty value never matches, so `not_in` doesn't match a context
 * that has no value.
 */
function evaluateListCondition(
	userValue: string | undefined,
	operator: ConditionOperator,
	values: string[],
): boolean {
	if (!userValue) {
		return false;
	}

	switch (operator) {
		case 'in':
			return values.includes(userValue);
		case 'not_in':
			return !values.includes(userValue);
		default:
			return false;
	}
}

/**
 * Evaluate a `custom_attribute` condition. `values[0]` is the attribute name;
 * `values.slice(1)` are the accepted values. SDK-populated reserved
 * attributes (`context.userAttributes.reserved_attributes`, e.g.
 * `{ manufacturer: 'apple' }`) are checked first — mirrors
 * ConditionEvaluator.swift's `.customAttribute` case; an empty reserved value
 * counts as missing. The admin reference
 * evaluator has no app-supplied resolver to fall back to (that's SDK-side
 * only), so a non-reserved attribute name never matches.
 */
function evaluateCustomCondition(
	condition: Condition,
	context: EvaluationContext,
): boolean {
	const [attributeName, ...accepted] = condition.values;
	if (!attributeName) {
		return false;
	}

	const reserved = context.userAttributes.reserved_attributes;
	if (
		reserved &&
		Object.prototype.hasOwnProperty.call(reserved, attributeName)
	) {
		// An empty value is a missing one: it never matches.
		const value = reserved[attributeName];
		return value !== '' && accepted.includes(value);
	}

	logger.warn(
		{ type: condition.type, attribute: attributeName },
		'No resolver for non-reserved custom attribute; treating as non-match',
	);
	return false;
}

/**
 * Compare semantic versions
 * Returns: -1 if a < b, 0 if a == b, 1 if a > b
 */
function compareVersions(a: string, b: string): number {
	const aParts = a.split('.').map((part) => parseInt(part, 10));
	const bParts = b.split('.').map((part) => parseInt(part, 10));

	const maxLength = Math.max(aParts.length, bParts.length);

	for (let i = 0; i < maxLength; i++) {
		// Missing parts (i beyond length) and non-numeric parts (NaN) both count as
		// 0 — note `??` would not catch NaN, so guard explicitly.
		const aPart = Number.isFinite(aParts[i]) ? aParts[i] : 0;
		const bPart = Number.isFinite(bParts[i]) ? bParts[i] : 0;

		if (aPart < bPart) {
			return -1;
		}
		if (aPart > bPart) {
			return 1;
		}
	}

	return 0;
}

/**
 * Example usage and testing
 */
export function testFlagEvaluation(): void {
	const mockFlag: EnvironmentFlag = {
		type: 'bool',
		development: {
			default: false,
			variants: [
				{
					type: 'conditional',
					order: 1,
					value: true,
					conditions: [
						{
							id: 'region-eu',
							type: 'region',
							values: ['EU'],
							operator: 'in',
						},
					],
				},
			],
		},
		beta: { default: false, variants: [] },
		production: { default: false, variants: [] },
	};

	const context: EvaluationContext = {
		environment: 'development',
		localId: '550e8400-e29b-41d4-a716-446655440000',
		userAttributes: {
			region: 'EU',
			app_version: '1.2.0',
			platform: 'ios',
			device_class: 'phone',
		},
	};

	const result = evaluateFlag(mockFlag, 'development', context, {
		tests: {},
		rollouts: {},
	});
	logger.info({ result }, 'Evaluation result');
	// Should return: { value: true, variant: {...}, reason: 'conditional' }
}
