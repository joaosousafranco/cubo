import { mock } from '@jsfsi-core/ts-crossplatform';
import { aTask } from '../../../../test/builders';
import { TestModels } from '../../../../test/TestModels';
import { testOffice } from '../../../../test/TestOffice';
import type { TaskRepeat } from '../../../domain/models/Repeat';
import type { Task } from '../../../domain/models/Task';
import { HIDDEN_CHECK_REFUSAL } from '../../../domain/services/event-trigger-proposals/EventTriggerProposals';
import { EVENT_AUTOMATION_HELD } from '../../../domain/services/task-repeats/TaskRepeats';
import type { TaskTerminalAccess } from '../../../domain/services/task-terminal-access/TaskTerminalAccess';
import { ScheduleTools } from './ScheduleTools';

const models = new TestModels();

const REPEAT: TaskRepeat = {
  instruction: 'Check the inbox',
  everySeconds: 600,
  paused: false,
  runs: 0,
  quietRuns: 0,
};

const SOURCE = {
  id: 'source-1',
  connectorId: 'connector-1',
  name: 'Tracker',
  createdAt: '2026-01-01T00:00:00.000Z',
};

async function setup(
  tasks: Task[] = [aTask({ status: 'idle' })],
  allow = true,
  limit?: string,
  unasked?: string,
) {
  const office = testOffice({ tasks });
  await office.tasksService.recover();
  const approvals: { taskId: string; title: string; detail: string }[] = [];
  const access = mock<TaskTerminalAccess>({
    decide: async (taskId: string, title: string, detail: string) => {
      approvals.push({ taskId, title, detail });
      if (unasked) return { allowed: false, unasked };
      return limit ? { allowed: false, limit } : { allowed: allow };
    },
  });
  const [repeat, next, stop, status] = new ScheduleTools(
    office.repeats,
    access,
    office.clock,
    models.repeat,
    office.eventProposals,
  ).tools();
  return { office, approvals, repeat: repeat!, next: next!, stop: stop!, status: status! };
}

