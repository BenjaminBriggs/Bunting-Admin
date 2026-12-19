// The flag routes accept, validate, store and return the "Available to web"
// setting (`availableToWeb`), and record changes to it in the activity trail.
// Prisma and the activity log are mocked; integration/flags.route.test.ts covers
// the same routes against a real database.

interface StoredFlag {
	id: string;
	appId: string;
	key: string;
	type: string;
	archived: boolean;
	availableToWeb: boolean;
	firstPublishedAt: Date | null;
	lastPublishedAt: Date | null;
	archivedAt: Date | null;
}

interface ActivityCall {
	action: string;
	entityType: string;
	summary?: string;
	changes?: Record<string, unknown>;
}

const mockFindUnique = jest.fn<Promise<StoredFlag | null>, unknown[]>();
const mockCreate = jest.fn<
	Promise<StoredFlag>,
	[{ data: Record<string, unknown> }]
>();
const mockUpdate = jest.fn<
	Promise<StoredFlag>,
	[{ data: Record<string, unknown> }]
>();
const mockLogActivity = jest.fn<Promise<void>, [ActivityCall]>();

jest.mock('@/lib/db', () => ({
	prisma: {
		flag: {
			findUnique: (...args: unknown[]) => mockFindUnique(...args),
			create: (args: { data: Record<string, unknown> }) => mockCreate(args),
			update: (args: { data: Record<string, unknown> }) => mockUpdate(args),
		},
	},
}));

jest.mock('@/lib/activity-log', () => ({
	actorFromHeaders: () => Promise.resolve('dev@example.com'),
	logActivity: (input: ActivityCall) => mockLogActivity(input),
}));

jest.mock('@/lib/logger', () => ({
	logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
}));

// Imported after the jest.mock calls so the mocked dependencies register first.
// eslint-disable-next-line import/first -- jest.mock must register before import
import { NextRequest } from 'next/server';
// eslint-disable-next-line import/first -- jest.mock must register before import
import { PUT } from '@/app/api/flags/[id]/route';
// eslint-disable-next-line import/first -- jest.mock must register before import
import { POST } from '@/app/api/flags/route';

const createBody = {
	key: 'checkout/new_paywall',
	displayName: 'New paywall',
	type: 'bool',
	defaultValues: { development: true, beta: false, production: false },
	appId: 'app1',
};

function stored(overrides: Partial<StoredFlag> = {}): StoredFlag {
	return {
		id: 'flag1',
		appId: 'app1',
		key: 'checkout/new_paywall',
		type: 'BOOL',
		archived: false,
		availableToWeb: false,
		firstPublishedAt: null,
		lastPublishedAt: null,
		archivedAt: null,
		...overrides,
	};
}

function postReq(body: unknown): NextRequest {
	return new NextRequest('http://local/api/flags', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body),
	});
}

function putReq(body: unknown): NextRequest {
	return new NextRequest('http://local/api/flags/flag1', {
		method: 'PUT',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body),
	});
}

const params = { params: Promise.resolve({ id: 'flag1' }) };

beforeEach(() => {
	mockFindUnique.mockReset();
	mockCreate.mockReset();
	mockUpdate.mockReset();
	mockLogActivity.mockReset();
	mockLogActivity.mockResolvedValue(undefined);
	// Echo the written data back as the stored row, like Prisma would.
	mockCreate.mockImplementation(({ data }) =>
		Promise.resolve(stored(data as Partial<StoredFlag>)),
	);
});

