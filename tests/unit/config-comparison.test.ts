import {
	type ConfigArtifact,
	getConfigChanges,
	hasConfigChanges,
} from '@/lib/config-comparison';

// Toggling a flag's "Available to web" setting changes only its `browser`
// marker in the generated artifact. That must count as an unpublished change
// (the changes context and the publish page both diff generated against
// published) and read as the setting, not as a raw key.

const env = (value: boolean) => ({ default: value, variants: [] });

function artifact(flag: Record<string, unknown>): ConfigArtifact {
	return {
		schema_version: 1,
		config_version: '2026-12-19.1',
		published_at: '2026-12-19T00:00:00.000Z',
		app_identifier: 'com.example.app',
		flags: {
			checkout: {
				type: 'bool',
				description: '',
				development: env(true),
				beta: env(false),
				production: env(false),
				...flag,
			},
		},
		tests: {},
		rollouts: {},
	};
}

describe('config comparison: available to web', () => {
	it('reports turning the setting on as an unpublished flag change', () => {
		const published = artifact({});
		const current = artifact({ browser: true });

		expect(hasConfigChanges(current, published)).toBe(true);
		expect(getConfigChanges(current, published)).toEqual([
			{
				type: 'flag',
				action: 'modified',
				key: 'checkout',
				name: 'Flag: checkout',
				details: ['Available to web: off → on'],
			},
		]);
	});

	it('reports turning the setting off', () => {
		const published = artifact({ browser: true });
		const current = artifact({});

		expect(hasConfigChanges(current, published)).toBe(true);
		expect(getConfigChanges(current, published)[0].details).toEqual([
			'Available to web: on → off',
		]);
	});

	it('reports nothing once the published artifact carries the same setting', () => {
		const published = artifact({ browser: true });
		const current = artifact({ browser: true });

		expect(hasConfigChanges(current, published)).toBe(false);
		expect(getConfigChanges(current, published)).toEqual([]);
	});

	it('lists only the environments that actually changed', () => {
		const published = artifact({});
		const current = artifact({ browser: true, beta: env(true) });

		expect(getConfigChanges(current, published)[0].details).toEqual([
			'Changed: beta ({"default":false,"variants":[]} → {"default":true,"variants":[]})',
			'Available to web: off → on',
		]);
	});
});
