import type { FloorChatView } from '@cubo/contract/contract/OfficeSnapshot';
import { Compaction } from '@cubo/contract/kernel/Compaction';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';

import { aPerson, aSnapshot, aTask, NOW } from '../../../test/fixtures';
import { OfficeSelectors } from './OfficeSelectors';
import { PersonContexts } from './PersonContexts';

const personContexts = new PersonContexts(new OfficeSelectors(new TaskStates()), new Compaction());

const ADA = aPerson();
const record = { at: NOW, reason: 'between-turns', before: 160_000, after: 30_000 } as const;

const aChat = (overrides: Partial<FloorChatView> = {}): FloorChatView => ({
  id: 'chat-1',
  floorId: 'floor-1',
  title: 'Ideas',
  staffId: ADA.id,
  startedAt: NOW,
  updatedAt: NOW,
  working: false,
  ...overrides,
});

describe('PersonContexts', () => {
  describe('personContext', () => {
    it('reads the context of the task the name card follows', () => {
      // Arrange
      const task = aTask({
        status: 'working',
        usage: { used: 350_000, size: 1_000_000 },
        compactions: [record],
        cache: { read: 90, input: 100 },
        compacting: true,
      });

      // Act
      const context = personContexts.personContext(aSnapshot({ staff: [ADA], tasks: [task] }), ADA);

      // Assert
      expect(context).toEqual({
        usage: { used: 350_000, size: 1_000_000 },
        fill: 35,
        tone: 'danger',
        compactions: [record],
        cache: { read: 90, input: 100 },
        compacting: true,
      });
    });

    it('reads the person’s latest floor chat when they have no task', () => {
      // Arrange
      const chats = [
        aChat({ id: 'mid', updatedAt: '2026-12-11T09:15:00.000Z', usage: { used: 15, size: 100 } }),
        aChat({ id: 'old', updatedAt: '2026-12-11T09:00:00.000Z', usage: { used: 10, size: 100 } }),
        aChat({ id: 'new', updatedAt: '2026-12-11T09:30:00.000Z', usage: { used: 20, size: 100 } }),
        aChat({
          id: 'other',
          staffId: 'staff-9',
          updatedAt: '2026-12-11T09:45:00.000Z',
          usage: { used: 90, size: 100 },
        }),
      ];

      // Act
      const context = personContexts.personContext(
        aSnapshot({ staff: [ADA], floorChats: chats }),
        ADA,
      );

      // Assert
      expect(context).toEqual({
        usage: { used: 20, size: 100 },
        fill: 20,
        tone: 'normal',
        compactions: [],
        compacting: false,
      });
    });

    it('counts the compactions of every session the person held, oldest first, whichever one the card follows', () => {
      // Arrange
      const first = { ...record, at: '2026-12-11T08:00:00.000Z' };
      const second = { ...record, at: '2026-12-11T08:30:00.000Z' };
      const third = { ...record, at: '2026-12-11T09:00:00.000Z' };
      const tasks = [
        aTask({ id: 'now', status: 'working', usage: { used: 10, size: 100 } }),
        aTask({ id: 'earlier', status: 'closed', compactions: [third, first] }),
        aTask({ id: 'someone-else', staffId: 'staff-9', status: 'working', compactions: [record] }),
      ];
      const chats = [aChat({ compactions: [second] })];

      // Act
      const context = personContexts.personContext(
        aSnapshot({ staff: [ADA], tasks, floorChats: chats }),
        ADA,
      );

      // Assert
      expect(context?.compactions).toEqual([first, second, third]);
    });

    it.each([
      ['no session', aSnapshot({ staff: [ADA] })],
      ['a task with no usage', aSnapshot({ staff: [ADA], tasks: [aTask({ status: 'working' })] })],
      [
        'a window the harness did not give',
        aSnapshot({
          staff: [ADA],
          tasks: [aTask({ status: 'working', usage: { used: 10, size: 0 } })],
        }),
      ],
    ])('is nothing with %s', (_case, snapshot) => {
      // Act
      const context = personContexts.personContext(snapshot, ADA);

      // Assert
      expect(context).toBeUndefined();
    });
  });

  describe('contextFreed', () => {
    it('adds what each compaction brought the context down by, leaving out the ones with no size after', () => {
      // Act
      const freed = personContexts.contextFreed([
        record,
        { ...record, after: undefined, before: 500_000 },
        { ...record, before: 90_000, after: 40_000 },
      ]);

      // Assert
      expect(freed).toBe(180_000);
    });
  });

  describe('agoLabel', () => {
    it.each([
      [12 * 60_000, 'en', '12 minutes ago'],
      [3 * 3_600_000, 'en', '3 hours ago'],
      [2 * 86_400_000, 'en', '2 days ago'],
      [12 * 60_000, 'pt-PT', 'há 12 minutos'],
    ])('says %d ms ago in %s as %s', (ms, language, label) => {
      // Act
      const said = personContexts.agoLabel(ms, language);

      // Assert
      expect(said).toBe(label);
    });
  });
});
