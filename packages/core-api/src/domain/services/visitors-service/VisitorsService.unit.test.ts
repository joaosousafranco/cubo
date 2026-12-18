import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

import {
  aHarness,
  anAgentType,
  anAnyHarnessAgentType,
  aStaffMember,
  aTask,
} from '../../../../test/builders';
import { flush, testOffice } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { HarnessUnavailableFailure } from '../../models/HarnessUnavailableFailure';
import { StorageFailure } from '../../models/StorageFailure';
import { VisitorFailure } from '../../models/VisitorFailure';
import { LOOK_AGAIN_MS } from './VisitorsService';

const STORAGE = new StorageFailure('disk full');
const OUTSIDE = {
  sessionId: 'outside-1',
  title: 'Tidy the cart',
  updatedAt: '2026-12-11T09:00:00.000Z',
};

function officeWithVisitors(options: Parameters<typeof testOffice>[0] = {}) {
  const office = testOffice(options);
  office.runtime.listings['harness-1'] = Ok({
    sessions: [
      { sessionId: 'outside-2' },
      OUTSIDE,
      { sessionId: 'task-session' },
      { sessionId: 'chat-session' },
    ],
    resumable: true,
  });
  return office;
}

describe('VisitorsService', () => {
  describe('looking at the door', () => {
    it('lists the sessions the floor’s harnesses keep for its folder that the office did not start, latest first', async () => {
      // Arrange
      const office = officeWithVisitors({
        tasks: [aTask({ sessionId: 'task-session' }), aTask({ id: 'task-2' })],
        chats: [
          {
            id: 'c1',
            floorId: 'floor-1',
            title: 'Ask',
            sessionId: 'chat-session',
            startedAt: TEST_NOW,
            updatedAt: TEST_NOW,
          },
        ],
      });
      await office.chats.load();
      await office.tasksService.recover();

      // Act
      const [visitors] = await office.visitors.look('floor-1');

      // Assert
      expect({
        visitors,
        listed: office.runtime.listed,
        all: office.visitors.list(),
        changed: office.events.ofType('office.changed').length,
      }).toEqual({
        visitors: [
          { ...OUTSIDE, floorId: 'floor-1', harnessId: 'harness-1', canMoveIn: true },
          { sessionId: 'outside-2', floorId: 'floor-1', harnessId: 'harness-1', canMoveIn: true },
        ],
        listed: ['harness-1:/work/orders-api'],
        all: visitors,
        changed: 1,
      });
    });

    it('looks again only after a minute unless asked, and shares a look under way', async () => {
      // Arrange
      const office = officeWithVisitors();
      await office.visitors.look('floor-1');

      // Act
      await office.visitors.look('floor-1');
      await office.visitors.look('floor-1', true);
      office.clock.set(new Date(Date.parse(TEST_NOW) + LOOK_AGAIN_MS).toISOString());
      await Promise.all([office.visitors.look('floor-1'), office.visitors.look('floor-1')]);

      // Assert
      expect(office.runtime.listed).toHaveLength(3);
    });

    it('skips a harness that is gone or does not answer, and asks nobody on a floor without people', async () => {
      // Arrange
      const office = officeWithVisitors({
        agentTypes: [
          anAgentType(),
          anAgentType({ id: 'tester', harnessId: 'gone' }),
          anAgentType({ id: 'pilot', harnessId: 'h2' }),
        ],
        harnesses: [aHarness(), aHarness({ id: 'h2' })],
        staff: [
          aStaffMember(),
          aStaffMember({ id: 's2', agentTypeId: 'tester' }),
          aStaffMember({ id: 's3', agentTypeId: 'pilot' }),
        ],
      });
      office.runtime.listings['harness-1'] = Fail(
        new HarnessUnavailableFailure('harness-1', 'down'),
      );
      office.runtime.listings.h2 = Ok({ sessions: [{ sessionId: 'outside-3' }], resumable: false });

      // Act
      const [visitors] = await office.visitors.look('floor-1');
      const empty = testOffice({ staff: [] });
      const [none] = await empty.visitors.look('floor-1');

      // Assert
      expect({ visitors, none, asked: empty.runtime.listed }).toEqual({
        visitors: [
          { sessionId: 'outside-3', floorId: 'floor-1', harnessId: 'h2', canMoveIn: false },
        ],
        none: [],
        asked: [],
      });
    });

    it('refuses a floor that is not there', async () => {
      // Arrange
      const office = officeWithVisitors();

      // Act
      const [, failure] = await office.visitors.look('nope');

      // Assert
      expect(failure).toEqual(new FloorNotFoundFailure('nope'));
    });

    it.each([
      ['floors', 'get'],
      ['staff', 'list'],
      ['agentTypes', 'list'],
    ] as const)('reports a storage failure from %s.%s', async (repository, operation) => {
      // Arrange
      const office = officeWithVisitors();
      office[repository].failOn(operation, STORAGE);

      // Act
      const [, failure] = await office.visitors.look('floor-1');

      // Assert
      expect(failure).toEqual(STORAGE);
    });
  });

  describe('moving in', () => {
    it('turns a visitor into a task for a person of the type, which picks its session up in the floor’s folder', async () => {
      // Arrange
      const office = officeWithVisitors();
      await office.tasksService.recover();
      await office.visitors.look('floor-1');

      // Act
      const [moved] = await office.visitors.moveIn('floor-1', 'outside-1', 'software-engineer');
      await flush();

      // Assert
      const task = office.tasksService.list()[0];
      expect({
        moved,
        task: [task?.title, task?.sessionId, task?.movedIn, task?.worktree],
        opened: [office.runtime.requests[0]?.resumeSessionId, office.runtime.requests[0]?.cwd],
        left: office.visitors.list().map((visitor) => visitor.sessionId),
      }).toEqual({
        moved: { taskId: task?.id },
        task: ['Tidy the cart', 'outside-1', true, undefined],
        opened: ['outside-1', '/work/orders-api'],
        left: ['outside-2', 'task-session', 'chat-session'],
      });
    });

    it('moves a visitor of the office’s harness in as a type on any harness', async () => {
      // Arrange
      const office = officeWithVisitors({ agentTypes: [anAnyHarnessAgentType()] });
      await office.visitors.look('floor-1');

      // Act
      const [moved] = await office.visitors.moveIn('floor-1', 'outside-1', 'software-engineer');

      // Assert
      expect(moved?.taskId).toBeDefined();
    });

    it('refuses a visitor no longer at the door, one its harness cannot pick up, or a type of another harness', async () => {
      // Arrange
      const office = officeWithVisitors({
        agentTypes: [anAgentType(), anAgentType({ id: 'pilot', harnessId: 'h2' })],
        harnesses: [aHarness(), aHarness({ id: 'h2' })],
        staff: [aStaffMember(), aStaffMember({ id: 's2', agentTypeId: 'pilot' })],
      });
      office.runtime.listings.h2 = Ok({ sessions: [{ sessionId: 'stuck' }], resumable: false });
      await office.visitors.look('floor-1');

      // Act
      const failures = await Promise.all([
        office.visitors.moveIn('floor-1', 'gone', 'software-engineer'),
        office.visitors.moveIn('floor-1', 'stuck', 'pilot'),
        office.visitors.moveIn('floor-1', 'outside-1', 'pilot'),
        office.visitors.moveIn('floor-1', 'outside-1', 'nope'),
      ]);

      // Assert
      expect(failures.map(([, failure]) => failure)).toEqual([
        new VisitorFailure('That session is no longer at the door. Look again.'),
        new VisitorFailure('Its harness cannot pick that session up again.'),
        new VisitorFailure('A visitor moves in as an agent type that works on its own harness.'),
        new VisitorFailure('A visitor moves in as an agent type that works on its own harness.'),
      ]);
    });

    it('reports a type that does not read and a task that does not start', async () => {
      // Arrange
      const office = officeWithVisitors();
      await office.visitors.look('floor-1');
      office.agentTypes.failOn('get', STORAGE);

      // Act
      const [, unread] = await office.visitors.moveIn('floor-1', 'outside-1', 'software-engineer');
      const other = officeWithVisitors();
      await other.visitors.look('floor-1');
      other.staff.failOn('list', STORAGE);
      const [, unstarted] = await other.visitors.moveIn(
        'floor-1',
        'outside-1',
        'software-engineer',
      );

      // Assert
      expect([unread, unstarted]).toEqual([STORAGE, STORAGE]);
    });
  });
});
