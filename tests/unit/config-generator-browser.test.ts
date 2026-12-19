// The "Available to web" setting reaches the artifact as a flag-level
// `"browser": true`, emitted only when the setting is on. When it is off the
// key is absent, so artifacts for apps that never opt a flag in are unchanged.

// config-generator imports the shared Prisma client; these tests hand it a stub
// instead, so the real client (and a database) is never needed.
jest.mock('@/lib/db', () => ({ prisma: {} }));

// eslint-disable-next-line import/first -- jest.mock must register before import
import { generateConfigFromDb } from '@/lib/config-generator';

interface StubFlag {
	id: string;
	key: string;
	type: string;
	description: string | null;
	archived: boolean;
	availableToWeb: boolean;
	defaultValues: Record<string, unknown>;
	variants: Record<string, unknown[]>;
}

function flag(overrides: Partial<StubFlag> & { key: string }): StubFlag {
	return {
		id: `id-${overrides.key}`,
		type: 'BOOL',
		description: null,
		archived: false,
		availableToWeb: false,
		defaultValues: { development: true, beta: false, production: false },
		variants: { development: [], beta: [], production: [] },
		...overrides,
	};
}

// generateConfigFromDb only reads `app.findUnique`; the cast stands in for the
// Prisma transaction client at that boundary.
function stubDb(flags: StubFlag[]) {
	const app = {
		id: 'app1',
		identifier: 'com.example.app',
		flags,
		testRollouts: [],
	};
	return {
		app: { findUnique: () => Promise.resolve(app) },
	} as unknown as Parameters<typeof generateConfigFromDb>[1];
}

describe('config generator: available to web', () => {
	it('emits browser: true only on flags that are available to web', async () => {
		const config = await generateConfigFromDb(
			'app1',
			stubDb([
				flag({ key: 'web_flag', availableToWeb: true }),
				flag({ key: 'app_only_flag', availableToWeb: false }),
			]),
		);

		expect(config.flags.web_flag.browser).toBe(true);
		expect('browser' in config.flags.app_only_flag).toBe(false);
	});

	it('leaves the serialized artifact without a browser key when no flag is on', async () => {
		const config = await generateConfigFromDb(
			'app1',
			stubDb([
				flag({ key: 'new_flag' }),
				flag({ key: 'old_flag', archived: true }),
			]),
		);

		expect(JSON.stringify(config)).not.toContain('browser');
	});

	it('sits at flag level, not inside an environment', async () => {
		const config = await generateConfigFromDb(
			'app1',
			stubDb([flag({ key: 'web_flag', availableToWeb: true })]),
		);
		const web = config.flags.web_flag;

		expect(Object.keys(web)).toEqual([
			'type',
			'description',
			'development',
			'beta',
			'production',
			'browser',
		]);
		for (const env of ['development', 'beta', 'production'] as const) {
			expect('browser' in web[env]).toBe(false);
		}
	});

	it('keeps browser on an archived flag alongside deprecated', async () => {
		const config = await generateConfigFromDb(
			'app1',
			stubDb([flag({ key: 'old', archived: true, availableToWeb: true })]),
		);

		expect(config.flags.old.deprecated).toBe(true);
		expect(config.flags.old.browser).toBe(true);
	});
});
