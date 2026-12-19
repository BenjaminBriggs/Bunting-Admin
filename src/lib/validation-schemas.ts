import { NextResponse } from 'next/server';
import { z } from 'zod';

// Runtime request validation for the core CRUD routes.
//
// These schemas are the single source of truth for what the API *accepts* on
// the wire. They intentionally mirror the SDK's raw values (see Condition.swift)
// so admin-authored data can never drift from what the SDK can evaluate.

// --- Shared primitives -------------------------------------------------------

// Matches SDK ConditionType raw values.
export const conditionTypeSchema = z.enum([
	'app_version',
	'os_version',
	'build_number',
	'platform',
	'device_class',
	'device_model',
	'region',
	'language',
	'custom_attribute',
]);

// Matches SDK ConditionOperator raw values exactly (note the plural
// `does_not_equals`).
export const conditionOperatorSchema = z.enum([
	'equals',
	'does_not_equals',
	'in',
	'not_in',
	'greater_than',
	'less_than',
	'greater_than_or_equal',
	'less_than_or_equal',
	'between',
	'custom',
]);

export const conditionSchema = z.object({
	type: conditionTypeSchema,
	operator: conditionOperatorSchema,
	values: z.array(z.string()),
});

// A flag value is bool / string / number / JSON object / JSON array.
// Object/array members use z.any() so the inferred type stays assignable to
// Prisma's InputJsonValue (it rejects `unknown` element/value types).
export const flagValueSchema = z.union([
	z.boolean(),
	z.string(),
	z.number(),
	z.record(z.string(), z.any()),
	z.array(z.any()),
]);

// Wire format for flag type is the short form (`bool`/`int`), which the route
// maps to the Prisma enum (BOOL/INT). NOT the SDK output form (boolean/integer).
export const flagTypeSchema = z.enum([
	'bool',
	'string',
	'int',
	'double',
	'date',
	'json',
]);

const envValuesSchema = z.object({
	development: flagValueSchema,
	beta: flagValueSchema,
	production: flagValueSchema,
});

// rolloutValues mirrors envValuesSchema's keys but each env is NULLABLE and holds
// per-flag overrides, not a single flag value. Rollouts are created with all-null
// env slots (see /api/rollouts POST), and config-generator skips null envs — so
// the update path must accept null. Distinct from flag defaultValues, where null
// is not allowed.
const rolloutValuesSchema = z
	.object({
		development: flagValueSchema.nullable(),
		beta: flagValueSchema.nullable(),
		production: flagValueSchema.nullable(),
	})
	.partial();

const id = z.string().min(1);

// --- Create schemas ----------------------------------------------------------

export const createFlagSchema = z.object({
	key: z.string().min(1),
	displayName: z.string().min(1),
	type: flagTypeSchema,
	description: z.string().optional(),
	// Admin-only grouping label (organizational; not published).
	group: z.string().nullable().optional(),
	// Available to web: published as `"browser": true`. Omitted means off.
	availableToWeb: z.boolean().optional(),
	defaultValues: envValuesSchema,
	appId: id,
});

export const createTestSchema = z.object({
	key: z.string().min(1),
	name: z.string().min(1),
	description: z.string().optional(),
	group: z.string().nullable().optional(),
	conditions: z.array(conditionSchema),
	variantCount: z.number().int().min(2),
	trafficSplit: z.array(z.number()),
	variantNames: z.array(z.string()),
	appId: id,
});

export const createRolloutSchema = z.object({
	key: z.string().min(1),
	name: z.string().min(1),
	description: z.string().optional(),
	group: z.string().nullable().optional(),
	conditions: z.array(conditionSchema),
	percentage: z.number().int().min(0).max(100),
	appId: id,
});

// Stored A/B test variants: group name → { percentage, values }. Each group's
// percentage is an integer from 0 to 100 and the groups sum to at most 100;
// users bucketed past the total are not in the test. SDKs decode percentages as
// integers, so a fractional or out-of-range one would make them drop the test.
const testVariantsSchema = z
	.record(
		z.string().min(1),
		z
			.object({ percentage: z.number().int().min(0).max(100).optional() })
			.passthrough(),
	)
	.superRefine((variants, ctx) => {
		const total = Object.values(variants).reduce(
			(sum, variant) => sum + (variant.percentage ?? 0),
			0,
		);
		if (total > 100) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				message: `Test group percentages sum to ${total}; they must add up to 100 or less`,
			});
		}
	});

// Apply testVariantsSchema without narrowing the output type: `variants` is
// written straight to a nullable Json column (see updateTestRolloutSchema).
const checkedTestVariants = z.any().superRefine((value, ctx) => {
	if (value === undefined || value === null) {
		return;
	}
	const result = testVariantsSchema.safeParse(value);
	if (!result.success) {
		for (const issue of result.error.issues) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				message: issue.message,
				path: issue.path,
			});
		}
	}
});

