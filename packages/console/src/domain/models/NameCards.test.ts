import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';

import { aPerson, aSnapshot, aTask } from '../../../test/fixtures';
import { NameCards } from './NameCards';
import { OfficeSelectors } from './OfficeSelectors';
import { TaskTree } from './TaskTree';

const nameCards = new NameCards(new OfficeSelectors(), new TaskTree(new OfficeSelectors()));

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
        { title: 'Fix VAT', tone: 'work' },
      ],
      [
        'a task waiting on the user',
        [aTask({ title: 'Fix VAT', status: 'waiting' })],
        { title: 'Fix VAT', tone: 'hand' },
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
        { title: 'Fix VAT', tone: 'hand' },
      ],
      [
        'finished work',
        [aTask({ title: 'Fix VAT', status: 'idle' })],
        { title: 'Fix VAT', tone: 'done' },
      ],
      [
        'failed work',
        [aTask({ title: 'Fix VAT', status: 'failed' })],
        { title: 'Fix VAT', tone: 'failed' },
      ],
      [
        'queued work',
        [aTask({ title: 'Fix VAT', status: 'queued' })],
        { title: 'Fix VAT', tone: 'quiet' },
      ],
      [
        'stopped work',
        [aTask({ title: 'Fix VAT', status: 'stopped' })],
        { title: 'Fix VAT', tone: 'quiet' },
      ],
      [
        'only whom a sub-task reports to',
        [
          aTask({ id: 'lead', staffId: 'staff-2', title: 'Ship the cart', status: 'working' }),
          aTask({ title: 'Test the cart', status: 'starting', parentTaskId: 'lead' }),
        ],
        { tone: 'work', reportsTo: 'Rui' },
      ],
      [
        'whom a helper reports to once their part is done, while the task is open',
        [
          aTask({ id: 'lead', staffId: 'staff-2', title: 'Ship the cart', status: 'working' }),
          aTask({ title: 'Test the cart', status: 'closed', parentTaskId: 'lead' }),
        ],
        { tone: 'quiet', reportsTo: 'Rui' },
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
