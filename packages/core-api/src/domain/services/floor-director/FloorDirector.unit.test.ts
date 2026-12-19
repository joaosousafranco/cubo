import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { aFloor, anAgentType, aStaffMember, aTask } from '../../../../test/builders';
import { TestModels } from '../../../../test/TestModels';
import { flush, testOffice } from '../../../../test/TestOffice';
import { SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import { FloorHasLeadFailure } from '../../models/FloorHasLeadFailure';
import { InvalidTaskTransitionFailure } from '../../models/InvalidTaskTransitionFailure';
import { QUIET_MS } from '../../models/LeadWatch';
import { NotALeadTaskFailure } from '../../models/NotALeadTaskFailure';
import { NotFloorDirectorFailure } from '../../models/NotFloorDirectorFailure';
import { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
import { FloorLead } from '../floor-lead/FloorLead';
import { DESK_TITLE, FloorDirector } from './FloorDirector';

const models = new TestModels();

const RITA = aStaffMember();
const DORA = aStaffMember({ id: 'staff-9', name: 'Dora', agentTypeId: 'unit-director' });
const ago = (ms: number) => new Date(Date.parse(TEST_NOW) - ms).toISOString();

const FAILED = aTask({
  id: 'lead-1',
  title: 'Fix the bug',
  status: 'failed',
  updatedAt: ago(1000),
  failure: { reason: 'turn', message: 'The agent stopped answering.' },
});
const DESK = aTask({
  id: 'desk',
  staffId: 'staff-9',
  agentTypeId: 'unit-director',
  status: 'idle',
  title: 'Desk',
  desk: true,
});

function office(tasks: readonly Task[], director: string | null = 'staff-9') {
  const built = testOffice({
    floors: [aFloor(director ? { lead: { staffId: director, since: TEST_NOW } } : {})],
    staff: [RITA, DORA],
    agentTypes: [
      anAgentType(),
      anAgentType({ id: 'unit-director', title: 'Unit Director' }),
      anAgentType({ id: 'floor-director', title: 'Floor Director', hidden: true }),
    ],
  });
  for (const task of tasks) built.journal.save(task);
  const send = vi.spyOn(built.tasksService, 'send').mockResolvedValue(Ok(undefined));
  const restart = vi.spyOn(built.tasksService, 'restart').mockResolvedValue(Ok(undefined));
  return { ...built, send, restart };
}

/** The open desks of the floor, by person and first message. */
const desks = (built: ReturnType<typeof office>) =>
  built.journal
    .all()
    .filter((task) => task.desk && task.status !== 'closed')
    .map(({ id, staffId, prompt }) => ({ id, staffId, prompt }));

const helped = (built: ReturnType<typeof office>) =>
  built.lead
    .list()
    .filter((entry) => entry.kind === 'helped')
    .map(({ taskId, text }) => `${taskId} ${text}`);

describe('FloorDirector', () => {
  describe('the watch', () => {
    it('tells the director at their desk once about each blocked lead, and again when it is blocked anew', async () => {
      // Arrange
      const built = office([
        FAILED,
        { ...DESK, id: 'old-desk', createdAt: ago(5000) },
        DESK,
        aTask({ id: 'quiet', status: 'working', updatedAt: ago(QUIET_MS) }),
      ]);

      // Act
      await built.director.watch();
      await built.director.watch();
      built.journal.save({ ...FAILED, updatedAt: ago(10) });
      await built.director.watch();

      // Assert
      expect({ sent: built.send.mock.calls, helped: helped(built) }).toEqual({
        sent: [
          [
            'desk',
            `[Office] Rita's task "Fix the bug" (lead-1) looks blocked: the task failed (The agent stopped answering.). ` +
              'Look with leads_list, help with leads_message or leads_restart, or ask the user.',
          ],
          [
            'desk',
            `[Office] Rita's task "Fix the bug" (quiet) looks blocked: it has been working without a word for 15 minutes. ` +
              'Look with leads_list, help with leads_message or leads_restart, or ask the user.',
          ],
          ['desk', expect.stringContaining('(lead-1) looks blocked: the task failed')],
        ],
        helped: [
          `lead-1 failed ${ago(10)}`,
          `quiet quiet ${ago(QUIET_MS)}`,
          `lead-1 failed ${ago(1000)}`,
        ],
      });
    });

    it('does not tell the director again about a blocked lead after the office restarts', async () => {
      // Arrange
      const built = office([FAILED, DESK]);
      await built.director.watch();
      const restartedLead = new FloorLead(
        built.floors,
        built.staff,
        built.agentTypes,
        built.rules,
        built.leadRecords,
        built.oracle,
        built.events,
        new SequentialIds(),
        built.clock,
        built.staffService,
        models.floorRules,
        models.leadAnswerText,
        built.journal,
        models.taskLifecycle,
      );
      await restartedLead.load();
      const restarted = new FloorDirector(
        restartedLead,
        built.floors,
        built.staff,
        built.journal,
        built.tasksService,
        built.clock,
        models.leadWatch,
        models.taskLifecycle,
      );

      // Act
      await restarted.watch();

      // Assert
      expect(built.send.mock.calls.map(([taskId]) => taskId)).toEqual(['desk']);
    });

    it('opens a desk for a director who has none open, and tells them there', async () => {
      // Arrange
      const built = office([
        { ...FAILED, failure: undefined },
        { ...DESK, status: 'closed' },
      ]);

      // Act
      await built.director.watch();

      // Assert
      const [opened] = desks(built);
      expect({
        desks: desks(built),
        sent: built.send.mock.calls,
        helped: helped(built),
      }).toEqual({
        desks: [{ id: opened?.id, staffId: 'staff-9', prompt: DESK_TITLE }],
        sent: [
          [
            opened?.id,
            `[Office] Rita's task "Fix the bug" (lead-1) looks blocked: the task failed. Look with leads_list, help with leads_message or leads_restart, or ask the user.`,
          ],
        ],
        helped: [`lead-1 failed ${ago(1000)}`],
      });
    });

    it('tells the director at their desk even when they have newer tasks open', async () => {
      // Arrange
      const built = office([
        FAILED,
        DESK,
        { ...DESK, id: 'newer', desk: undefined, createdAt: ago(-5000) },
      ]);

      // Act
      await built.director.watch();

      // Assert
      expect(built.send.mock.calls.map(([taskId]) => taskId)).toEqual(['desk']);
    });

    it('tells again on the next round what it could not tell', async () => {
      // Arrange
      const noDesk = office([FAILED]);
      vi.spyOn(noDesk.tasksService, 'deskOf').mockResolvedValue(Fail(new StorageFailure('disk')));
      const deskFails = office([FAILED, DESK]);
      deskFails.send.mockResolvedValueOnce(Fail(new StorageFailure('disk')));

      // Act
      await noDesk.director.watch();
      await deskFails.director.watch();
      await deskFails.director.watch();

      // Assert
      expect({ noDesk: helped(noDesk), deskFails: deskFails.send.mock.calls.length }).toEqual({
        noDesk: [],
        deskFails: 2,
      });
    });

    it('does nothing on a floor without a director, or whose director left', async () => {
      // Arrange
      const without = office([FAILED, DESK], null);
      const left = office([FAILED, DESK], 'staff-7');

      // Act
      await without.director.watch();
      await left.director.watch();

      // Assert
      expect([without.send.mock.calls, left.send.mock.calls]).toEqual([[], []]);
    });

    it('runs one round at a time, and names a lead by type when the office cannot read its people', async () => {
      // Arrange
      const built = office([FAILED, DESK]);
      built.staff.failOn('list', new StorageFailure('disk'));
      const broken = office([FAILED, DESK]);
      broken.floors.failOn('list', new StorageFailure('disk'));

      // Act
      await Promise.all([built.director.watch(), built.director.watch()]);
      await broken.director.watch();

      // Assert
      expect({
        sent: built.send.mock.calls.map(([, text]) => text.split(' (')[0]),
        broken: broken.send.mock.calls,
      }).toEqual({
        sent: [`[Office] software-engineer's task "Fix the bug"`],
        broken: [],
      });
    });
  });

  describe('the desk', () => {
    it('opens the desk when a director is hired', async () => {
      // Arrange
      const built = office([], null);

      // Act
      const [hired, failure] = await built.director.hire('floor-1');

      // Assert
      expect({
        failure,
        lead: built.floors.find('floor-1')?.lead?.staffId,
        desks: desks(built).map(({ staffId, prompt }) => ({ staffId, prompt })),
      }).toEqual({
        failure: undefined,
        lead: hired?.id,
        desks: [{ staffId: hired?.id, prompt: DESK_TITLE }],
      });
    });

    it('opens one desk when the hire and the watch open it at once', async () => {
      // Arrange
      const built = office([], null);
      const hiring = built.director.hire('floor-1');
      await vi.waitFor(() => expect(built.floors.find('floor-1')?.lead).toBeDefined());

      // Act
      const [[hired]] = await Promise.all([
        hiring,
        built.director.openDesks(),
        built.director.openDesks(),
      ]);

      // Assert
      expect(desks(built).map(({ staffId }) => staffId)).toEqual([hired?.id]);
    });

    it('opens one desk when many ask for it at once', async () => {
      // Arrange
      const built = office([]);

      // Act
      const results = await Promise.all([
        built.director.desk('floor-1'),
        built.director.desk('floor-1'),
        built.director.openDesks(),
      ]);

      // Assert
      const [opened] = desks(built);
      expect({
        desks: desks(built).length,
        given: results.slice(0, 2).map((result) => result?.[0]?.id),
      }).toEqual({ desks: 1, given: [opened?.id, opened?.id] });
    });

    it('opens no desk when the director could not be hired', async () => {
      // Arrange
      const built = office([]);

      // Act
      const [, failure] = await built.director.hire('floor-1');

      // Assert
      expect({ failure, desks: desks(built) }).toEqual({
        failure: new FloorHasLeadFailure('floor-1'),
        desks: [],
      });
    });

    it('opens a desk for a director seated before desks, once, and leaves their seat as it is', async () => {
      // Arrange
      const built = office([aTask({ id: 'older', staffId: 'staff-9', status: 'idle' })]);
      const before = built.floors.find('floor-1');

      // Act
      await built.director.openDesks();
      await built.director.openDesks();

      // Assert
      expect({
        desks: built.journal
          .all()
          .filter((task) => task.desk)
          .map(({ staffId, agentTypeId }) => `${staffId} ${agentTypeId}`),
        floor: built.floors.find('floor-1'),
        dora: built.staff.find('staff-9'),
      }).toEqual({
        desks: ['staff-9 unit-director'],
        floor: before,
        dora: DORA,
      });
    });

    it('gives the open desk, none on a floor without a director, and says when it cannot open one', async () => {
      // Arrange
      const withDesk = office([DESK]);
      const without = office([], null);
      const broken = office([]);
      vi.spyOn(broken.tasksService, 'deskOf').mockResolvedValue(Fail(new StorageFailure('disk')));

      // Act
      const results = [
        await withDesk.director.desk('floor-1'),
        await without.director.desk('floor-1'),
        await broken.director.desk('floor-1'),
      ];

      // Assert
      expect(results.map(([task, failure]) => task?.id ?? failure)).toEqual([
        'desk',
        undefined,
        new StorageFailure('disk'),
      ]);
    });
  });

  describe("the director's tools", () => {
    const PART = aTask({
      id: 'part',
      parentTaskId: 'lead-2',
      staffId: 'staff-1',
      status: 'working',
    });
    const LEAD = aTask({ id: 'lead-2', title: 'Ship it', status: 'idle' });

    it('lists the open lead tasks of the floor, with their parts and why they look blocked', async () => {
      // Arrange
      const built = office([FAILED, LEAD, PART, DESK, aTask({ id: 'done', status: 'closed' })]);

      // Act
      const [view] = await built.director.leads('desk');

      // Assert
      expect({
        floorName: view?.floorName,
        director: view?.director,
        leads: view?.leads.map((each) => ({
          id: each.task.id,
          person: each.person,
          parts: each.parts.map((part) => part.id),
          blocked: each.blocked,
        })),
      }).toEqual({
        floorName: 'orders-api',
        director: 'Dora',
        leads: [
          { id: 'lead-1', person: 'Rita', parts: [], blocked: 'failed' },
          { id: 'lead-2', person: 'Rita', parts: ['part'], blocked: undefined },
        ],
      });
    });

    it('names a lead by type when the office cannot read its people', async () => {
      // Arrange
      const built = office([FAILED, DESK]);
      built.staff.failOn('list', new StorageFailure('disk'));

      // Act
      const [view] = await built.director.leads('desk');

      // Assert
      expect(view?.leads[0]?.person).toBe('software-engineer');
    });

    it('works only for the director', async () => {
      // Arrange
      const built = office([FAILED, DESK]);
      const without = office([FAILED, DESK], null);

      // Act
      const results = [
        await built.director.leads('lead-1'),
        await built.director.leads('gone'),
        await without.director.leads('desk'),
        await built.director.message('lead-1', 'lead-1', 'Hi'),
        await built.director.restart('lead-1', 'lead-1'),
      ];

      // Assert
      expect(results.map(([, failure]) => failure)).toEqual([
        new NotFloorDirectorFailure('lead-1'),
        new NotFloorDirectorFailure('gone'),
        new NotFloorDirectorFailure('desk'),
        new NotFloorDirectorFailure('lead-1'),
        new NotFloorDirectorFailure('lead-1'),
      ]);
    });

    it('messages a lead as the director, and keeps it in the seat log', async () => {
      // Arrange
      const built = office([LEAD, DESK]);

      // Act
      const [task, failure] = await built.director.message(
        'desk',
        'lead-2',
        ' Use the staging data. ',
      );
      await flush();

      // Assert
      expect({
        task: task?.id,
        failure,
        sent: built.send.mock.calls,
        log: built.lead.list().map(({ kind, taskId, text }) => ({ kind, taskId, text })),
      }).toEqual({
        task: 'lead-2',
        failure: undefined,
        sent: [['lead-2', '[Dora, the floor director]  Use the staging data. ']],
        log: [{ kind: 'messaged', taskId: 'lead-2', text: 'Use the staging data.' }],
      });
    });

    it('messages a lead task still waiting for its person', async () => {
      // Arrange
      const { staffId: _nobody, ...waiting } = aTask({ id: 'waiting', status: 'queued' });
      const built = office([waiting, DESK]);

      // Act
      await built.director.message('desk', 'waiting', 'Start with the tests.');

      // Assert
      expect(
        built.lead.list().map(({ kind, taskId, staffId }) => ({ kind, taskId, staffId })),
      ).toEqual([{ kind: 'messaged', taskId: 'waiting', staffId: undefined }]);
    });

    it('restarts a lead’s task, and keeps it in the seat log', async () => {
      // Arrange
      const built = office([FAILED, DESK]);

      // Act
      const [task, failure] = await built.director.restart('desk', 'lead-1');

      // Assert
      expect({
        task: task?.id,
        failure,
        restarted: built.restart.mock.calls,
        log: built.lead.list().map(({ kind, taskId }) => `${kind} ${taskId}`),
      }).toEqual({
        task: 'lead-1',
        failure: undefined,
        restarted: [['lead-1']],
        log: ['restarted lead-1'],
      });
    });

    it('acts only on the floor’s open lead tasks, and says when the office could not', async () => {
      // Arrange
      const built = office([
        FAILED,
        LEAD,
        PART,
        DESK,
        aTask({ id: 'done', status: 'closed' }),
        aTask({ id: 'elsewhere', floorId: 'floor-2' }),
      ]);
      const refused = new InvalidTaskTransitionFailure('lead-2', 'idle', 'restart');
      built.restart.mockResolvedValueOnce(Fail(refused));
      built.send.mockResolvedValueOnce(Fail(new StorageFailure('disk')));

      // Act
      const results = [
        await built.director.message('desk', 'part', 'Hi'),
        await built.director.message('desk', 'desk', 'Hi'),
        await built.director.message('desk', 'done', 'Hi'),
        await built.director.message('desk', 'elsewhere', 'Hi'),
        await built.director.restart('desk', 'gone'),
        await built.director.restart('desk', 'lead-2'),
        await built.director.message('desk', 'lead-2', 'Hi'),
      ];

      // Assert
      expect({ failures: results.map(([, failure]) => failure), log: built.lead.list() }).toEqual({
        failures: [
          new NotALeadTaskFailure('part'),
          new NotALeadTaskFailure('desk'),
          new NotALeadTaskFailure('done'),
          new NotALeadTaskFailure('elsewhere'),
          new NotALeadTaskFailure('gone'),
          refused,
          new StorageFailure('disk'),
        ],
        log: [],
      });
    });
  });
});
