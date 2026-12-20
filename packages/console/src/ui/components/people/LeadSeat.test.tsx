import type { LeadEntry } from '@cubo/contract/kernel/Lead';
import { act, screen, within } from '@testing-library/react';

import { aFloor, aPerson, aSnapshot } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import i18n from '../../i18n/i18n';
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
  it('shows the director since when and what the head desk did lately, with no way to step down', () => {
    // Arrange
    const snapshot = aSnapshot({
      floors: [aFloor({ lead: { staffId: 'staff-2', since: SINCE } })],
      staff: [ADA, RUI],
      leadLog: [...LOG, entry({ kind: 'seated', floorId: 'floor-2' })],
    });

    // Act
    renderWithOffice(<LeadSeat person={RUI} />, { snapshot });

    // Assert
    expect({
      buttons: screen.queryAllByRole('button'),
      since: screen.getByText(/^Directs orders-api since/).isConnected,
      history: within(screen.getByRole('list', { name: 'What the head desk did lately' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    }).toEqual({
      buttons: [],
      since: true,
      history: [
        'Rui proposed a rule: Round VAT per line.',
        'Rui answered Ada on “Fix VAT”',
        'Rui passed someone’s questions on “Brief” to you',
        'Rui gave “Snake” to Eva',
        'Rui queued “Queue me”',
        'Marta left the head desk',
      ],
    });
  });

  it('tells what the director did about the leads', () => {
    // Arrange
    const snapshot = aSnapshot({
      floors: [aFloor({ lead: { staffId: 'staff-2', since: SINCE } })],
      staff: [ADA, RUI],
      leadLog: [
        entry({ kind: 'restarted', taskId: 't5', taskTitle: 'Fix VAT', staffId: 'staff-1' }),
        entry({
          kind: 'messaged',
          taskId: 't6',
          taskTitle: 'Fix VAT',
          staffId: 'staff-1',
          text: 'Use staging.',
        }),
        entry({
          kind: 'helped',
          taskId: 't7',
          taskTitle: 'Fix VAT',
          staffId: 'staff-1',
          text: 'failed now',
        }),
        entry({ kind: 'started', taskId: 't8', taskTitle: 'Add a login page' }),
        entry({
          kind: 'conflict',
          taskId: 't9',
          taskTitle: 'Fix VAT',
          text: 'Add VAT reports',
          key: 't9|t3',
        }),
        entry({
          kind: 'contradiction',
          taskId: 't10',
          taskTitle: 'Fix VAT',
          text: 'scn-1, scn-2',
        }),
      ],
    });

    // Act
    renderWithOffice(<LeadSeat person={RUI} />, { snapshot });

    // Assert
    expect(
      within(screen.getByRole('list', { name: 'What the head desk did lately' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Rui restarted “Fix VAT”',
      'Rui wrote to Ada on “Fix VAT”',
      'Rui was told “Fix VAT” looks blocked',
      'Rui started “Add a login page” for you',
      'Rui was told “Fix VAT” overlaps “Add VAT reports”',
      'Rui told “Fix VAT” its change contradicts scn-1, scn-2',
    ]);
  });

  it('seats nobody from a person’s card, and says what the seat is for', () => {
    // Arrange
    const led = aSnapshot({
      floors: [aFloor({ lead: { staffId: 'staff-2', since: SINCE } })],
      staff: [ADA, RUI],
    });

    // Act
    renderWithOffice(<LeadSeat person={ADA} />, { snapshot: led });

    // Assert
    expect({
      buttons: screen.queryAllByRole('button'),
      about: screen.getByText(/^A floor director sits in a department of their own/).isConnected,
      history: screen.queryByRole('list'),
    }).toEqual({ buttons: [], about: true, history: null });
  });

  it('says in Portuguese that the director started a task for you, as a task given by them says', async () => {
    // Arrange
    const snapshot = aSnapshot({
      floors: [aFloor({ lead: { staffId: 'staff-2', since: SINCE } })],
      staff: [ADA, RUI],
      leadLog: [entry({ kind: 'started', taskId: 't5', taskTitle: 'Página de login' })],
    });
    renderWithOffice(<LeadSeat person={RUI} />, { snapshot });

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));

    // Assert
    expect(screen.getByText('Rui começou “Página de login” para si').isConnected).toBe(true);
  });
});