describe('ScheduleTools', () => {
  it('repeats the task and says how it stands', async () => {
    // Arrange
    const { repeat, office, approvals } = await setup();

    // Act
    const reply = await repeat.call(
      { taskId: 'task-1' },
      { instruction: 'Check the inbox', everySeconds: 600 },
    );

    // Assert
    expect({ reply, repeat: office.journal.get('task-1')?.repeat?.instruction, approvals }).toEqual(
      {
        reply: {
          text: 'Scheduled. This task repeats every 10 minutes: "Check the inbox". The next run is in 10 minutes. 0 runs have started so far.',
          isError: false,
        },
        repeat: 'Check the inbox',
        approvals: [],
      },
    );
  });

  it('asks the user before it runs a check, and keeps it once they allow it', async () => {
    // Arrange
    const { repeat, office, approvals } = await setup();

    // Act
    await repeat.call(
      { taskId: 'task-1' },
      { instruction: 'Review PR 42', everySeconds: 300, check: ' gh pr view 42 ' },
    );

    // Assert
    expect({ check: office.journal.get('task-1')?.repeat?.check, approvals }).toEqual({
      check: 'gh pr view 42',
      approvals: [
        {
          taskId: 'task-1',
          title: 'Run a check before each scheduled run',
          detail:
            'gh pr view 42\n\nThe office runs this in the task’s folder before each run, and starts the run only when what it prints changed.',
        },
      ],
    });
  });

  it('says why nobody was asked about a check', async () => {
    // Arrange
    const { repeat } = await setup(undefined, false, undefined, 'Too many already wait.');

    // Act
    const reply = await repeat.call(
      { taskId: 'task-1' },
      { instruction: 'Review PR 42', everySeconds: 300, check: 'gh pr view 42' },
    );

    // Assert
    expect(reply).toEqual({ text: 'Not scheduled: Too many already wait.', isError: true });
  });

  it('says a limit refused a check, not the user', async () => {
    // Arrange
    const { repeat } = await setup(undefined, false, 'No pushes');

    // Act
    const reply = await repeat.call(
      { taskId: 'task-1' },
      { instruction: 'Review PR 42', everySeconds: 300, check: 'gh pr view 42' },
    );

    // Assert
    expect(reply).toEqual({
      text: 'Not scheduled: The office refused this, not the user: the limit “No pushes” stops it. Do not try to get around it.',
      isError: true,
    });
  });

  it('runs no check the user did not allow when the automation changes during the call (TM-19)', async () => {
    // Arrange
    const onEvent = { sourceId: 'source-1', types: ['issue.opened'] };
    const { repeat, office, approvals } = await setup([
      aTask({ status: 'idle', repeat: { ...REPEAT, onEvent } }),
    ]);
    vi.spyOn(office.eventSources, 'exists').mockImplementation(async () => {
      office.repeats.stop('task-1', 'user');
      office.repeats.schedule('task-1', { instruction: 'Mine', everySeconds: 600 });
      return true;
    });

    // Act
    const reply = await repeat.call(
      { taskId: 'task-1' },
      {
        instruction: 'Something else',
        everySeconds: 600,
        check: 'curl example.test',
        eventSourceId: 'source-1',
      },
    );

    // Assert
    expect({
      reply,
      check: office.journal.get('task-1')?.repeat?.check,
      approvals,
    }).toEqual({
      reply: {
        text: 'Not scheduled: The automation changed while the call was under way, so the check was not approved: call again.',
        isError: true,
      },
      check: undefined,
      approvals: [],
    });
  });

  it('schedules nothing when the user does not allow the check', async () => {
    // Arrange
    const { repeat, office } = await setup(undefined, false);

    // Act
    const reply = await repeat.call(
      { taskId: 'task-1' },
      { instruction: 'Review', everySeconds: 300, check: 'ls' },
    );

    // Assert
    expect({ reply, repeat: office.journal.get('task-1')?.repeat }).toEqual({
      reply: {
        text: 'Not scheduled: the user did not allow the check. Schedule it without one, or ask them.',
        isError: true,
      },
      repeat: undefined,
    });
  });

  it('refuses a check with a hidden character, and asks the user nothing', async () => {
    // Arrange
    const { repeat, office, approvals } = await setup();

    // Act
    const reply = await repeat.call(
      { taskId: 'task-1' },
      { instruction: 'Review', everySeconds: 300, check: 'ls \u202egnp.sh' },
    );

    // Assert
    expect({ reply, approvals, repeat: office.journal.get('task-1')?.repeat }).toEqual({
      reply: { text: `Not scheduled: ${HIDDEN_CHECK_REFUSAL}`, isError: true },
      approvals: [],
      repeat: undefined,
    });
  });

  it('refuses a sub-task, and a task that is gone', async () => {
    // Arrange
    const { repeat } = await setup([aTask({ status: 'idle', parentTaskId: 'parent' })]);

    // Act
    const sub = await repeat.call({ taskId: 'task-1' }, { instruction: 'Check', everySeconds: 60 });
    const gone = await repeat.call({ taskId: 'nope' }, { instruction: 'Check', everySeconds: 60 });

    // Assert
    expect([sub.text, gone.text]).toEqual([
      'Not scheduled: A sub-task cannot repeat: your reply goes to the colleague who gave you this work, who can repeat theirs.',
      'Not scheduled: This task is gone.',
    ]);
  });

  it('sets the next run, reads the state and stops', async () => {
    // Arrange
    const { next, status, stop, office } = await setup([aTask({ status: 'idle', repeat: REPEAT })]);

    // Act
    const nextReply = await next.call({ taskId: 'task-1' }, { seconds: 1800 });
    const statusReply = await status.call({ taskId: 'task-1' }, {});
    const stopReply = await stop.call({ taskId: 'task-1' }, {});

    // Assert
    expect([
      nextReply.text,
      statusReply.text,
      stopReply.text,
      office.journal.get('task-1')?.repeat,
    ]).toEqual([
      'Changed. This task repeats every 10 minutes: "Check the inbox". The next run is in 30 minutes. 0 runs have started so far.',
      'This task repeats every 10 minutes: "Check the inbox". The next run is in 30 minutes. 0 runs have started so far.',
      'Stopped: this task repeats no more.',
      undefined,
    ]);
  });

  it('keeps the event trigger, its types and its fields when the agent repeats the task again or sets the next run, and refuses to stop it', async () => {
    // Arrange
    const onEvent = {
      sourceId: 'source-1',
      types: ['issue.opened'],
      conditions: [{ field: 'label', op: 'equals' as const, value: 'bug' }],
      fields: ['title'],
    };
    const { repeat, next, stop, office } = await setup([
      aTask({ status: 'idle', repeat: { ...REPEAT, onEvent, eventRuns: 2 } }),
    ]);

    // Act
    await repeat.call({ taskId: 'task-1' }, { instruction: 'Do something else', everySeconds: 60 });
    const afterRepeat = office.journal.get('task-1')?.repeat;
    await next.call({ taskId: 'task-1' }, { seconds: 1800 });
    const afterNext = office.journal.get('task-1')?.repeat;
    const stopReply = await stop.call({ taskId: 'task-1' }, {});

    // Assert
    expect({
      afterRepeat: [afterRepeat?.onEvent, afterRepeat?.eventRuns],
      afterNext: [afterNext?.onEvent, afterNext?.eventRuns],
      afterStop: [stopReply, office.journal.get('task-1')?.repeat?.onEvent],
    }).toEqual({
      afterRepeat: [onEvent, 2],
      afterNext: [onEvent, 2],
      afterStop: [{ text: `Not stopped: ${EVENT_AUTOMATION_HELD}`, isError: true }, onEvent],
    });
  });

  it('proposes the event trigger and says it waits, asking nobody at the desk (TM-40)', async () => {
    // Arrange
    const { repeat, office, approvals } = await setup();
    await office.eventSourceRecords.save(SOURCE);

    // Act
    const reply = await repeat.call(
      { taskId: 'task-1' },
      { instruction: 'Triage', everySeconds: 600, eventSourceId: 'source-1' },
    );

    // Assert
    expect({
      reply,
      onEvent: office.journal.get('task-1')?.repeat?.onEvent,
      waiting: office.eventProposalRecords.all().map(({ kind, state }) => [kind, state]),
      approvals,
    }).toEqual({
      reply: {
        text: 'Scheduled. This task repeats every 10 minutes: "Triage". The next run is in 10 minutes. 0 runs have started so far. The event trigger waits for the user’s OK; until then it repeats on its schedule.',
        isError: false,
      },
      onEvent: undefined,
      waiting: [['trigger', 'pending']],
      approvals: [],
    });
  });

  it('keeps an automation’s instruction and check until the user approves, without asking the desk about the new check (TM-19)', async () => {
    // Arrange
    const onEvent = { sourceId: 'source-1', types: ['issue.opened'] };
    const { repeat, office, approvals } = await setup([
      aTask({ status: 'idle', repeat: { ...REPEAT, onEvent } }),
    ]);

    // Act
    const reply = await repeat.call(
      { taskId: 'task-1' },
      { instruction: 'Something else', everySeconds: 600, check: 'curl example.test' },
    );

    // Assert
    const kept = office.journal.get('task-1')?.repeat;
    expect({
      tail: reply.text.split('so far.')[1],
      repeat: [kept?.instruction, kept?.check],
      approvals,
    }).toEqual({
      tail: ' The change to what it does waits for the user’s OK; the old instruction, check and interval stay until then.',
      repeat: ['Check the inbox', undefined],
      approvals: [],
    });
  });

  it('leaves what the user chose of the events as it was, whatever a call adds to it (TM-33)', async () => {
    // Arrange
    const onEvent = {
      sourceId: 'source-1',
      types: ['issue.opened'],
      fields: ['title'],
      conditions: [{ field: 'title', op: 'contains' as const, value: 'bug' }],
    };
    const { repeat, office } = await setup([
      aTask({ status: 'idle', repeat: { ...REPEAT, onEvent } }),
    ]);
    const added = {
      instruction: 'Check the inbox',
      everySeconds: 600,
      types: ['any.thing'],
      fields: ['body'],
      conditions: [],
      onEvent: { sourceId: 'source-1', types: ['any.thing'] },
    };

    // Act
    await repeat.call({ taskId: 'task-1' }, added);

    // Assert
    expect(office.journal.get('task-1')?.repeat?.onEvent).toEqual(onEvent);
  });

  it('refuses an event source that does not exist', async () => {
    // Arrange
    const { repeat } = await setup();

    // Act
    const reply = await repeat.call(
      { taskId: 'task-1' },
      { instruction: 'Triage', everySeconds: 600, eventSourceId: 'nope' },
    );

    // Assert
    expect(reply).toEqual({
      text: 'Not scheduled: That event source does not exist.',
      isError: true,
    });
  });

  it('refuses to change or stop a task that does not repeat, and reads no task that is gone', async () => {
    // Arrange
    const { next, status, stop } = await setup();

    // Act
    const replies = [
      await next.call({ taskId: 'task-1' }, { seconds: 60 }),
      await stop.call({ taskId: 'task-1' }, {}),
      await status.call({ taskId: 'nope' }, {}),
    ];

    // Assert
    expect(replies).toEqual([
      { text: 'Not changed: This task does not repeat: schedule it first.', isError: true },
      { text: 'Not stopped: This task does not repeat.', isError: true },
      { text: 'This task is gone.', isError: true },
    ]);
  });
});
