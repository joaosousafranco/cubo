import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';

import { aPerson, aSnapshot, aTask } from '../../../test/fixtures';
import { NameCards } from './NameCards';
import { OfficeSelectors } from './OfficeSelectors';
import { TaskTree } from './TaskTree';

const nameCards = new NameCards(
  new OfficeSelectors(new TaskStates()),
  new TaskTree(new OfficeSelectors(new TaskStates())),
);

const ADA = aPerson();

const cardWith = (tasks: TaskView[]) =>
  nameCards.nameCard(
    aSnapshot({ staff: [ADA, aPerson({ id: 'staff-2', name: 'Rui' })], tasks }),
    ADA,
  );

describe('NameCards', () => {
  describe('nameCard', () => {
    it.each([
      ['nothing without work', [], undefined],
      [
        'the task at work',
        [aTask({ title: 'Fix VAT', status: 'working' })],
        { title: 'Fix VAT', state: 'working' },
      ],
      [
        'a task waiting on the user',
        [aTask({ title: 'Fix VAT', status: 'waiting' })],
        { title: 'Fix VAT', state: 'needsYou' },
      ],
      [
        'a turn that ended asking the user',
        [
          aTask({
            title: 'Fix VAT',
            status: 'idle',
            needsReply: [{ text: 'Which?', options: [] }],
          }),
        ],
        { title: 'Fix VAT', state: 'needsYou' },
      ],
      [
        'work ready for review',
        [
          aTask({
            title: 'Fix VAT',
            status: 'idle',
            review: { since: '', summary: '', checks: [] },
          }),
        ],
        { title: 'Fix VAT', state: 'readyForReview' },
      ],
      [
        'failed work',
        [aTask({ title: 'Fix VAT', status: 'failed' })],
        { title: 'Fix VAT', state: 'failed' },
      ],
      [
        'queued work',
        [aTask({ title: 'Fix VAT', status: 'queued' })],
        { title: 'Fix VAT', state: 'queued' },
      ],
      [
        'stopped work',
        [aTask({ title: 'Fix VAT', status: 'stopped' })],
        { title: 'Fix VAT', state: 'stopped' },
      ],
      [
        'only whom a sub-task reports to',
        [
          aTask({ id: 'lead', staffId: 'staff-2', title: 'Ship the cart', status: 'working' }),
          aTask({ title: 'Test the cart', status: 'working', parentTaskId: 'lead' }),
        ],
        { state: 'working', reportsTo: 'Rui' },
      ],
      [
        'whom a lead’s work is with while a colleague has their part',
        [
          aTask({ id: 'lead', title: 'Ship the cart', status: 'idle' }),
          aTask({ id: 'part', staffId: 'staff-2', status: 'working', parentTaskId: 'lead' }),
        ],
        { state: 'working', with: { kind: 'with', name: 'Rui', more: 0 } },
      ],
      [
        'whom a helper waiting for their lead is with',
        [
          aTask({ id: 'lead', staffId: 'staff-2', title: 'Ship the cart', status: 'working' }),
          aTask({ title: 'Test the cart', status: 'idle', parentTaskId: 'lead' }),
        ],
        { state: 'working', with: { kind: 'with', name: 'Rui', more: 0 } },
      ],
      [
        'whom a helper reports to once their part closed, while the task is open',
        [
          aTask({ id: 'lead', staffId: 'staff-2', title: 'Ship the cart', status: 'working' }),
          aTask({ title: 'Test the cart', status: 'closed', parentTaskId: 'lead' }),
        ],
        { state: 'closed', reportsTo: 'Rui' },
      ],
      [
        'a closed part as delivered when its outcome says so',
        [
          aTask({ id: 'lead', staffId: 'staff-2', title: 'Ship the cart', status: 'working' }),
          aTask({
            title: 'Test the cart',
            status: 'closed',
            parentTaskId: 'lead',
            outcome: 'delivered',
          }),
        ],
        { state: 'delivered', reportsTo: 'Rui' },
      ],
      [
        'nothing for a helper the lead dismissed',
        [
          aTask({ id: 'lead', staffId: 'staff-2', title: 'Ship the cart', status: 'working' }),
          aTask({
            title: 'Test the cart',
            status: 'closed',
            parentTaskId: 'lead',
            dismissedAt: '2026-12-11T10:00:00.000Z',
          }),
        ],
        undefined,
      ],
    ] as const)('shows %s', (_case, tasks, card) => {
      // Act
      const shown = cardWith([...tasks]);

      // Assert
      expect(shown).toEqual(card);
    });
  });
});