// Unified create used by /api/test-rollouts. type discriminates the payload.
export const createTestRolloutSchema = z
	.object({
		appId: id,
		name: z.string().min(1),
		description: z.string().optional(),
		group: z.string().nullable().optional(),
		type: z.enum(['TEST', 'ROLLOUT']),
		conditions: z.array(conditionSchema).optional(),
		flagIds: z.array(z.string()).optional(),
		variants: checkedTestVariants.optional(),
		percentage: z.number().int().min(0).max(100).optional(),
	})
	.refine((d) => d.type !== 'ROLLOUT' || d.percentage !== undefined, {
		message: 'percentage is required for ROLLOUT',
		path: ['percentage'],
	})
	.refine((d) => d.type !== 'TEST' || d.variants !== undefined, {
		message: 'variants is required for TEST',
		path: ['variants'],
	});

// --- Update schemas ----------------------------------------------------------
// Zod strips unknown keys by default, so parsing also drops client-supplied
// id/appId/createdAt/etc. — closing the mass-assignment hole the routes had
// when they spread the raw body into Prisma.

// Flag variants are an env-keyed array blob; validated shallowly to avoid
// over-constraining the conditional-variant internals. One targeted rule is
// still enforced here: a `conditional` variant with no conditions matches
// vacuously (every context passes an empty condition list), which shadows
// every variant below it and is almost certainly an authoring mistake — the
// SDK contract pins this as vacuous-match rather than rejecting it, so the
// admin must stop it from being authored in the first place. This check is
// authoring-only (zod, on write) and deliberately NOT duplicated in
// config-validation.ts's validateConfig: the conformance vector fixture
// (scripts/generate-vectors.ts) hand-constructs a condition-less conditional
// variant to pin vacuous-match behaviour, and that fixture is never routed
// through this API-layer schema, so validateConfig must keep accepting it.
const flagVariantSchema = z
	.record(z.string(), z.unknown())
	.superRefine((variant, ctx) => {
		if (variant.type !== 'conditional') {
			return;
		}
		const conditions = variant.conditions;
		if (!Array.isArray(conditions) || conditions.length === 0) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				message:
					'A conditional variant must have at least one condition — a condition-less conditional variant matches vacuously and shadows every variant below it',
				path: ['conditions'],
			});
		}
	});

const flagVariantsSchema = z.record(z.string(), z.array(flagVariantSchema));

export const updateFlagSchema = z.object({
	key: z.string().min(1).optional(),
	displayName: z.string().min(1).optional(),
	type: flagTypeSchema.optional(),
	description: z.string().nullable().optional(),
	group: z.string().nullable().optional(),
	defaultValues: envValuesSchema.optional(),
	variants: flagVariantsSchema.optional(),
	availableToWeb: z.boolean().optional(),
	archived: z.boolean().optional(),
});

// Test and rollout keys are immutable after creation (like flag keys): the
// published artifact references them by key from flag variants, so none of the
// update schemas accept `key`. Zod strips it from the body.
export const updateTestSchema = z.object({
	name: z.string().min(1).optional(),
	description: z.string().nullable().optional(),
	conditions: z.array(conditionSchema).optional(),
	variants: checkedTestVariants.optional(),
	flagIds: z.array(z.string()).optional(),
	archived: z.boolean().optional(),
});

export const updateRolloutSchema = z.object({
	name: z.string().min(1).optional(),
	description: z.string().nullable().optional(),
	conditions: z.array(conditionSchema).optional(),
	percentage: z.number().int().min(0).max(100).optional(),
	rolloutValues: rolloutValuesSchema.optional(),
	flagIds: z.array(z.string()).optional(),
	archived: z.boolean().optional(),
});

export const updateTestRolloutSchema = z.object({
	name: z.string().min(1).optional(),
	description: z.string().nullable().optional(),
	group: z.string().nullable().optional(),
	conditions: z.array(conditionSchema).optional(),
	flagIds: z.array(z.string()).optional(),
	// Opaque JSON blobs written straight to Prisma; typed loosely so `x || null`
	// stays assignable to the nullable Json column input.
	variants: checkedTestVariants.optional(),
	rolloutValues: z.any().optional(),
	percentage: z.number().int().min(0).max(100).optional(),
	archived: z.boolean().optional(),
});

// --- Lifecycle schemas -------------------------------------------------------

// POST /api/test-rollouts/[id]/complete. `winner` names the winning group and is
// required for tests (enforced in test-rollout-lifecycle.ts, which knows the
// record's type); rollouts send an empty body.
export const completeTestRolloutSchema = z.object({
	winner: z.string().min(1).optional(),
});

// --- Helper ------------------------------------------------------------------

/**
 * Returns a 400 NextResponse for a Zod validation error, or null if the error
 * is not a Zod error (so the caller can fall through to its 500 handler).
 */
export function zodErrorResponse(error: unknown): NextResponse | null {
	if (error instanceof z.ZodError) {
		return NextResponse.json(
			{ error: 'Invalid request data', details: error.issues },
			{ status: 400 },
		);
	}
	return null;
}
