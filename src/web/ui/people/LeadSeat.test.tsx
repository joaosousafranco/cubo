import { screen, within } from '@testing-library/react';

import type { LeadEntry } from '#shared/kernel/Lead';

import { aFloor, aPerson, aSnapshot } from '../../test/fixtures';
import { renderWithOffice } from '../../test/renderWithOffice';
import { LeadSeat } from './LeadSeat';

const SINCE = '2026-12-01T10:00:00.000Z';
const ADA = aPerson();
const RUI = aPerson({ id: 'staff-2', name: 'Rui' });

const entry = (overrides: Partial<LeadEntry>): LeadEntry => ({
  id: `e-${overrides.kind}-${overrides.taskId ?? ''}`,
  floorId: 'floor-1',
  at: SINCE,
  kind: 'seated',
  leadId: 'staff-2',
  leadName: 'Rui',
  ...overrides,
});

const LOG: LeadEntry[] = [
  entry({ kind: 'proposed', taskId: 't1', text: 'Round VAT per line.' }),
  entry({ kind: 'answered', taskId: 't1', taskTitle: 'Fix VAT', staffId: 'staff-1' }),
  entry({ kind: 'passed', taskId: 't2', taskTitle: 'Brief', staffId: 'staff-9', text: '1/2' }),
  entry({ kind: 'gave', taskId: 't3', taskTitle: 'Snake', staffId: 'staff-9', text: 'Eva' }),
  entry({ kind: 'gave', taskId: 't4', taskTitle: 'Queue me' }),
  entry({ kind: 'left', leadName: 'Marta' }),
];

describe('LeadSeat', () => {
  it('shows the lead since when and what the head desk did lately, and steps them down', async () => {
    // Arrange
    const snapshot = aSnapshot({
      floors: [aFloor({ lead: { staffId: 'staff-2', since: SINCE } })],
      staff: [ADA, RUI],
      leadLog: [...LOG, entry({ kind: 'seated', floorId: 'floor-2' })],
    });
    const { user, client } = renderWithOffice(<LeadSeat person={RUI} />, { snapshot });

    // Act
    await user.click(screen.getByRole('button', { name: 'Step down' }));

    // Assert
    expect({
      since: screen.getByText(/^Leads orders-api since/).isConnected,
      history: within(screen.getByRole('list', { name: 'What the head desk did lately' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
      commands: client.commands,
    }).toEqual({
      since: true,
      history: [
        'Rui proposed a rule: Round VAT per line.',
        'Rui answered Ada on “Fix VAT”',
        'Rui passed someone’s questions on “Brief” to you',
        'Rui gave “Snake” to Eva',
        'Rui queued “Queue me”',
        'Marta left the head desk',
      ],
      commands: [{ name: 'floors.setLead', input: { floorId: 'floor-1', staffId: null } }],
    });
  });

  it('seats someone else in the lead’s place, or at an empty desk, with what the seat is for', async () => {
    // Arrange
    const led = aSnapshot({ floors: [aFloor({ lead: { staffId: 'staff-2', since: SINCE } })], staff: [ADA, RUI] });
    const empty = aSnapshot({ staff: [ADA] });
    const { user, client, unmount } = renderWithOffice(<LeadSeat person={ADA} />, { snapshot: led });
    const replaces = screen.getByText('Takes the head desk from Rui.').isConnected;

    // Act
    await user.click(screen.getByRole('button', { name: 'Make floor lead' }));
    unmount();
    renderWithOffice(<LeadSeat person={ADA} />, { snapshot: empty });

    // Assert
    expect({
      replaces,
      about: screen.getByText(/^A lead hands out the work/).isConnected,
      history: screen.queryByRole('list'),
      commands: client.commands,
    }).toEqual({
      replaces: true,
      about: true,
      history: null,
      commands: [{ name: 'floors.setLead', input: { floorId: 'floor-1', staffId: 'staff-1' } }],
    });
  });
});
