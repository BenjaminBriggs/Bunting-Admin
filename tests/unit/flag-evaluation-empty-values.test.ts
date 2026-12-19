import {
	evaluateCondition,
	type EvaluationContext,
	type UserAttributes,
} from '@/lib/flag-evaluation';
import type { Condition } from '@/types';

const ctx = (userAttributes: UserAttributes): EvaluationContext => ({
	environment: 'production',
	localId: 'user-1',
	userAttributes,
});

// An empty context value counts as missing, so a condition on it never
// matches: not the negative operators, and not a version compared as 0.
describe('evaluateCondition: an empty value is a missing one', () => {
	it.each<[string, Condition, UserAttributes]>([
		[
			'not_in on an empty region',
			{ type: 'region', operator: 'not_in', values: ['CN'] },
			{ region: '' },
		],
		[
			'in that lists "" on an empty language',
			{ type: 'language', operator: 'in', values: ['en', ''] },
			{ language: '' },
		],
		[
			'less_than on an empty app_version',
			{ type: 'app_version', operator: 'less_than', values: ['2.0'] },
			{ app_version: '' },
		],
		[
			'does_not_equals on an empty build_number',
			{ type: 'build_number', operator: 'does_not_equals', values: ['100'] },
			{ build_number: '' },
		],
		[
			'a reserved attribute whose value is empty',
			{
				type: 'custom_attribute',
				operator: 'custom',
				values: ['manufacturer', 'google', ''],
			},
			{ reserved_attributes: { manufacturer: '' } },
		],
	])('%s never matches', (_name, condition, attributes) => {
		expect(evaluateCondition(condition, ctx(attributes))).toBe(false);
	});

	it('still matches the same conditions when the value is present', () => {
		expect(
			evaluateCondition(
				{ type: 'region', operator: 'not_in', values: ['CN'] },
				ctx({ region: 'GB' }),
			),
		).toBe(true);
		expect(
			evaluateCondition(
				{
					type: 'custom_attribute',
					operator: 'custom',
					values: ['manufacturer', 'google', ''],
				},
				ctx({ reserved_attributes: { manufacturer: 'google' } }),
			),
		).toBe(true);
	});
});