describe('POST /api/flags availableToWeb', () => {
	beforeEach(() => {
		mockFindUnique.mockResolvedValue(null); // key not taken
	});

	it('stores false when the request leaves it out', async () => {
		const res = await POST(postReq(createBody));

		expect(res.status).toBe(201);
		expect(mockCreate.mock.calls[0][0].data.availableToWeb).toBe(false);
		const json = (await res.json()) as { availableToWeb: boolean };
		expect(json.availableToWeb).toBe(false);
		expect(mockLogActivity.mock.calls[0][0]).toMatchObject({
			action: 'create',
			summary: 'Created flag checkout/new_paywall',
		});
		expect(mockLogActivity.mock.calls[0][0].changes).toBeUndefined();
	});

	it('stores, returns and logs true when the request opts in', async () => {
		const res = await POST(postReq({ ...createBody, availableToWeb: true }));

		expect(res.status).toBe(201);
		expect(mockCreate.mock.calls[0][0].data.availableToWeb).toBe(true);
		const json = (await res.json()) as { availableToWeb: boolean };
		expect(json.availableToWeb).toBe(true);
		expect(mockLogActivity.mock.calls[0][0]).toMatchObject({
			action: 'create',
			entityType: 'flag',
			summary: 'Created flag checkout/new_paywall, available to web',
			changes: { after: { availableToWeb: true } },
		});
	});

	it('rejects a non-boolean with the validation error envelope', async () => {
		const res = await POST(postReq({ ...createBody, availableToWeb: 'yes' }));

		expect(res.status).toBe(400);
		const json = (await res.json()) as {
			error: string;
			details: Array<{ path: string[] }>;
		};
		expect(json.error).toBe('Invalid request data');
		expect(json.details[0].path).toEqual(['availableToWeb']);
		expect(mockCreate).not.toHaveBeenCalled();
	});
});

describe('PUT /api/flags/[id] availableToWeb', () => {
	it('turns the setting on and records a before/after in the trail', async () => {
		mockFindUnique.mockResolvedValue(stored());
		mockUpdate.mockResolvedValue(stored({ availableToWeb: true }));

		const res = await PUT(putReq({ availableToWeb: true }), params);

		expect(res.status).toBe(200);
		expect(mockUpdate.mock.calls[0][0].data).toEqual({ availableToWeb: true });
		const json = (await res.json()) as { availableToWeb: boolean };
		expect(json.availableToWeb).toBe(true);
		expect(mockLogActivity.mock.calls[0][0]).toMatchObject({
			action: 'update',
			entityType: 'flag',
			summary: 'Updated flag checkout/new_paywall: made available to web',
			changes: {
				before: { availableToWeb: false },
				after: { availableToWeb: true },
			},
		});
	});

	it('turns the setting off', async () => {
		mockFindUnique.mockResolvedValue(stored({ availableToWeb: true }));
		mockUpdate.mockResolvedValue(stored({ availableToWeb: false }));

		await PUT(putReq({ availableToWeb: false }), params);

		expect(mockLogActivity.mock.calls[0][0]).toMatchObject({
			action: 'update',
			summary: 'Updated flag checkout/new_paywall: no longer available to web',
			changes: {
				before: { availableToWeb: true },
				after: { availableToWeb: false },
			},
		});
	});

	it('logs an edit-form save as an update even though it echoes archived: false', async () => {
		mockFindUnique.mockResolvedValue(stored());
		mockUpdate.mockResolvedValue(stored({ availableToWeb: true }));

		await PUT(
			putReq({
				key: 'checkout/new_paywall',
				type: 'bool',
				displayName: 'New paywall',
				availableToWeb: true,
				archived: false,
			}),
			params,
		);

		expect(mockLogActivity.mock.calls[0][0].action).toBe('update');
	});

	it('adds no web change to the trail when the setting is resent unchanged', async () => {
		mockFindUnique.mockResolvedValue(stored({ availableToWeb: true }));
		mockUpdate.mockResolvedValue(stored({ availableToWeb: true }));

		await PUT(putReq({ displayName: 'Renamed', availableToWeb: true }), params);

		expect(mockLogActivity.mock.calls[0][0]).toMatchObject({
			action: 'update',
			summary: 'Updated flag checkout/new_paywall',
		});
		expect(mockLogActivity.mock.calls[0][0].changes).toBeUndefined();
	});

	it('refuses to change the setting on an archived flag', async () => {
		mockFindUnique.mockResolvedValue(stored({ archived: true }));

		const res = await PUT(putReq({ availableToWeb: true }), params);

		expect(res.status).toBe(409);
		expect(mockUpdate).not.toHaveBeenCalled();
	});

	it('rejects a non-boolean with the validation error envelope', async () => {
		const res = await PUT(putReq({ availableToWeb: 'true' }), params);

		expect(res.status).toBe(400);
		const json = (await res.json()) as { error: string };
		expect(json.error).toBe('Invalid request data');
		expect(mockUpdate).not.toHaveBeenCalled();
	});
});
