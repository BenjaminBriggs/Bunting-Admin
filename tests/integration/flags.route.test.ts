import { NextRequest } from 'next/server';
import { PUT } from '@/app/api/flags/[id]/route';
import { POST } from '@/app/api/flags/route';
import { prisma } from '@/lib/db';

describe('flags route', () => {
	test('creates a flag', async () => {
		const app = await prisma.app.create({
			data: {
				name: 'Test App',
				identifier: `app-${Date.now()}`,
				artifactUrl: 'https://example.com/config.json',
				publicKeys: [
					{
						kid: 'test-key-1',
						pem: '-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtestkey\n-----END PUBLIC KEY-----',
					},
				],
				fetchPolicy: {
					min_interval_seconds: 60,
					hard_ttl_days: 7,
				},
				storageConfig: {
					bucket: 'test-bucket',
					region: 'us-east-1',
				},
			},
		});

		const req = new NextRequest('http://local/api/flags', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				key: 'new-flag',
				displayName: 'New Flag',
				type: 'bool',
				description: 'flag created in test',
				defaultValues: {
					development: true,
					beta: false,
					production: false,
				},
				appId: app.id,
			}),
		});

		const res = await POST(req);
		expect(res.ok).toBe(true);
		expect(res.status).toBe(201);

		const json = (await res.json()) as {
			key: string;
			appId: string;
			variants: { development: unknown[] };
		};
		expect(json.key).toBe('new-flag');
		expect(json.appId).toBe(app.id);
		expect(json.variants.development).toEqual([]);
	});

	test('creates flags off for web by default, and toggles the setting', async () => {
		const app = await prisma.app.create({
			data: {
				name: 'Web App',
				identifier: `app-web-${Date.now()}`,
				artifactUrl: 'https://example.com/config.json',
				publicKeys: [],
				fetchPolicy: { min_interval_seconds: 60, hard_ttl_days: 7 },
				storageConfig: {},
			},
		});
		const create = (body: Record<string, unknown>) =>
			POST(
				new NextRequest('http://local/api/flags', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({
						displayName: 'Flag',
						type: 'bool',
						defaultValues: {
							development: true,
							beta: false,
							production: false,
						},
						appId: app.id,
						...body,
					}),
				}),
			);

		const offRes = await create({ key: 'app_only' });
		const off = (await offRes.json()) as { availableToWeb: boolean };
		expect(off.availableToWeb).toBe(false);

		const onRes = await create({ key: 'web_flag', availableToWeb: true });
		const on = (await onRes.json()) as { id: string; availableToWeb: boolean };
		expect(on.availableToWeb).toBe(true);

		const putRes = await PUT(
			new NextRequest(`http://local/api/flags/${on.id}`, {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ availableToWeb: false }),
			}),
			{ params: Promise.resolve({ id: on.id }) },
		);
		expect(putRes.status).toBe(200);
		const stored = await prisma.flag.findUniqueOrThrow({
			where: { id: on.id },
		});
		expect(stored.availableToWeb).toBe(false);

		const trail = await prisma.activityLog.findFirstOrThrow({
			where: { entityType: 'flag', entityId: on.id, action: 'update' },
		});
		expect(trail.summary).toBe(
			'Updated flag web_flag: no longer available to web',
		);
		expect(trail.changes).toEqual({
			before: { availableToWeb: true },
			after: { availableToWeb: false },
		});
	});
});
