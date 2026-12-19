import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { aFloor, anAgentType, aStaffMember, aTask } from '../../../../test/builders';
import { TestModels } from '../../../../test/TestModels';
import { flush, testOffice } from '../../../../test/TestOffice';
import { SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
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
});

function office(tasks: readonly Task[], director: string | null = 'staff-9') {
  const built = testOffice({
    floors: [aFloor(director ? { lead: { staffId: director, since: TEST_NOW } } : {})],
    staff: [RITA, DORA],
    agentTypes: [anAgentType(), anAgentType({ id: 'unit-director', title: 'Unit Director' })],
  });
  for (const task of tasks) built.journal.save(task);
  const send = vi.spyOn(built.tasksService, 'send').mockResolvedValue(Ok(undefined));
  const create = vi
    .spyOn(built.tasksService, 'create')
    .mockResolvedValue(Fail(new StorageFailure('unused')));
  const restart = vi.spyOn(built.tasksService, 'restart').mockResolvedValue(Ok(undefined));
  return { ...built, send, create, restart };
}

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
        models.staffing,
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

    it('starts a desk task for a director who has none open', async () => {
      // Arrange
      const built = office([
        { ...FAILED, failure: undefined },
        { ...DESK, status: 'closed' },
      ]);
      built.create.mockResolvedValueOnce(
        Ok({ task: DESK, outcome: 'assigned', also: [], notStarted: [] }),
      );

      // Act
      await built.director.watch();

      // Assert
      expect({
        created: built.create.mock.calls,
        sent: built.send.mock.calls,
        helped: helped(built),
      }).toEqual({
        created: [
          [
            {
              floorId: 'floor-1',
              prompt: `${DESK_TITLE}\n\n[Office] Rita's task "Fix the bug" (lead-1) looks blocked: the task failed. Look with leads_list, help with leads_message or leads_restart, or ask the user.`,
              target: { kind: 'person', staffId: 'staff-9' },
            },
          ],
        ],
        sent: [],
        helped: [`lead-1 failed ${ago(1000)}`],
      });
    });

    it('tells again on the next round what it could not tell', async () => {
      // Arrange
      const noDesk = office([FAILED]);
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
