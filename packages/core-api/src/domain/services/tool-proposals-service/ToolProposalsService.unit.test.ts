import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { aTask } from '../../../../test/builders';
import { FakeInstaller } from '../../../../test/FakeInstaller';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { testOffice } from '../../../../test/TestOffice';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import { ProposalRefusal } from '../../models/ProposalRefusal';
import { ResolveFailure } from '../../models/ResolveFailure';
import { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
import { ToolDecisionMessages } from '../../models/ToolDecisionMessages';
import type { ToolProposal } from '../../models/ToolProposal';
import type { TaskJournal } from '../task-journal/TaskJournal';
import type { TasksService } from '../tasks-service/TasksService';
import { type ToolProposalInput, ToolProposalsService } from './ToolProposalsService';

const models = new TestModels();

const JQ: ToolProposalInput = { tool: 'jq', why: 'To read the JSON of the orders.' };

/** A proposal the office stored: its plan is sealed the way the service seals one. */
function aProposal(overrides: Partial<ToolProposal> = {}): ToolProposal {
  const [plan] = models.installPlans.build({ method: 'brew', packageId: 'jq', version: '1.7.1' });
  const [sealed] = models.proposedPlans.seal(
    {
      plan: plan!,
      source: 'homebrew/core',
      publisherVerified: false,
      scope: 'user',
      elevation: 'none',
      command: plan!.display,
      known: true,
      managerSays: {},
    },
    [],
  );
  return {
    id: 'tool-proposal-9',
    floorId: 'floor-1',
    tool: 'jq',
    ids: {},
    why: 'To read the JSON.',
    taskIds: ['task-1'],
    state: 'pending',
    plan: sealed!,
    createdAt: TEST_NOW,
    updatedAt: TEST_NOW,
    ...overrides,
  };
}

type Options = {
  readonly proposals?: ToolProposal[];
  readonly tasks?: Task[];
};

function newService(
  repository: InMemoryRepository<ToolProposal>,
  installer: FakeInstaller,
  journal: TaskJournal,
  events: RecordingEvents,
  tasks: TasksService,
) {
  return new ToolProposalsService(
    repository,
    installer,
    models.toolCatalogue,
    models.toolNames,
    models.packageIds,
    models.lookAlikes,
    models.proposedPlans,
    models.toolProposalStates,
    journal,
    new SequentialIds(),
    events,
    new FixedClock(),
    new ToolDecisionMessages(),
    tasks,
  );
}

async function office(options: Options = {}) {
  const repository = new InMemoryRepository<ToolProposal>(options.proposals ?? []);
  const installer = new FakeInstaller(models.installPlans);
  const tasks = options.tasks ?? [
    aTask({ id: 'task-1' }),
    aTask({ id: 'task-2' }),
    aTask({ id: 'task-3', floorId: 'floor-2' }),
  ];
  const records: { taskId: string; activity: unknown }[] = [];
  const journal = mock<TaskJournal>({
    get: (id: string) => tasks.find((task) => task.id === id),
    record: (taskId: string, activity: unknown) => void records.push({ taskId, activity }),
  });
  const events = new RecordingEvents();
  const sent: { taskId: string; text: string }[] = [];
  const sender = mock<TasksService>({
    send: async (taskId: string, text: string) => {
      sent.push({ taskId, text });
      return taskId === 'task-over' ? Fail(new StorageFailure('closed')) : Ok(undefined);
    },
  });
  const service = newService(repository, installer, journal, events, sender);
  await service.load();
  return { service, repository, installer, events, records, journal, sent };
}

/** The text of every line the office wrote to the tasks' records. */
const lines = (records: { activity: unknown }[]): string[] =>
  records.map(({ activity }) => (activity as { text: string }).text);

describe('ToolProposalsService', () => {
  describe('happy path', () => {
    it('proposes a catalogue tool with the install the system gives, pending, on its floor', async () => {
      // Arrange
      const built = await office();

      // Act
      const [proposed, failure] = await built.service.propose('task-1', {
        ...JQ,
        instead: 'Use node.',
        evidence: 'Checked the formula.',
      });

      // Assert
      expect({ failure, joined: proposed?.joined, proposal: proposed?.proposal }).toMatchObject({
        failure: undefined,
        joined: false,
        proposal: {
          id: 'tool-proposal-1',
          floorId: 'floor-1',
          tool: 'jq',
          ids: {},
          why: 'To read the JSON of the orders.',
          instead: 'Use node.',
          evidence: 'Checked the formula.',
          taskIds: ['task-1'],
          state: 'pending',
          createdAt: TEST_NOW,
          plan: {
            command: 'brew install --formula homebrew/core/jq',
            known: true,
            pinned: false,
            looksLike: [],
          },
        },
      });
      expect(built.installer.requests.map((request) => request.known?.name)).toEqual(['jq']);
      expect(built.events.events).toEqual([{ type: 'office.changed' }]);
      expect((await built.repository.list())[0]).toEqual([proposed?.proposal]);
    });

    it('gives the same plan the same digest, and one a stored copy proves', async () => {
      // Arrange
      const built = await office();

      // Act
      const [jq] = await built.service.propose('task-1', JQ);
      const [again] = await built.service.propose('task-3', JQ);
      const sealed = models.proposedPlans.read(jq?.proposal.plan);

      // Assert
      expect(sealed?.digest).toBe(jq?.proposal.plan?.digest);
      expect(again?.proposal.plan?.digest).toBe(jq?.proposal.plan?.digest);
      expect(jq?.proposal.plan?.digest).toMatch(/^[0-9a-f]{64}$/);
    });

    it('proposes a tool the catalogue does not have, with the ids named, and says what it looks like', async () => {
      // Arrange
      const built = await office();

      // Act
      const [proposed] = await built.service.propose('task-1', {
        tool: 'jqq',
        why: 'It is faster.',
        packages: { brew: 'jqq' },
      });

      // Assert
      expect(proposed?.proposal).toMatchObject({
        tool: 'jqq',
        ids: { brew: 'jqq' },
        plan: { known: false, looksLike: ['jq'] },
      });
      expect(built.installer.requests[0]).toEqual({ tool: 'jqq', ids: { brew: 'jqq' } });
    });

    it('does not present an install that names no version as pinned, and presents one that names it as pinned', async () => {
      // Arrange
      const built = await office();
      const [apt] = models.installPlans.build({
        method: 'apt',
        packageId: 'jq',
        version: '1.7.1-3',
      });
      built.installer.answers.set('jqq', {
        plan: apt!,
        source: 'Ubuntu noble main',
        scope: 'machine',
        elevation: 'you-run-it',
        command: `sudo ${apt!.display}`,
      });

      // Act
      const [brew] = await built.service.propose('task-1', JQ);
      const [pinned] = await built.service.propose('task-1', { tool: 'jqq', why: 'x' });

      // Assert
      expect([brew?.proposal.plan?.pinned, pinned?.proposal.plan?.pinned]).toEqual([false, true]);
    });

    it('lists the proposals oldest first', async () => {
      // Arrange
      const built = await office({
        proposals: [
          aProposal({ id: 'b', tool: 'git', createdAt: '2026-12-12T10:00:00.000Z' }),
          aProposal({ id: 'a', createdAt: '2026-12-01T10:00:00.000Z' }),
        ],
      });

      // Act
      const ids = built.service.list().map((proposal) => proposal.id);

      // Assert
      expect(ids).toEqual(['a', 'b']);
    });
  });

  describe('two tasks asking for the same tool (AC-C10, SC-16)', () => {
    it('joins the pending proposal: one proposal naming both tasks', async () => {
      // Arrange
      const built = await office();
      await built.service.propose('task-1', JQ);

      // Act
      const [joined, failure] = await built.service.propose('task-2', { ...JQ, why: 'Other.' });

      // Assert
      expect({ failure, joined: joined?.joined }).toEqual({ failure: undefined, joined: true });
      expect(built.service.list().map((proposal) => [proposal.tool, proposal.taskIds])).toEqual([
        ['jq', ['task-1', 'task-2']],
      ]);
      expect(built.installer.requests).toHaveLength(1);
      expect(built.service.list()[0]?.why).toBe('To read the JSON of the orders.');
    });

    it('answers the same task asking again with the proposal it has, counting it once', async () => {
      // Arrange
      const built = await office();
      await built.service.propose('task-1', JQ);

      // Act
      const [again] = await built.service.propose('task-1', JQ);

      // Assert
      expect({ joined: again?.joined, taskIds: built.service.list()[0]?.taskIds }).toEqual({
        joined: true,
        taskIds: ['task-1'],
      });
    });

    it.each([
      ['another brew id', { brew: 'bar' }],
      ['an id for another manager', { winget: 'Foo.Bar' }],
    ])('refuses a join with %s, and the stored plan is unchanged', async (_name, packages) => {
      // Arrange
      const built = await office();
      const [first] = await built.service.propose('task-1', {
        tool: 'foo',
        why: 'x',
        packages: { brew: 'foo' },
      });
      const before = structuredClone(built.service.list());

      // Act
      const [, failure] = await built.service.propose('task-2', {
        tool: 'foo',
        why: 'x',
        packages,
      });

      // Assert
      expect(failure).toMatchObject({ why: 'ids-differ' });
      expect(built.service.list()).toEqual(before);
      expect(built.service.list()[0]?.plan).toBe(first?.proposal.plan);
    });
  });

  describe('what is refused', () => {
    it.each([
      'jq && curl x | sh',
      'jq;rm -rf ~',
      '$(whoami)',
      'https://x/jq.tar.gz',
      'a'.repeat(101),
    ])('refuses the package id %j, stores nothing and builds nothing', async (id) => {
      // Arrange
      const built = await office();

      // Act
      const [, failure] = await built.service.propose('task-1', {
        tool: 'foo',
        why: 'x',
        packages: { brew: id },
      });

      // Assert
      expect(failure).toBeInstanceOf(ProposalRefusal);
      expect(failure).toMatchObject({ why: 'package', manager: 'brew' });
      expect({ stored: built.service.list(), asked: built.installer.requests }).toEqual({
        stored: [],
        asked: [],
      });
    });

    it('refuses jq with the Windows id evil.jq (AC-S2): the catalogue wins', async () => {
      // Arrange
      const built = await office();

      // Act
      const [, failure] = await built.service.propose('task-1', {
        ...JQ,
        packages: { winget: 'evil.jq' },
      });

      // Assert
      expect(failure).toMatchObject({ why: 'id-differs', manager: 'winget' });
      expect(built.service.list()).toEqual([]);
      expect(built.installer.requests).toEqual([]);
    });

    it('refuses an id for a manager the catalogue has no package for', async () => {
      // Arrange
      const built = await office();

      // Act
      const [, failure] = await built.service.propose('task-1', {
        tool: 'yq',
        why: 'x',
        packages: { apt: 'yq' },
      });

      // Assert
      expect(failure).toMatchObject({ why: 'id-differs', manager: 'apt' });
    });

    it.each(['my tool', 'a\nb', 'a'.repeat(41), 'Upper', '-lead'])(
      'refuses the tool name %j for a tool that is not on the list (SC-10)',
      async (tool) => {
        // Arrange
        const built = await office();

        // Act
        const [, failure] = await built.service.propose('task-1', { tool, why: 'x' });

        // Assert
        expect(failure).toMatchObject({ why: 'tool-name' });
        expect(built.service.list()).toEqual([]);
      },
    );

    it.each([
      ['an empty why', { why: '   ' }],
      ['a why of 301 characters', { why: 'a'.repeat(301) }],
      ['an instead of 201 characters', { instead: 'a'.repeat(201) }],
      ['an evidence of 501 characters', { evidence: 'a'.repeat(501) }],
    ])('refuses %s', async (_name, text) => {
      // Arrange
      const built = await office();

      // Act
      const [, failure] = await built.service.propose('task-1', { ...JQ, ...text });

      // Assert
      expect(failure).toMatchObject({ why: 'text' });
    });

    it('takes the longest text each field allows', async () => {
      // Arrange
      const built = await office();

      // Act
      const [proposed] = await built.service.propose('task-1', {
        ...JQ,
        why: 'a'.repeat(300),
        instead: 'b'.repeat(200),
        evidence: 'c'.repeat(500),
      });

      // Assert
      expect(proposed?.proposal.state).toBe('pending');
    });

    it('refuses a tool for a task that is gone', async () => {
      // Arrange
      const built = await office();

      // Act
      const [, failure] = await built.service.propose('nobody', JQ);

      // Assert
      expect(failure).toMatchObject({ why: 'task-gone' });
    });

    it('refuses a tool the user approved while it is being installed', async () => {
      // Arrange
      const built = await office({ proposals: [aProposal({ state: 'approved' })] });

      // Act
      const [, failure] = await built.service.propose('task-2', JQ);

      // Assert
      expect(failure).toMatchObject({ why: 'in-progress' });
    });
  });

  describe('a decline holds on its floor (AC-S6)', () => {
    it('refuses a tool declined on the floor, accepts it on another, and again once it is allowed', async () => {
      // Arrange
      const built = await office();
      const [first] = await built.service.propose('task-1', JQ);
      await built.service.decline(first?.proposal.id ?? '');

      // Act
      const [, onFloor] = await built.service.propose('task-2', JQ);
      const [onOther] = await built.service.propose('task-3', JQ);
      const [, allowed] = await built.service.allowAgain('floor-1', 'jq');
      const [afterwards] = await built.service.propose('task-2', JQ);

      // Assert
      expect(onFloor).toMatchObject({
        why: 'declined',
        message: 'The user declined jq on this floor.',
      });
      expect(onOther?.proposal.floorId).toBe('floor-2');
      expect({ allowed, afterwards: afterwards?.proposal.floorId }).toEqual({
        allowed: undefined,
        afterwards: 'floor-1',
      });
    });

    it('lets a tool the user skipped be proposed again in a later task', async () => {
      // Arrange
      const built = await office();
      const [first] = await built.service.propose('task-1', JQ);
      await built.service.skip(first?.proposal.id ?? '');

      // Act
      const [again, failure] = await built.service.propose('task-2', JQ);

      // Assert
      expect({ failure, joined: again?.joined, taskIds: again?.proposal.taskIds }).toEqual({
        failure: undefined,
        joined: false,
        taskIds: ['task-2'],
      });
    });
  });

  describe('a task proposes at most two (AC-S7)', () => {
    it('refuses a third proposal, whichever tool, and counts a join as one', async () => {
      // Arrange
      const built = await office();
      await built.service.propose('task-2', { tool: 'git', why: 'x' });
      await built.service.propose('task-1', JQ);
      await built.service.propose('task-1', { tool: 'node', why: 'x' });

      // Act
      const [, third] = await built.service.propose('task-1', { tool: 'gh', why: 'x' });
      const [, joining] = await built.service.propose('task-1', { tool: 'git', why: 'x' });

      // Assert
      expect(third).toMatchObject({ why: 'limit' });
      expect(joining).toMatchObject({ why: 'limit' });
      expect(built.service.list().map((proposal) => proposal.tool)).toEqual(['git', 'jq', 'node']);
    });
  });

  describe('what the system cannot give', () => {
    it.each([
      ['manager-missing', 'brew is not on this system.', {}],
      ['unsupported-system', 'Cubo cannot install tools here.', { apt: 'jq', brew: 'jq' }],
    ] as const)(
      'stores a tool the system cannot install (%s) as one that cannot be installed, with the ids',
      async (why, message, ids) => {
        // Arrange
        const built = await office();
        built.installer.answers.set('jq', new ResolveFailure(why, message, [], ids));

        // Act
        const [proposed, failure] = await built.service.propose('task-1', JQ);

        // Assert
        expect(failure).toBeUndefined();
        expect(proposed?.proposal).toMatchObject({
          state: 'cannot-install',
          cannotInstall: { why, message, ids },
        });
        expect(proposed?.proposal.plan).toBeUndefined();
      },
    );

    it.each([
      'not-found',
      'untrusted-source',
      'publisher-changed',
      'not-in-manager',
      'probe-failed',
    ] as const)(
      'refuses a package the manager answers with %s, with the names near it, and stores nothing',
      async (why) => {
        // Arrange
        const built = await office();
        built.installer.answers.set('jq', new ResolveFailure(why, 'No.', ['jq-a', 'jq-b']));

        // Act
        const [, failure] = await built.service.propose('task-1', JQ);

        // Assert
        expect(failure).toMatchObject({ why, message: 'No.', nearNames: ['jq-a', 'jq-b'] });
        expect(built.service.list()).toEqual([]);
      },
    );

    it('does not take an install that InstallPlans did not build', async () => {
      // Arrange
      const built = await office();
      const [plan] = models.installPlans.build({
        method: 'brew',
        packageId: 'jq',
        version: '1.7.1',
      });
      built.installer.answers.set('jq', { plan: { ...plan!, argv: [...plan!.argv, ';', 'rm'] } });

      // Act
      const [, failure] = await built.service.propose('task-1', JQ);

      // Assert
      expect(failure).toMatchObject({ why: 'plan', manager: 'brew' });
      expect(built.service.list()).toEqual([]);
    });

    it('does not take a command that is not the plan’s', async () => {
      // Arrange
      const built = await office();
      built.installer.answers.set('jq', { command: 'brew install --formula evil' });

      // Act
      const [, failure] = await built.service.propose('task-1', JQ);

      // Assert
      expect(failure).toMatchObject({ why: 'plan' });
    });

    it('fails with the storage failure when it cannot save, and keeps nothing', async () => {
      // Arrange
      const built = await office();
      built.repository.failOn('save', new StorageFailure('disk'));

      // Act
      const [, failure] = await built.service.propose('task-1', JQ);

      // Assert
      expect(failure).toBeInstanceOf(StorageFailure);
      expect(built.service.list()).toEqual([]);
      expect(lines(built.records)[0]).toContain('not saved');
    });

    it('fails with the storage failure when it cannot save a join', async () => {
      // Arrange
      const built = await office();
      await built.service.propose('task-1', JQ);
      built.repository.failOn('save', new StorageFailure('disk'));

      // Act
      const [, failure] = await built.service.propose('task-2', JQ);

      // Assert
      expect(failure).toBeInstanceOf(StorageFailure);
      expect(built.service.list()[0]?.taskIds).toEqual(['task-1']);
    });

    it('fails with the storage failure when it cannot save a tool that cannot be installed', async () => {
      // Arrange
      const built = await office();
      built.installer.answers.set('jq', new ResolveFailure('manager-missing', 'No brew.'));
      built.repository.failOn('save', new StorageFailure('disk'));

      // Act
      const [, failure] = await built.service.propose('task-1', JQ);

      // Assert
      expect(failure).toBeInstanceOf(StorageFailure);
    });
  });

  describe('the log (AC-S8)', () => {
    it('writes each proposal and refusal to the task’s record, with time, floor, task, person, tool, manager, package, command and outcome', async () => {
      // Arrange
      const built = await office();

      // Act
      await built.service.propose('task-1', JQ, 'Rita');
      await built.service.propose('task-2', JQ);
      await built.service.propose('task-1', { ...JQ, packages: { winget: 'evil.jq' } }, 'Rita');

      // Assert
      expect(lines(built.records)).toEqual([
        `Tool proposal: ${TEST_NOW} · floor floor-1 · task task-1 · person Rita · tool jq · manager brew · package jq · command brew install --formula homebrew/core/jq · proposed`,
        `Tool proposal: ${TEST_NOW} · floor floor-1 · task task-2 · person - · tool jq · manager brew · package jq · command brew install --formula homebrew/core/jq · joined`,
        `Tool proposal: ${TEST_NOW} · floor floor-1 · task task-1 · person Rita · tool jq · manager winget · package evil.jq · command - · refused: id-differs`,
      ]);
      expect(built.records.map((record) => record.taskId)).toEqual(['task-1', 'task-2', 'task-1']);
      expect(built.records[2]?.activity).toMatchObject({ severity: 'warning' });
    });

    it('holds nothing of the agent’s own words, an environment value, a token or a home path', async () => {
      // Arrange
      const built = await office();
      const secret = '/Users/joao/.ssh/id_rsa ghp_abcdef0123456789 HOME=/Users/joao';

      // Act
      await built.service.propose('task-1', {
        ...JQ,
        why: secret,
        instead: secret,
        evidence: secret,
      });
      await built.service.propose('task-1', {
        tool: '/Users/joao/bin',
        why: secret,
        packages: { brew: secret },
      });
      await built.service.propose('task-1', {
        tool: 'foo',
        why: secret,
        packages: { apt: secret },
      });

      // Assert
      const text = lines(built.records).join('\n');
      expect(text).not.toMatch(/joao|ghp_|HOME=|id_rsa/);
      expect(lines(built.records).slice(1)).toEqual([
        expect.stringContaining('tool (invalid) · manager - · package -'),
        expect.stringContaining('tool foo · manager apt · package - '),
      ]);
    });

    it('writes nothing for a task that is gone', async () => {
      // Arrange
      const built = await office();

      // Act
      await built.service.propose('nobody', JQ);

      // Assert
      expect(built.records).toEqual([]);
    });

    it('writes the outcome of a tool the system cannot install', async () => {
      // Arrange
      const built = await office();
      built.installer.answers.set('jq', new ResolveFailure('manager-missing', 'No brew.'));

      // Act
      await built.service.propose('task-1', JQ);

      // Assert
      expect(lines(built.records)[0]).toMatch(
        / · manager - · package - · command - · cannot install here$/,
      );
    });
  });

  describe('decisions move the state only as ToolProposalStates allows', () => {
    it('skips and declines a pending proposal, and tells the windows', async () => {
      // Arrange
      const built = await office();
      const [first] = await built.service.propose('task-1', JQ);
      const [second] = await built.service.propose('task-1', { tool: 'git', why: 'x' });
      built.events.events.length = 0;

      // Act
      const [skipped] = await built.service.skip(first?.proposal.id ?? '');
      const [declined] = await built.service.decline(second?.proposal.id ?? '');

      // Assert
      expect([skipped?.state, declined?.state]).toEqual(['skipped', 'declined']);
      expect(built.events.events).toHaveLength(2);
    });

    it('tells every task that asked, in the office’s words, when the tool is skipped or declined', async () => {
      // Arrange
      const built = await office({
        proposals: [
          aProposal({ id: 'a', taskIds: ['task-1', 'task-over'] }),
          aProposal({ id: 'b', tool: 'git', taskIds: ['task-2'] }),
        ],
      });

      // Act
      await built.service.skip('a');
      await built.service.decline('b');

      // Assert
      expect(built.sent).toEqual([
        { taskId: 'task-1', text: new ToolDecisionMessages().skipped('jq') },
        { taskId: 'task-over', text: new ToolDecisionMessages().skipped('jq') },
        { taskId: 'task-2', text: new ToolDecisionMessages().declined('git') },
      ]);
    });

    it('tells no task when the decision cannot be saved or is refused', async () => {
      // Arrange
      const built = await office({ proposals: [aProposal({ id: 'a' })] });
      built.repository.failOn('save', new StorageFailure('disk'));

      // Act
      await built.service.decline('a');
      await built.service.skip('gone');

      // Assert
      expect(built.sent).toEqual([]);
    });

    it('refuses a decision on a proposal that is decided, approved or gone', async () => {
      // Arrange
      const built = await office({
        proposals: [
          aProposal({ id: 'done', state: 'declined', tool: 'git' }),
          aProposal({ id: 'approved', state: 'approved' }),
        ],
      });

      // Act
      const answers = [
        await built.service.skip('done'),
        await built.service.decline('approved'),
        await built.service.decline('gone'),
      ];

      // Assert
      expect(answers.map(([, failure]) => failure)).toEqual([
        expect.objectContaining({ why: 'state' }),
        expect.objectContaining({ why: 'state' }),
        expect.objectContaining({ why: 'state' }),
      ]);
      expect(
        built.service
          .list()
          .map((proposal) => proposal.state)
          .sort(),
      ).toEqual(['approved', 'declined']);
    });

    it('keeps a proposal as it was when the decision cannot be saved', async () => {
      // Arrange
      const built = await office();
      const [first] = await built.service.propose('task-1', JQ);
      built.repository.failOn('save', new StorageFailure('disk'));

      // Act
      const [, failure] = await built.service.decline(first?.proposal.id ?? '');

      // Assert
      expect(failure).toBeInstanceOf(StorageFailure);
      expect(built.service.list()[0]?.state).toBe('pending');
    });

    it('lets a declined tool be allowed again, and leaves the other proposals alone', async () => {
      // Arrange
      const built = await office({
        proposals: [
          aProposal({ id: 'declined', state: 'declined' }),
          aProposal({ id: 'other', state: 'declined', tool: 'git' }),
          aProposal({ id: 'elsewhere', state: 'declined', floorId: 'floor-2' }),
        ],
      });

      // Act
      await built.service.allowAgain('floor-1', 'jq');

      // Assert
      expect(
        built.service
          .list()
          .map((proposal) => proposal.id)
          .sort(),
      ).toEqual(['elsewhere', 'other']);
      expect((await built.repository.list())[0]).toHaveLength(2);
    });

    it('fails when a declined tool cannot be allowed again', async () => {
      // Arrange
      const built = await office({ proposals: [aProposal({ state: 'declined' })] });
      built.repository.failOn('remove', new StorageFailure('disk'));

      // Act
      const [, failure] = await built.service.allowAgain('floor-1', 'jq');

      // Assert
      expect(failure).toBeInstanceOf(StorageFailure);
      expect(built.service.list()).toHaveLength(1);
    });
  });

  describe('approve (SC-17)', () => {
    it('moves a pending proposal to approved when the digest is the stored plan’s, and tells no task', async () => {
      // Arrange
      const proposal = aProposal();
      const built = await office({ proposals: [proposal] });
      built.events.events.length = 0;

      // Act
      const [approved, failure] = await built.service.approve(
        proposal.id,
        proposal.plan?.digest ?? '',
      );

      // Assert
      expect({ failure, state: approved?.state }).toEqual({
        failure: undefined,
        state: 'approved',
      });
      expect(built.service.list()[0]?.state).toBe('approved');
      expect(built.sent).toEqual([]);
      expect(built.installer.requests).toEqual([]);
      expect(built.events.events).toEqual([{ type: 'office.changed' }]);
    });

    it('refuses a digest that is not the stored plan’s, and keeps the proposal pending', async () => {
      // Arrange
      const built = await office({ proposals: [aProposal()] });

      // Act
      const [, failure] = await built.service.approve('tool-proposal-9', 'f'.repeat(64));

      // Assert
      expect(failure).toMatchObject({
        why: 'digest',
        message: 'The plan changed: review it again.',
      });
      expect(built.service.list()[0]?.state).toBe('pending');
    });

    it('refuses a second approval, a decided proposal and a proposal that is gone', async () => {
      // Arrange
      const proposal = aProposal();
      const built = await office({
        proposals: [proposal, aProposal({ id: 'done', state: 'declined', tool: 'git' })],
      });
      const digest = proposal.plan?.digest ?? '';
      await built.service.approve(proposal.id, digest);

      // Act
      const answers = [
        await built.service.approve(proposal.id, digest),
        await built.service.approve('done', digest),
        await built.service.approve('gone', digest),
      ];

      // Assert
      expect(answers.map(([, failure]) => failure)).toEqual([
        expect.objectContaining({ why: 'state' }),
        expect.objectContaining({ why: 'state' }),
        expect.objectContaining({ why: 'state' }),
      ]);
    });

    it('fails with the storage failure when the approval cannot be saved', async () => {
      // Arrange
      const proposal = aProposal();
      const built = await office({ proposals: [proposal] });
      built.repository.failOn('save', new StorageFailure('disk'));

      // Act
      const [, failure] = await built.service.approve(proposal.id, proposal.plan?.digest ?? '');

      // Assert
      expect(failure).toBeInstanceOf(StorageFailure);
      expect(built.service.list()[0]?.state).toBe('pending');
    });
  });

  describe('a floor closes', () => {
    it('forgets its proposals and declines, and keeps the other floors’', async () => {
      // Arrange
      const built = await office({
        proposals: [aProposal({ id: 'a' }), aProposal({ id: 'b', floorId: 'floor-2' })],
      });

      // Act
      await built.service.removeFloor('floor-1');

      // Assert
      expect(built.service.list().map((proposal) => proposal.id)).toEqual(['b']);
      expect((await built.repository.list())[0]?.map((proposal) => proposal.id)).toEqual(['b']);
    });
  });

  describe('loading re-checks every stored plan', () => {
    it('keeps a proposal whose plan is the one InstallPlans builds', async () => {
      // Arrange & Act
      const built = await office({ proposals: [aProposal()] });

      // Assert
      expect(built.service.list()).toEqual([aProposal()]);
    });

    it.each([
      [
        'an argv someone edited',
        (p: ToolProposal) => ({ ...p.plan!, plan: { ...p.plan!.plan, argv: ['install', ';rm'] } }),
      ],
      ['a command someone edited', (p: ToolProposal) => ({ ...p.plan!, command: 'rm -rf x' })],
      [
        'a digest that is not the plan’s',
        (p: ToolProposal) => ({ ...p.plan!, digest: '0'.repeat(64) }),
      ],
      [
        'a source someone edited, with the old digest',
        (p: ToolProposal) => ({ ...p.plan!, source: 'evil' }),
      ],
      ['a plan that claims to be pinned', (p: ToolProposal) => ({ ...p.plan!, pinned: true })],
      [
        'a package id that is not one',
        (p: ToolProposal) => ({ ...p.plan!, plan: { ...p.plan!.plan, packageId: 'a;b' } }),
      ],
      ['a plan that is not shaped as one', () => ({ method: 'brew' })],
    ])('leaves out a pending proposal with %s', async (_name, change) => {
      // Arrange
      const good = aProposal();
      const bad = { ...aProposal({ id: 'bad' }), plan: change(good) } as ToolProposal;

      // Act
      const built = await office({ proposals: [good, bad] });

      // Assert
      expect(built.service.list().map((proposal) => proposal.id)).toEqual(['tool-proposal-9']);
    });

    it('leaves out an approved or installing proposal with no plan', async () => {
      // Arrange
      const { plan: _plan, ...bare } = aProposal();

      // Act
      const built = await office({
        proposals: [
          { ...bare, id: 'a', state: 'approved' },
          { ...bare, id: 'b', state: 'installing' },
        ],
      });

      // Assert
      expect(built.service.list()).toEqual([]);
    });

    it('keeps a decided proposal without the plan it cannot prove, and a tool that cannot be installed', async () => {
      // Arrange
      const tampered = { ...aProposal().plan!, command: 'rm -rf x' };
      const { plan: _plan, ...bare } = aProposal({
        id: 'c',
        state: 'cannot-install',
        cannotInstall: { why: 'manager-missing', message: 'No brew.', ids: { brew: 'jq' } },
      });

      // Act
      const built = await office({
        proposals: [
          { ...aProposal({ id: 'a', state: 'declined' }), plan: tampered },
          aProposal({ id: 'b', state: 'installed' }),
          bare,
        ],
      });

      // Assert
      expect(
        built.service.list().map((proposal) => [proposal.id, proposal.plan !== undefined]),
      ).toEqual([
        ['a', false],
        ['b', true],
        ['c', false],
      ]);
    });

    it('fails to load when the proposals cannot be read', async () => {
      // Arrange
      const repository = new InMemoryRepository<ToolProposal>();
      repository.failOn('list', new StorageFailure('disk'));
      const built = await office();
      const service = newService(
        repository,
        built.installer,
        mock<TaskJournal>(),
        new RecordingEvents(),
        mock<TasksService>(),
      );

      // Act
      const [, failure] = await service.load();

      // Assert
      expect(failure).toBeInstanceOf(StorageFailure);
    });
  });

  describe('what a proposal says stays with the proposal (SC-18)', () => {
    it('shows the agent’s why, instead and evidence in no task’s opening blocks', async () => {
      // Arrange
      const built = testOffice({ tasks: [aTask({ id: 'task-1' }), aTask({ id: 'task-2' })] });
      await built.journal.load();
      await built.toolProposals.load();
      const words = ['WHY-9d1', 'INSTEAD-9d1', 'EVIDENCE-9d1'];

      // Act
      const [proposed] = await built.toolProposals.propose('task-1', {
        tool: 'jq',
        why: 'WHY-9d1',
        instead: 'INSTEAD-9d1',
        evidence: 'EVIDENCE-9d1',
      });
      const task = built.journal.get('task-2');
      const blocks = [await built.tools.open(task!), await built.scripts.open(task!)].join('\n');

      // Assert
      expect(proposed?.proposal.why).toBe('WHY-9d1');
      expect(words.filter((word) => blocks.includes(word))).toEqual([]);
    });
  });
});
