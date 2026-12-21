import type { SlotsView } from '@cubo/contract/contract/Usage';
import { Ok } from '@jsfsi-core/ts-crossplatform';
import { fireEvent, screen, within } from '@testing-library/react';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, aPerson, aSnapshot, aTask } from '../../../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { SlotsPopover } from './SlotsPopover';

const SLOTS: SlotsView = {
  slots: 2,
  busy: 1,
  waiting: 0,
  suggested: 3,
  reason: 'waits',
  waitedShare: 0.25,
  machine: { cores: 8, memoryGb: 15.6, load: 0.52 },
};

function withSlots(slots: SlotsView): FakeOfficeClient {
  const client = new FakeOfficeClient();
  client.slotsResult = Ok(slots);
  return client;
}

function snapshotWith(maxWorking: number, overrides: Parameters<typeof aSnapshot>[0] = {}) {
  const snapshot = aSnapshot(overrides);
  return { ...snapshot, settings: { ...snapshot.settings, maxWorking } };
}

async function openSlots(options: Parameters<typeof renderWithOffice>[1] = {}) {
  const rendered = renderWithOffice(<SlotsPopover />, {
    route: '/floors/floor-1',
    path: '/floors/:floorId',
    ...options,
  });
  await rendered.user.click(screen.getByRole('button', { name: /slots in use/ }));
  return { ...rendered, panel: await screen.findByRole('region', { name: 'Slots' }) };
}

