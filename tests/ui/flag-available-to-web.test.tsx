/**
 * @jest-environment jsdom
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import FlagsPage from '@/app/dashboard/flags/page';
import FlagForm, {
	type FlagFormSubmit,
	type FlagFormValues,
} from '@/components/features/flags/flag-form';
import FlagRow from '@/components/features/flags/flag-row';
import type { DBFlag } from '@/types';

// The per-flag "Available to web" setting: a labelled switch in the create and
// edit forms (off by default), a WEB marker on flag rows, and a filter on the
// flags list.

jest.mock('next/navigation', () => ({
	useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));

jest.mock('@/lib/app-context', () => ({
	useApp: () => ({
		selectedApp: { id: 'app1', identifier: 'com.example.app' },
		loading: false,
	}),
}));

jest.mock('@/lib/changes-context', () => ({
	useChanges: () => ({ markChangesDetected: jest.fn() }),
}));

const mockFetchFlags = jest.fn<Promise<DBFlag[]>, [string]>();
jest.mock('@/lib/api', () => ({
	fetchFlags: (appId: string) => mockFetchFlags(appId),
	fetchTestsAndRolloutsForFlag: () =>
		Promise.resolve({ tests: [], rollouts: [] }),
}));

const noop = () => undefined;

const blank: FlagFormValues = {
	displayName: '',
	key: '',
	type: 'bool',
	description: '',
	group: '',
	availableToWeb: false,
	defaultValues: { development: false, beta: false, production: false },
};

const existing: FlagFormValues = {
	...blank,
	displayName: 'New paywall',
	key: 'new_paywall',
};

function renderForm(
	mode: 'create' | 'edit',
	initial: FlagFormValues,
	onSubmit = jest.fn((_payload: FlagFormSubmit) => undefined),
) {
	render(
		<FlagForm
			mode={mode}
			initial={initial}
			saving={false}
			onSubmit={onSubmit}
			onArchiveToggle={noop}
			onDelete={noop}
		/>,
	);
	return onSubmit;
}

const webSwitch = () =>
	screen.getByRole('switch', { name: 'Available to web' });

function flagRecord(overrides: Partial<DBFlag> & { key: string }): DBFlag {
	return {
		id: `id-${overrides.key}`,
		displayName: `Flag ${overrides.key}`,
		type: 'bool',
		defaultValues: { development: true, beta: false, production: false },
		variants: { development: [], beta: [], production: [] },
		archived: false,
		availableToWeb: false,
		createdAt: '2026-12-01T00:00:00.000Z',
		updatedAt: '2026-12-01T00:00:00.000Z',
		appId: 'app1',
		...overrides,
	};
}

describe('FlagForm: Available to web', () => {
	it('is a labelled switch, off by default, described by its helper text', () => {
		renderForm('create', blank);

		expect(webSwitch()).not.toBeChecked();
		expect(webSwitch()).toHaveAccessibleDescription(
			/Lets your server send this flag.s value to browsers/,
		);
	});

	it('submits the setting with a new flag and previews the artifact marker', () => {
		const onSubmit = renderForm('create', blank);
		fireEvent.change(screen.getByTestId('flag-name'), {
			target: { value: 'New paywall' },
		});
		expect(screen.getByText(/"key": "new_paywall"/)).not.toHaveTextContent(
			'"browser"',
		);

		fireEvent.click(webSwitch());
		expect(webSwitch()).toBeChecked();
		expect(screen.getByText(/"key": "new_paywall"/)).toHaveTextContent(
			'"browser": true',
		);

		fireEvent.click(screen.getByRole('button', { name: /Create flag/ }));
		expect(onSubmit.mock.calls[0][0].availableToWeb).toBe(true);
	});

	it('submits false when a new flag is left off', () => {
		const onSubmit = renderForm('create', blank);
		fireEvent.change(screen.getByTestId('flag-name'), {
			target: { value: 'New paywall' },
		});

		fireEvent.click(screen.getByRole('button', { name: /Create flag/ }));
		expect(onSubmit.mock.calls[0][0].availableToWeb).toBe(false);
	});

	it('counts a toggle as a pending edit, so it can be saved on its own', () => {
		const onSubmit = renderForm('edit', existing);
		const save = screen.getByRole('button', { name: /Save changes/ });
		expect(save).toBeDisabled();

		fireEvent.click(webSwitch());

		expect(screen.getByText('AVAILABLE TO WEB')).toBeInTheDocument();
		expect(save).toBeEnabled();
		fireEvent.click(save);
		expect(onSubmit.mock.calls[0][0].availableToWeb).toBe(true);
	});

	it('shows the stored setting when editing, and turning it off is a change too', () => {
		const onSubmit = renderForm('edit', { ...existing, availableToWeb: true });
		expect(webSwitch()).toBeChecked();

		fireEvent.click(webSwitch());
		fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
		expect(onSubmit.mock.calls[0][0].availableToWeb).toBe(false);
	});

	it('is disabled while the flag is archived', () => {
		renderForm('edit', { ...existing, archived: true });
		expect(webSwitch()).toBeDisabled();
	});
});

describe('FlagRow: web marker', () => {
	it('marks a flag that is available to web, with a spoken label', () => {
		render(
			<FlagRow flag={flagRecord({ key: 'web_flag', availableToWeb: true })} />,
		);
		const marker = screen.getByTestId('flag-web-indicator');
		expect(marker).toHaveTextContent('WEB');
		expect(within(marker).getByText('Available to web')).toBeInTheDocument();
	});

	it('shows no marker on a flag that is not', () => {
		render(<FlagRow flag={flagRecord({ key: 'app_only' })} />);
		expect(screen.queryByTestId('flag-web-indicator')).not.toBeInTheDocument();
	});
});

describe('Flags list: web filter', () => {
	beforeEach(() => {
		mockFetchFlags.mockResolvedValue([
			flagRecord({ key: 'web_flag', availableToWeb: true }),
			flagRecord({ key: 'app_only' }),
		]);
	});

	it('filters the list to flags that are, or are not, available to web', async () => {
		render(<FlagsPage />);
		await screen.findByText('web_flag');
		expect(screen.getByText('app_only')).toBeInTheDocument();

		const filter = screen.getByRole('group', { name: 'Web' });
		const onWeb = within(filter).getByRole('button', {
			name: 'Available to web',
		});
		expect(within(filter).getByRole('button', { name: 'All' })).toHaveAttribute(
			'aria-pressed',
			'true',
		);

		fireEvent.click(onWeb);
		expect(onWeb).toHaveAttribute('aria-pressed', 'true');
		expect(screen.getByText('web_flag')).toBeInTheDocument();
		expect(screen.queryByText('app_only')).not.toBeInTheDocument();

		fireEvent.click(within(filter).getByRole('button', { name: 'Not on web' }));
		expect(screen.queryByText('web_flag')).not.toBeInTheDocument();
		expect(screen.getByText('app_only')).toBeInTheDocument();
	});

	it('says no flags match rather than offering to create the first one', async () => {
		mockFetchFlags.mockResolvedValue([flagRecord({ key: 'app_only' })]);
		render(<FlagsPage />);
		await screen.findByText('app_only');

		fireEvent.click(screen.getByRole('button', { name: 'Available to web' }));

		expect(screen.getByText('No flags match your search')).toBeInTheDocument();
		expect(screen.queryByText('No flags yet')).not.toBeInTheDocument();
	});
});