describe('SlotsPopover', () => {
  it('opens from the count with who is busy and waiting, and changes the slots one at a time', async () => {
    // Arrange
    const snapshot = snapshotWith(2, {
      tasks: [aTask(), aTask({ id: 'queued', staffId: undefined, status: 'queued' })],
    });
    const { user, client, panel } = await openSlots({ snapshot });

    // Act
    await user.click(within(panel).getByRole('button', { name: 'One slot fewer' }));
    await user.click(within(panel).getByRole('button', { name: 'One slot more' }));

    // Assert
    expect({
      scrollsOnItsOwn: panel.className.split(' ').includes('overflow-y-auto'),
      counts: within(panel).getByText(/busy ·/).textContent,
      slots: within(panel).getByRole('status', { name: 'People working at once' }).textContent,
      commands: client.commands,
    }).toEqual({
      scrollsOnItsOwn: true,
      counts: '1 busy · 1 waiting',
      slots: '2',
      commands: [
        { name: 'settings.update', input: { maxWorking: 1 } },
        { name: 'settings.update', input: { maxWorking: 3 } },
      ],
    });
  });

  it('keeps the slots within one and twenty', async () => {
    // Arrange
    const { panel, unmount } = await openSlots({ snapshot: snapshotWith(1) });
    const fewer = within(panel).getByRole('button', { name: 'One slot fewer' });
    const fewerDisabled = fewer.hasAttribute('disabled');
    unmount();

    // Act
    const { panel: full } = await openSlots({ snapshot: snapshotWith(20) });

    // Assert
    expect({
      fewerDisabled,
      moreDisabled: within(full)
        .getByRole('button', { name: 'One slot more' })
        .hasAttribute('disabled'),
    }).toEqual({ fewerDisabled: true, moreDisabled: true });
  });

  it('suggests a count with its reason and the computer behind it, and takes it on Accept', async () => {
    // Arrange
    const { user, client, panel } = await openSlots({
      snapshot: snapshotWith(2),
      client: withSlots(SLOTS),
    });

    // Act
    await user.click(await within(panel).findByRole('button', { name: 'Use 3 slots' }));

    // Assert
    expect({
      suggested: within(panel).getByText('Suggested: 3 slots'),
      reason: within(panel).getByText('Tasks waited for a slot 25% of the time.'),
      machine: within(panel).getByText('This computer: 8 cores, 16 GB, load 0.5'),
      command: client.commands.at(-1),
    }).toEqual({
      suggested: expect.anything(),
      reason: expect.anything(),
      machine: expect.anything(),
      command: { name: 'settings.update', input: { maxWorking: 3 } },
    });
  });

  it.each([
    [
      { reason: 'quiet', usualBusy: 1, suggested: 1 },
      'Usually 1 person works at once, so fewer slots are enough.',
    ],
    [
      { reason: 'quiet', suggested: 1 },
      'Usually 0 people work at once, so fewer slots are enough.',
    ],
    [{ reason: 'waits', waitedShare: undefined }, 'Tasks waited for a slot 0% of the time.'],
    [{ reason: 'learning', suggested: 3 }, /Still learning how this office works/],
    [{ reason: 'machine', suggested: 2 }, 'This computer would carry no more agents at once.'],
  ] as const)('says why it suggests %o', async (changes, reason) => {
    // Act
    const { panel } = await openSlots({
      snapshot: snapshotWith(2),
      client: withSlots({ ...SLOTS, ...changes }),
    });

    // Assert
    expect(await within(panel).findByText(reason)).toBeInTheDocument();
  });

  it('suggests nothing while it is still learning', async () => {
    // Act
    const { panel } = await openSlots({
      snapshot: snapshotWith(2),
      client: withSlots({ ...SLOTS, suggested: 2, reason: 'learning' }),
    });

    // Assert
    expect({
      title: await within(panel).findByText('No suggestion yet'),
      accept: within(panel).queryByRole('button', { name: /^Use/ }),
    }).toEqual({ title: expect.anything(), accept: null });
  });

  it('says the slots fit when the suggestion is the count already set', async () => {
    // Act
    const { panel } = await openSlots({
      snapshot: snapshotWith(2),
      client: withSlots({ ...SLOTS, suggested: 2, reason: 'fits' }),
    });

    // Assert
    expect({
      fit: await within(panel).findByText('Your slots fit'),
      accept: within(panel).queryByRole('button', { name: /^Use/ }),
    }).toEqual({ fit: expect.anything(), accept: null });
  });

  it('shows no suggestion when the office cannot give one, nor after it closes', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    client.slots = async () => {
      await gate;
      return Ok(SLOTS);
    };
    const { panel, unmount } = await openSlots({ client });
    const before = within(panel).queryByText(/Suggested/);

    // Act
    unmount();
    release();
    await gate;

    // Assert
    expect({ before, panel: screen.queryByRole('region', { name: 'Slots' }) }).toEqual({
      before: null,
      panel: null,
    });
  });

  it('switches hiring for the office and for the floor, and the floor’s release', async () => {
    // Arrange
    const snapshot = aSnapshot({ floors: [aFloor({ staffing: { autoHire: true } })] });
    const { user, client, panel } = await openSlots({ snapshot });
    const hiring = within(panel).getByRole('combobox', { name: 'Hire here' });
    const before = (hiring as HTMLSelectElement).value;

    // Act
    await user.click(within(panel).getByRole('switch', { name: 'Hire when everyone is busy' }));
    fireEvent.change(hiring, { target: { value: 'nope' } });
    await user.selectOptions(hiring, 'As the office');
    await user.click(within(panel).getByRole('switch', { name: 'Release people without work' }));

    // Assert
    expect({ before, commands: client.commands }).toEqual({
      before: 'on',
      commands: [
        { name: 'settings.update', input: { autoHire: false } },
        { name: 'floors.setStaffing', input: { floorId: 'floor-1', autoHire: null } },
        { name: 'floors.setStaffing', input: { floorId: 'floor-1', release: false } },
      ],
    });
  });

  it('shows a floor that never hires as such, and one that keeps everyone with the hours held', async () => {
    // Act
    const { panel } = await openSlots({
      snapshot: aSnapshot({ floors: [aFloor({ staffing: { autoHire: false, release: false } })] }),
    });

    // Assert
    expect({
      hiring: (within(panel).getByRole('combobox', { name: 'Hire here' }) as HTMLSelectElement)
        .value,
      hours: within(panel)
        .getByRole('spinbutton', { name: /Keep people/ })
        .hasAttribute('disabled'),
    }).toEqual({ hiring: 'off', hours: true });
  });

  it('keeps people for the hours typed, never fewer than two, saved on Enter or on leaving the field', async () => {
    // Arrange
    const snapshot = aSnapshot({ floors: [aFloor({ staffing: { releaseAfterHours: 12 } })] });
    const { user, client, panel } = await openSlots({ snapshot });
    const hours = within(panel).getByRole('spinbutton', { name: /Keep people/ });

    // Act
    await user.clear(hours);
    await user.type(hours, '1{Enter}');
    const clamped = (hours as HTMLInputElement).value;
    await user.clear(hours);
    await user.type(hours, '9000');
    await user.tab();
    await user.clear(hours);
    await user.tab();

    // Assert
    expect({
      clamped,
      emptied: (hours as HTMLInputElement).value,
      commands: client.commands,
    }).toEqual({
      clamped: '2',
      emptied: '12',
      commands: [
        { name: 'floors.setStaffing', input: { floorId: 'floor-1', releaseAfterHours: 2 } },
        { name: 'floors.setStaffing', input: { floorId: 'floor-1', releaseAfterHours: 2160 } },
      ],
    });
  });

  it('lists the queue with who goes next and why', async () => {
    // Arrange
    const snapshot = snapshotWith(1, {
      staff: [aPerson(), aPerson({ id: 'staff-2', name: 'Rui' })],
      tasks: [
        aTask({ id: 'running' }),
        aTask({
          id: 'a',
          title: 'Beside',
          status: 'queued',
          createdAt: '2026-12-11T09:01:00.000Z',
        }),
        aTask({
          id: 'b',
          title: 'For Rui',
          staffId: 'staff-2',
          status: 'queued',
          createdAt: '2026-12-11T09:02:00.000Z',
        }),
        aTask({
          id: 'c',
          title: 'Anyone',
          staffId: undefined,
          status: 'queued',
          createdAt: '2026-12-11T09:03:00.000Z',
        }),
        aTask({
          id: 'd',
          title: 'Gone',
          staffId: 'gone',
          status: 'queued',
          createdAt: '2026-12-11T09:04:00.000Z',
        }),
        aTask({
          id: 'e',
          title: 'Odd',
          staffId: undefined,
          agentTypeId: 'unknown',
          status: 'queued',
          createdAt: '2026-12-11T09:05:00.000Z',
        }),
      ],
    });

    // Act
    const { panel } = await openSlots({ snapshot });

    // Assert
    expect(
      within(within(panel).getByRole('list', { name: 'Waiting for a slot' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'BesideStarts beside Ada’s other work',
      'For RuiNextGoes to Rui',
      'AnyoneThe first free Software Engineer',
      'GoneGoes to someone',
      'OddThe first free unknown',
    ]);
  });

  it('links to the usage page, and leaves the floor out when there is none', async () => {
    // Arrange
    const { user, panel } = await openSlots({
      snapshot: aSnapshot({ floors: [] }),
      route: '/',
      path: '*',
    });
    const floor = within(panel).queryByRole('group');

    // Act
    await user.click(within(panel).getByRole('link', { name: 'See where the tokens went' }));

    // Assert
    expect({ floor, url: locationSpy.current }).toEqual({ floor: null, url: '/usage' });
  });
});
