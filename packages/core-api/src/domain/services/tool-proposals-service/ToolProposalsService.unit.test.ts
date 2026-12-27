import { createHash } from 'node:crypto';

import { Fail, mock, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { aTask } from '../../../../test/builders';
import { FakeInstaller } from '../../../../test/FakeInstaller';
import { FakePrograms } from '../../../../test/FakePrograms';
import { FakeToolFinder } from '../../../../test/FakeToolFinder';
import { FixedOfficeSecrets } from '../../../../test/FixedOfficeSecrets';
import { FixedProposalKey } from '../../../../test/FixedProposalKey';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { testOffice } from '../../../../test/TestOffice';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import { MacInstaller } from '../../../adapters/mac-installer/MacInstaller';
import { InstallFailure } from '../../models/InstallFailure';
import { ProposalRefusal } from '../../models/ProposalRefusal';
import { ProposedPlans } from '../../models/ProposedPlans';
import { ResolveFailure } from '../../models/ResolveFailure';
import { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
import { TestedInstalls } from '../../models/TestedInstalls';
import { ToolDecisionMessages } from '../../models/ToolDecisionMessages';
import { MAX_PENDING_PER_FLOOR, type ToolProposal } from '../../models/ToolProposal';
import type { AccountDetails } from '../../ports/AccountDetails';
import type { Installer } from '../../ports/Installer';
import type { ProposalLog } from '../../ports/ProposalLog';
import { type InstallDone, PackageInstalls } from '../package-installs/PackageInstalls';
import { PackageProbes } from '../package-probes/PackageProbes';
import type { TaskJournal } from '../task-journal/TaskJournal';
import type { TasksService } from '../tasks-service/TasksService';
import { ToolInstalls } from '../tool-installs/ToolInstalls';
import type { ToolsService } from '../tools-service/ToolsService';
import {
  APPROVAL_TTL_MS,
  type ToolProposalInput,
  ToolProposalsService,
} from './ToolProposalsService';

const models = new TestModels();

const JQ: ToolProposalInput = { tool: 'jq', why: 'To read the JSON of the orders.' };

/** A proposal the office stored: its plan is sealed the way the service seals one. */
function aProposal(
  overrides: Partial<ToolProposal> = {},
  elevation: 'none' | 'you-run-it' = 'none',
): ToolProposal {
  const floorId = overrides.floorId ?? 'floor-1';
  const tool = overrides.tool ?? 'jq';
  const ids = overrides.ids ?? {};
  const [plan] = models.installPlans.build({
    method: 'brew',
    packageId: models.toolCatalogue.find(tool)?.packages.brew ?? ids.brew ?? tool,
    version: '1.7.1',
  });
  const [sealed] = models.proposedPlans.seal(
    {
      plan: plan!,
      source: 'homebrew/core',
      publisherVerified: false,
      scope: 'user',
      elevation,
      command: plan!.display,
      known: true,
      managerSays: {},
    },
    [],
    { floorId, tool, ids },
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

/** A repository whose file holds what it is given, even what is no proposal. */
class EditedRepository extends InMemoryRepository<ToolProposal> {
  constructor(private readonly entries: readonly unknown[]) {
    super();
  }

  override async list(): Promise<Result<readonly ToolProposal[], StorageFailure>> {
    return Ok(this.entries.map(edited));
  }
}

/** What a file gives back is JSON of any shape. */
function edited(value: unknown): ToolProposal {
  return JSON.parse(JSON.stringify(value ?? null));
}

type Options = {
  readonly proposals?: ToolProposal[];
  readonly edited?: readonly unknown[];
  readonly tasks?: Task[];
  readonly log?: ProposalLog;
};

/** A computer where installing was tried. */
function onMac(): FakeToolFinder {
  const finder = new FakeToolFinder();
  finder.platform = 'darwin';
  return finder;
}

function installsOf(installer: Installer): ToolInstalls {
  return new ToolInstalls(
    installer,
    mock<ToolsService>({ checkAfterInstall: async () => undefined }),
    models.installerOutput,
    models.toolVersionTexts,
    mock<AccountDetails>({ account: () => ({ home: '/Users/ada', user: 'ada' }) }),
    new FixedOfficeSecrets(),
  );
}

function newService(
  repository: InMemoryRepository<ToolProposal>,
  installer: Installer,
  journal: TaskJournal,
  events: RecordingEvents,
  log: ProposalLog = mock<ProposalLog>({ dropped: () => undefined, failed: () => undefined }),
  plans: ProposedPlans = models.proposedPlans,
  tasks: TasksService = mock<TasksService>({ send: async () => Ok(undefined) }),
  clock: FixedClock = new FixedClock(),
  installs: ToolInstalls = installsOf(installer),
  finder: FakeToolFinder = onMac(),
) {
  return new ToolProposalsService(
    repository,
    installer,
    models.toolCatalogue,
    models.toolNames,
    models.packageIds,
    models.lookAlikes,
    plans,
    models.storedToolProposals,
    models.toolProposalStates,
    journal,
    new SequentialIds(),
    events,
    clock,
    log,
    new ToolDecisionMessages(),
    tasks,
    installs,
    new TestedInstalls(),
    finder,
  );
}

async function office(options: Options = {}) {
  const repository = options.edited
    ? new EditedRepository(options.edited)
    : new InMemoryRepository<ToolProposal>(options.proposals ?? []);
  const installer = new FakeInstaller(models.installPlans);
  const tasks = options.tasks ?? [
    aTask({ id: 'task-1' }),
    aTask({ id: 'task-2' }),
    aTask({ id: 'task-3', floorId: 'floor-2' }),
  ];
  const records: { taskId: string; activity: unknown }[] = [];
  const closing: ((task: Task) => void)[] = [];
  const journal = mock<TaskJournal>({
    get: (id: string) => tasks.find((task) => task.id === id),
    onClosed: (listener: (task: Task) => void) => void closing.push(listener),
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
  const clock = new FixedClock();
  const installs = installsOf(installer);
  const finder = onMac();
  const service = newService(
    repository,
    installer,
    journal,
    events,
    options.log,
    undefined,
    sender,
    clock,
    installs,
    finder,
  );
  await service.load();
  /** Closes a task as the office does: it is saved closed, then whoever listens is told. */
  const close = (taskId: string) => {
    const at = tasks.findIndex((task) => task.id === taskId);
    const closed = { ...tasks[at]!, status: 'closed' as const };
    tasks[at] = closed;
    for (const listener of closing) listener(closed);
  };
  const built = { service, repository, installer, events, records, journal, sent };
  return { ...built, clock, installs, finder, close };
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

    it('gives the same plan on a floor the same digest, another floor another, and one a stored copy proves', async () => {
      // Arrange
      const built = await office();

      // Act
      const [jq] = await built.service.propose('task-1', JQ);
      const [again] = await built.service.propose('task-3', JQ);
      const sealed = models.proposedPlans.read(jq?.proposal.plan, {
        floorId: 'floor-1',
        tool: 'jq',
        ids: {},
      });

      // Assert
      expect(sealed?.digest).toBe(jq?.proposal.plan?.digest);
      expect(again?.proposal.plan?.digest).not.toBe(jq?.proposal.plan?.digest);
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
        packageId: 'jqq',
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
      const built = await office();
      // The service only approves in the next slice; until then the state is put where its own map keeps it.
      built.service['proposals'].set('tool-proposal-9', aProposal({ state: 'approved' }));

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

    it.each([
      [
        'an apt id of a declined catalogue tool',
        { tool: 'rg-x', why: 'x', packages: { apt: 'ripgrep' } },
      ],
      [
        'a brew id of a declined catalogue tool',
        { tool: 'rg-x', why: 'x', packages: { brew: 'ripgrep' } },
      ],
    ])('refuses %s under another name', async (_name, input) => {
      // Arrange
      const built = await office();
      const [first] = await built.service.propose('task-1', { tool: 'rg', why: 'To search.' });
      await built.service.decline(first?.proposal.id ?? '');

      // Act
      const [, failure] = await built.service.propose('task-2', input);

      // Assert
      expect(failure).toMatchObject({
        why: 'declined',
        message: 'The user declined rg on this floor, and rg-x is the same package.',
      });
    });

    it('refuses a name the user declined under another name, and a catalogue tool of a declined package', async () => {
      // Arrange
      const built = await office();
      const [first] = await built.service.propose('task-1', {
        tool: 'rg-x',
        why: 'To search.',
        packages: { brew: 'rg-pkg' },
      });
      await built.service.decline(first?.proposal.id ?? '');

      // Act
      const [, again] = await built.service.propose('task-2', {
        tool: 'rg-y',
        why: 'x',
        packages: { brew: 'rg-pkg' },
      });
      const [other] = await built.service.propose('task-2', {
        tool: 'rg-z',
        why: 'x',
        packages: { brew: 'other-pkg' },
      });

      // Assert
      expect({ again: again?.constructor.name, other: other?.proposal.tool }).toEqual({
        again: 'ProposalRefusal',
        other: 'rg-z',
      });
    });

    it('refuses the package of a declined catalogue tool under another name', async () => {
      // Arrange
      const built = await office();
      const [first] = await built.service.propose('task-1', { tool: 'rg', why: 'To search.' });
      await built.service.decline(first?.proposal.id ?? '');

      // Act
      const [, failure] = await built.service.propose('task-2', {
        tool: 'finder',
        why: 'x',
        packages: { winget: 'BurntSushi.ripgrep.MSVC' },
      });

      // Assert
      expect(failure).toMatchObject({ why: 'declined' });
    });

    it('refuses a winget id of a declined package written in other letter case', async () => {
      // Arrange
      const built = await office();
      const [first] = await built.service.propose('task-1', { tool: 'rg', why: 'To search.' });
      await built.service.decline(first?.proposal.id ?? '');

      // Act
      const [, failure] = await built.service.propose('task-2', {
        tool: 'finder',
        why: 'x',
        packages: { winget: 'burntsushi.RIPGREP.msvc' },
      });

      // Assert
      expect(failure).toMatchObject({ why: 'declined' });
    });

    it('refuses the package of a declined catalogue tool that has no id for one manager', async () => {
      // Arrange
      const built = await office();
      const [first] = await built.service.propose('task-1', { tool: 'awk', why: 'To cut.' });
      await built.service.decline(first?.proposal.id ?? '');

      // Act
      const [, failure] = await built.service.propose('task-2', {
        tool: 'cutter',
        why: 'x',
        packages: { brew: 'gawk' },
      });

      // Assert
      expect(failure).toMatchObject({ why: 'declined' });
    });

    it('allows the alias again once the declined tool is allowed again', async () => {
      // Arrange
      const built = await office();
      const [first] = await built.service.propose('task-1', { tool: 'ripgrep', why: 'To search.' });
      await built.service.decline(first?.proposal.id ?? '');
      await built.service.allowAgain('floor-1', 'ripgrep');

      // Act
      const [alias, failure] = await built.service.propose('task-2', {
        tool: 'rg-x',
        why: 'x',
        packages: { apt: 'ripgrep' },
      });

      // Assert
      expect({ failure, tool: alias?.proposal.tool }).toEqual({ failure: undefined, tool: 'rg-x' });
    });

    it('does not read a declined tool on another floor as a decline here', async () => {
      // Arrange
      const built = await office();
      const [first] = await built.service.propose('task-3', { tool: 'ripgrep', why: 'To search.' });
      await built.service.decline(first?.proposal.id ?? '');

      // Act
      const [alias, failure] = await built.service.propose('task-1', {
        tool: 'rg-x',
        why: 'x',
        packages: { apt: 'ripgrep' },
      });

      // Assert
      expect({ failure, tool: alias?.proposal.tool }).toEqual({ failure: undefined, tool: 'rg-x' });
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

    it('answers a task at its limit asking again for a tool it proposed', async () => {
      // Arrange
      const built = await office();
      await built.service.propose('task-1', JQ);
      await built.service.propose('task-1', { tool: 'node', why: 'x' });

      // Act
      const [again, failure] = await built.service.propose('task-1', JQ);

      // Assert
      expect({ failure, joined: again?.joined }).toEqual({ failure: undefined, joined: true });
    });
  });

  describe('a tool that could not be installed is checked again', () => {
    const missing = () => new ResolveFailure('manager-missing', 'No brew.', [], {});

    async function noted(tool = 'jq') {
      const built = await office();
      built.installer.answers.set(tool, missing());
      const [first] = await built.service.propose('task-1', { tool, why: 'x' });
      return { ...built, note: first!.proposal };
    }

    it.each([
      ['the task that asked', 'task-1', 'jq', ['task-1']],
      ['another task', 'task-2', 'jq', ['task-1', 'task-2']],
      ['a tool the catalogue does not have', 'task-2', 'rg-x', ['task-1', 'task-2']],
    ])(
      'replaces the note with a pending proposal once the system can install it: %s',
      async (_name, taskId, tool, taskIds) => {
        // Arrange
        const built = await noted(tool);
        built.installer.answers.clear();

        // Act
        const [renewed, failure] = await built.service.propose(taskId, { tool, why: 'x' });

        // Assert
        expect({ failure, joined: renewed?.joined }).toEqual({ failure: undefined, joined: false });
        expect(renewed?.proposal).toMatchObject({ state: 'pending', taskIds });
        expect(renewed?.proposal.plan?.digest).toMatch(/^[0-9a-f]{64}$/);
        expect(renewed?.proposal.cannotInstall).toBeUndefined();
        expect(renewed?.proposal.id).not.toBe(built.note.id);
        expect(built.service.list()).toEqual([renewed?.proposal]);
        expect((await built.repository.list())[0]).toEqual([renewed?.proposal]);
      },
    );

    it('keeps the note when what the system gives is not an install the office builds', async () => {
      // Arrange
      const built = await noted();
      built.installer.answers.set('jq', { command: 'jq --not-the-plan' });

      // Act
      const [again] = await built.service.propose('task-2', JQ);

      // Assert
      expect(again?.proposal).toMatchObject({ id: built.note.id, state: 'cannot-install' });
      expect(built.service.list()).toHaveLength(1);
    });

    it('does not check the note again for other package ids', async () => {
      // Arrange
      const built = await noted('rg-x');
      built.installer.answers.clear();

      // Act
      const [, failure] = await built.service.propose('task-2', {
        tool: 'rg-x',
        why: 'x',
        packages: { brew: 'two' },
      });

      // Assert
      expect(failure).toMatchObject({ why: 'ids-differ' });
      expect(built.installer.requests).toHaveLength(1);
    });

    it('keeps the note when its replacement cannot be saved', async () => {
      // Arrange
      const built = await noted();
      built.installer.answers.clear();
      built.repository.failOn('save', new StorageFailure('disk'));

      // Act
      const [, failure] = await built.service.propose('task-2', JQ);

      // Assert
      expect(failure).toBeInstanceOf(StorageFailure);
      expect(built.service.list()).toEqual([built.note]);
      expect((await built.repository.list())[0]).toEqual([built.note]);
    });

    it('gives the saved replacement even when the note cannot be removed from the file', async () => {
      // Arrange
      const built = await noted();
      built.installer.answers.clear();
      built.repository.failOn('remove', new StorageFailure('disk'));

      // Act
      const [renewed, failure] = await built.service.propose('task-2', JQ);

      // Assert
      expect(failure).toBeUndefined();
      expect(renewed?.proposal.state).toBe('pending');
      expect(built.service.list()).toEqual([renewed?.proposal]);
      expect((await built.repository.list())[0]).toEqual([built.note, renewed?.proposal]);
    });

    it('does not renew a note for a package the user has since declined under another name', async () => {
      // Arrange
      const built = await office();
      built.installer.answers.set('tool-x', missing());
      const [first] = await built.service.propose('task-1', {
        tool: 'tool-x',
        why: 'x',
        packages: { brew: 'shared' },
      });
      built.service['proposals'].set(
        'declined-y',
        aProposal({ id: 'declined-y', tool: 'tool-y', ids: { brew: 'shared' }, state: 'declined' }),
      );
      built.installer.answers.clear();

      // Act
      const [, failure] = await built.service.propose('task-2', { tool: 'tool-x', why: 'x' });

      // Assert
      expect(failure).toMatchObject({
        why: 'declined',
        message: 'The user declined tool-y on this floor, and tool-x is the same package.',
      });
      expect(built.service.list().find((one) => one.tool === 'tool-x')).toEqual(first?.proposal);
      expect(built.installer.requests).toHaveLength(1);
    });
  });

  describe('with no key for the plans', () => {
    const noKey = new StorageFailure('no key');
    const plans = new ProposedPlans(
      models.installPlans,
      models.toolCatalogue,
      mock<FixedProposalKey>({ key: () => Fail(noKey) }),
    );

    async function keyless(proposals: ToolProposal[] = []) {
      const built = await office({ proposals });
      const service = newService(
        built.repository,
        built.installer,
        built.journal,
        built.events,
        mock<ProposalLog>({ dropped: () => undefined, failed: () => undefined }),
        plans,
      );
      const [, failure] = await service.load();
      return { ...built, service, loadFailure: failure };
    }

    it('still loads, keeping the declines and leaving out the plans it cannot prove', async () => {
      // Arrange & Act
      const built = await keyless([aProposal({ id: 'a', state: 'declined' }), aProposal()]);

      // Assert
      expect(built.loadFailure).toBeUndefined();
      expect(built.service.list().map((proposal) => [proposal.id, proposal.plan])).toEqual([
        ['a', undefined],
      ]);
    });

    it('fails a proposal with the storage failure, and stores nothing', async () => {
      // Arrange
      const built = await keyless();

      // Act
      const [, failure] = await built.service.propose('task-1', JQ);

      // Assert
      expect(failure).toBe(noKey);
      expect(built.service.list()).toEqual([]);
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

    it('joins a tool that cannot be installed here the way a pending one joins, and makes no second proposal', async () => {
      // Arrange
      const built = await office();
      built.installer.answers.set('jq', new ResolveFailure('manager-missing', 'No brew.', [], {}));
      const [first] = await built.service.propose('task-1', JQ);

      // Act
      const [other] = await built.service.propose('task-2', JQ);
      const [again] = await built.service.propose('task-2', JQ);

      // Assert
      expect(built.service.list()).toHaveLength(1);
      expect([other?.joined, again?.joined]).toEqual([true, true]);
      expect(other?.proposal).toMatchObject({
        id: first?.proposal.id,
        state: 'cannot-install',
        taskIds: ['task-1', 'task-2'],
      });
    });

    it('refuses to join a tool that cannot be installed here with other package ids', async () => {
      // Arrange
      const built = await office();
      built.installer.answers.set(
        'rg-x',
        new ResolveFailure('manager-missing', 'No brew.', [], {}),
      );
      await built.service.propose('task-1', { tool: 'rg-x', why: 'x', packages: { brew: 'one' } });

      // Act
      const [, failure] = await built.service.propose('task-2', {
        tool: 'rg-x',
        why: 'x',
        packages: { brew: 'two' },
      });

      // Assert
      expect(failure).toMatchObject({ why: 'ids-differ' });
    });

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

    it('shows a person’s name as one word of the line: no control or separator characters, and no longer than 40', async () => {
      // Arrange
      const built = await office();

      // Act
      await built.service.propose('task-1', JQ, 'Ri\nta · tool evil\u202e\u2028x');
      await built.service.propose('task-2', JQ, '\n· \u0007');
      await built.service.propose(
        'task-1',
        { ...JQ, packages: { winget: 'evil.jq' } },
        'N'.repeat(100),
      );

      // Assert
      expect(lines(built.records).map((line) => /person (.*?) · tool/.exec(line)?.[1])).toEqual([
        'Rita tool evilx',
        '-',
        'N'.repeat(40),
      ]);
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

    it('refuses a decision on a proposal that is decided, installed or gone', async () => {
      // Arrange
      const built = await office({
        proposals: [
          aProposal({ id: 'done', state: 'declined', tool: 'git' }),
          aProposal({ id: 'approved', state: 'installed' }),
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
      ).toEqual(['declined', 'installed']);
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
    it('moves a pending proposal to approved when the digest is the stored plan’s, and answers before anything runs', async () => {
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

    it.each([
      ['the stored plan was changed, with its old digest', { source: 'somewhere-else' }],
      ['the stored digest was replaced by the one shown', { digest: 'f'.repeat(64) }],
    ])('recomputes the digest and refuses when %s', async (_name, change) => {
      // Arrange
      const proposal = aProposal();
      const built = await office({ proposals: [proposal] });
      const plan = { ...proposal.plan!, ...change };
      built.service['proposals'].set(proposal.id, { ...proposal, plan });
      built.events.events.length = 0;

      // Act
      const [, failure] = await built.service.approve(proposal.id, plan.digest);

      // Assert
      expect(failure).toMatchObject({ why: 'digest' });
      expect(built.service.list()[0]?.state).toBe('pending');
      expect(built.events.events).toEqual([]);
    });

    it('refuses a pending proposal that has lost its plan', async () => {
      // Arrange
      const { plan: _plan, ...bare } = aProposal();
      const built = await office({ proposals: [aProposal()] });
      built.service['proposals'].set(bare.id, bare);

      // Act
      const [, failure] = await built.service.approve(bare.id, 'f'.repeat(64));

      // Assert
      expect(failure).toMatchObject({ why: 'digest' });
      expect(built.service.list()[0]?.state).toBe('pending');
    });

    it('refuses a note that has no plan', async () => {
      // Arrange
      const { plan: _plan, ...note } = aProposal();
      const built = await office({ proposals: [{ ...note, state: 'cannot-install' }] });

      // Act
      const [, failure] = await built.service.approve(note.id, 'f'.repeat(64));

      // Assert
      expect(failure).toMatchObject({ why: 'state' });
      expect(built.service.list()[0]?.state).toBe('cannot-install');
    });

    it('refuses when the key cannot be read, and changes nothing', async () => {
      // Arrange
      const key = new FixedProposalKey();
      const proposal = aProposal();
      const repository = new InMemoryRepository<ToolProposal>([proposal]);
      const events = new RecordingEvents();
      const service = newService(
        repository,
        new FakeInstaller(models.installPlans),
        mock<TaskJournal>({ onClosed: () => undefined }),
        events,
        undefined,
        new ProposedPlans(models.installPlans, models.toolCatalogue, key),
      );
      await service.load();
      key.unreadable = true;

      // Act
      const [, failure] = await service.approve(proposal.id, proposal.plan?.digest ?? '');

      // Assert
      expect(failure).toMatchObject({
        why: 'key',
        message: 'The office cannot read its proposal key, so it cannot check the plan.',
      });
      expect(service.list()[0]?.state).toBe('pending');
      expect((await repository.list())[0]).toEqual([proposal]);
      expect(events.events).toEqual([]);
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

  describe('installing an approved proposal', () => {
    const jq = () => aProposal({ id: 'jq', taskIds: ['task-1'] });
    const git = () => aProposal({ id: 'git', tool: 'git', taskIds: ['task-2'] });
    type Built = Awaited<ReturnType<typeof office>>;
    type Ran = Result<InstallDone, InstallFailure>;

    const approve = (built: Built, id: string) => {
      const shown = built.service.list().find((one) => one.id === id);
      return built.service.approve(id, shown?.plan?.digest ?? '', shown?.install?.approvedAt);
    };
    const found = (built: Built, id: string) => built.service.list().find((one) => one.id === id);
    /** Ends once what was asked of the service so far has happened. */
    const settledDown = async (built: Built) => {
      await built.service.allowAgain('no-floor', 'no-tool');
      await built.installs.idle();
    };
    /** The next install does not end until the test says how. */
    const held = (built: Built) => {
      let finish: (end: Ran) => void = () => undefined;
      const end = new Promise<Ran>((done) => {
        finish = done;
      });
      const install = vi.spyOn(built.installer, 'install').mockImplementationOnce(() => end);
      const started = () => vi.waitFor(() => expect(install).toHaveBeenCalled());
      return { install, started, finish: (how: Ran = Ok(true)) => finish(how) };
    };
    const messages = new ToolDecisionMessages();

    it('runs the stored plan once, records both versions and tells its tasks (AC-C5)', async () => {
      // Arrange
      const proposal = aProposal({ id: 'jq', taskIds: ['task-1', 'task-2'] });
      const built = await office({ proposals: [proposal] });
      built.installer.record = Ok('1.8.0');

      // Act
      await approve(built, 'jq');
      await settledDown(built);

      // Assert
      expect(built.installer.installed).toEqual([proposal.plan]);
      expect(found(built, 'jq')).toMatchObject({
        state: 'installed',
        install: { approvedAt: TEST_NOW, approvedVersion: '1.7.1', installedVersion: '1.8.0' },
      });
      const text = messages.installed('jq', '1.8.0');
      expect(built.sent).toEqual([
        { taskId: 'task-1', text },
        { taskId: 'task-2', text },
      ]);
      expect((await built.repository.list())[0]).toEqual([found(built, 'jq')]);
    });

    it('says an older version the package manager left in place is installed, with that version', async () => {
      // Arrange
      const built = await office({ proposals: [aProposal({ id: 'jq' })] });
      built.installer.record = Ok('1.6');

      // Act
      await approve(built, 'jq');
      await settledDown(built);

      // Assert
      expect(found(built, 'jq')).toMatchObject({
        state: 'installed',
        install: { approvedVersion: '1.7.1', installedVersion: '1.6' },
      });
      expect(built.sent).toEqual([{ taskId: 'task-1', text: messages.installed('jq', '1.6') }]);
    });

    it('keeps the installed version and a pending restart over a reload', async () => {
      // Arrange
      const install = {
        approvedAt: TEST_NOW,
        approvedVersion: '1.7.1',
        installedVersion: '1.8.0',
        restartPending: true as const,
        unconfirmed: true as const,
      };
      const proposal = aProposal({ id: 'jq', state: 'installed', install });

      // Act
      const built = await office({ proposals: [proposal] });

      // Assert
      expect(found(built, 'jq')?.install).toEqual(install);
    });

    it('keeps a failed install’s cleaned output for the card only (SC-26)', async () => {
      // Arrange
      const built = await office({ proposals: [jq()] });
      built.installer.result = Fail(
        new InstallFailure('exited', 'no bottle in /Users/ada/x ghp_0123456789012345678901234'),
      );

      // Act
      await approve(built, 'jq');
      await settledDown(built);

      // Assert
      expect(found(built, 'jq')).toMatchObject({
        state: 'failed',
        install: { why: 'exited', detail: 'no bottle in ~/x [hidden]' },
      });
      expect(built.sent).toEqual([{ taskId: 'task-1', text: messages.notInstalled('jq') }]);
      expect(JSON.stringify([built.sent, built.records])).not.toContain('bottle');
    });

    it('is cancelled when the person said no to the system’s dialog', async () => {
      // Arrange
      const built = await office({ proposals: [jq()] });
      built.installer.result = Fail(new InstallFailure('cancelled'));

      // Act
      await approve(built, 'jq');
      await settledDown(built);

      // Assert
      expect(found(built, 'jq')?.state).toBe('cancelled');
    });

    it('installs one at a time on the whole computer', async () => {
      // Arrange
      const built = await office({ proposals: [jq(), git()] });
      const first = held(built);
      await approve(built, 'jq');
      await approve(built, 'git');
      await first.started();
      const waiting = [found(built, 'jq')?.state, found(built, 'git')?.state];

      // Act
      first.finish();
      await settledDown(built);

      // Assert
      expect(waiting).toEqual(['installing', 'approved']);
      expect([found(built, 'jq')?.state, found(built, 'git')?.state]).toEqual([
        'installed',
        'installed',
      ]);
    });

    it('holds the queue after a run goes past its limit, until it really ends', async () => {
      // Arrange
      const built = await office({ proposals: [jq(), git()] });
      const first = held(built);
      let end: (ran: Ran) => void = () => undefined;
      const later = new Promise<Ran>((done) => {
        end = done;
      });
      await approve(built, 'jq');
      await approve(built, 'git');
      await first.started();
      first.finish(Fail(new InstallFailure('still-running', '', later)));
      await built.service.allowAgain('no-floor', 'no-tool');
      const waiting = found(built, 'git')?.state;

      // Act
      end(Ok(true));
      await settledDown(built);

      // Assert
      expect(waiting).toBe('approved');
      expect(found(built, 'git')?.state).toBe('installed');
    });

    it.each([
      ['just before a day has passed', APPROVAL_TTL_MS - 1, 'installed', 2],
      ['a day after the approval', APPROVAL_TTL_MS, 'expired', 1],
    ])('judges a waiting approval %s (AC-S5)', async (_name, age, state, runs) => {
      // Arrange
      const built = await office({ proposals: [jq(), git()] });
      const first = held(built);
      await approve(built, 'jq');
      await approve(built, 'git');
      await first.started();
      built.clock.set(new Date(Date.parse(TEST_NOW) + age).toISOString());

      // Act
      first.finish();
      await settledDown(built);

      // Assert
      expect(found(built, 'git')?.state).toBe(state);
      expect(first.install).toHaveBeenCalledTimes(runs);
      expect(built.sent.at(-1)?.taskId).toBe('task-2');
    });

    it('does not run a package declined while it waited', async () => {
      // Arrange
      const twin = aProposal({ id: 'twin', tool: 'other', ids: { brew: 'git' } });
      const built = await office({ proposals: [jq(), git(), twin] });
      const first = held(built);
      await approve(built, 'jq');
      await approve(built, 'git');
      await first.started();
      await built.service.decline('twin');

      // Act
      first.finish();
      await settledDown(built);

      // Assert
      expect(found(built, 'git')).toMatchObject({
        state: 'declined',
        install: { why: 'declined' },
      });
      expect(first.install).toHaveBeenCalledTimes(1);
      expect(built.sent.at(-1)).toEqual({
        taskId: 'task-2',
        text: new ToolDecisionMessages().declined('git'),
      });
    });

    it.each([
      [
        'the system is one where installing was not tried',
        'not-offered',
        (built: Built) => {
          built.finder.platform = 'linux';
        },
      ],
      [
        'the person is to run the plan now',
        'not-offered',
        (built: Built) => {
          const waiting = found(built, 'git')!;
          const plan = { ...waiting.plan!, elevation: 'you-run-it' as const };
          built.service['proposals'].set('git', { ...waiting, plan });
        },
      ],
      [
        'the plan is not the approved one any more',
        'plan-changed',
        (built: Built) => {
          const waiting = found(built, 'git')!;
          const plan = { ...waiting.plan!, source: 'somewhere-else' };
          built.service['proposals'].set('git', { ...waiting, plan });
        },
      ],
    ])('runs nothing when, just before, %s', async (_name, why, change) => {
      // Arrange
      const built = await office({ proposals: [jq(), git()] });
      const first = held(built);
      await approve(built, 'jq');
      await approve(built, 'git');
      await first.started();
      change(built);

      // Act
      first.finish();
      await settledDown(built);

      // Assert
      expect(found(built, 'git')).toMatchObject({ state: 'failed', install: { why } });
      expect(first.install).toHaveBeenCalledTimes(1);
    });

    it('runs nothing when the key to check the plan can no longer be read', async () => {
      // Arrange
      const key = new FixedProposalKey();
      const plans = new ProposedPlans(models.installPlans, models.toolCatalogue, key);
      const installer = new FakeInstaller(models.installPlans);
      const installs = installsOf(installer);
      const proposal = jq();
      const service = newService(
        new InMemoryRepository<ToolProposal>([proposal]),
        installer,
        mock<TaskJournal>({ onClosed: () => undefined }),
        new RecordingEvents(),
        undefined,
        plans,
        undefined,
        undefined,
        installs,
      );
      await service.load();
      let release: () => void = () => undefined;
      installs.queue(
        () =>
          new Promise<void>((done) => {
            release = done;
          }),
      );
      await service.approve('jq', proposal.plan?.digest ?? '');
      key.unreadable = true;

      // Act
      await Promise.resolve();
      release();
      await installs.idle();

      // Assert
      expect(service.list()[0]).toMatchObject({ state: 'failed', install: { why: 'unchecked' } });
      expect(installer.installed).toEqual([]);
    });

    it('does not run an approval declined before its install starts, and tells the task once', async () => {
      // Arrange
      const built = await office({ proposals: [jq(), git()] });
      const first = held(built);
      await approve(built, 'jq');
      await approve(built, 'git');
      await first.started();

      // Act
      const [, failure] = await built.service.decline('git');
      first.finish();
      await settledDown(built);

      // Assert
      expect(failure).toBeUndefined();
      expect(found(built, 'git')).toMatchObject({
        state: 'declined',
        install: { why: 'declined' },
      });
      expect((await built.repository.list())[0]).toContainEqual(found(built, 'git'));
      expect(first.install).toHaveBeenCalledTimes(1);
      expect(built.sent.filter(({ taskId }) => taskId === 'task-2')).toEqual([
        { taskId: 'task-2', text: messages.declined('git') },
      ]);
    });

    it('lets a decline that comes just ahead of the start win: nothing runs', async () => {
      // Arrange
      const built = await office({ proposals: [jq()] });
      const install = vi.spyOn(built.installer, 'install');

      // Act
      const approving = approve(built, 'jq');
      const [, failure] = await built.service.decline('jq');
      await approving;
      await settledDown(built);

      // Assert
      expect(failure).toBeUndefined();
      expect(found(built, 'jq')).toMatchObject({
        state: 'declined',
        install: { why: 'declined' },
      });
      expect(install).not.toHaveBeenCalled();
      expect(built.sent).toEqual([{ taskId: 'task-1', text: messages.declined('jq') }]);
    });

    it('refuses a decline that comes while the start is being saved: the install runs', async () => {
      // Arrange
      const built = await office({ proposals: [jq()] });
      let release: () => void = () => undefined;
      built.installs.queue(
        () =>
          new Promise<void>((done) => {
            release = done;
          }),
      );
      await approve(built, 'jq');
      const save = built.repository.save.bind(built.repository);
      let write: () => void = () => undefined;
      const written = new Promise<void>((done) => {
        write = done;
      });
      const saving = vi.spyOn(built.repository, 'save').mockImplementationOnce(async (next) => {
        await written;
        return save(next);
      });
      const install = vi.spyOn(built.installer, 'install');
      release();
      await vi.waitFor(() => expect(saving).toHaveBeenCalled());

      // Act
      const declining = built.service.decline('jq');
      write();
      const [, failure] = await declining;
      await settledDown(built);

      // Assert
      expect(failure).toMatchObject({ why: 'state' });
      expect(found(built, 'jq')?.state).toBe('installed');
      expect(install).toHaveBeenCalledTimes(1);
      expect(built.sent.map(({ text }) => text)).not.toContain(messages.declined('jq'));
    });

    it('expires a waiting approval when its task closes, and tells no one', async () => {
      // Arrange
      const built = await office({ proposals: [jq(), git()] });
      const first = held(built);
      await approve(built, 'jq');
      await approve(built, 'git');
      await first.started();

      // Act
      built.close('task-2');
      await built.service.allowAgain('no-floor', 'no-tool');
      const closed = found(built, 'git');
      first.finish();
      await settledDown(built);

      // Assert
      expect(closed).toMatchObject({ state: 'expired', install: { why: 'task-closed' } });
      expect(first.install).toHaveBeenCalledTimes(1);
      expect(built.sent.map(({ taskId }) => taskId)).toEqual(['task-1']);
    });

    it('keeps a waiting approval while another of its tasks is open', async () => {
      // Arrange
      const shared = aProposal({ id: 'git', tool: 'git', taskIds: ['task-2', 'task-1'] });
      const built = await office({ proposals: [jq(), shared] });
      const first = held(built);
      await approve(built, 'jq');
      await approve(built, 'git');
      await first.started();

      // Act
      built.close('task-2');
      first.finish();
      await settledDown(built);

      // Assert
      expect(found(built, 'git')?.state).toBe('installed');
    });

    it('finishes an install already begun when its task closes', async () => {
      // Arrange
      const built = await office({ proposals: [jq()] });
      const first = held(built);
      await approve(built, 'jq');
      await first.started();

      // Act
      built.close('task-1');
      first.finish();
      await settledDown(built);

      // Assert
      expect(found(built, 'jq')?.state).toBe('installed');
    });

    it('does not bring back a proposal whose floor closed while it installed', async () => {
      // Arrange
      const built = await office({ proposals: [jq()] });
      const first = held(built);
      await approve(built, 'jq');
      await first.started();
      await built.service.removeFloor('floor-1');

      // Act
      first.finish();
      await settledDown(built);

      // Assert
      expect(built.service.list()).toEqual([]);
      expect((await built.repository.list())[0]).toEqual([]);
      expect(built.sent).toEqual([]);
    });

    it('runs nothing for a proposal removed before its turn', async () => {
      // Arrange
      const built = await office({ proposals: [jq(), git()] });
      const first = held(built);
      await approve(built, 'jq');
      await approve(built, 'git');
      await first.started();
      await built.service.removeFloor('floor-1');

      // Act
      first.finish();
      await settledDown(built);

      // Assert
      expect(first.install).toHaveBeenCalledTimes(1);
    });

    it('does not start an install it cannot record, and says nothing ran', async () => {
      // Arrange
      const built = await office({ proposals: [jq(), git()] });
      const first = held(built);
      await approve(built, 'jq');
      await approve(built, 'git');
      await first.started();
      built.repository.failOn('save', new StorageFailure('disk'));

      // Act
      first.finish();
      await settledDown(built);

      // Assert
      expect(found(built, 'git')).toMatchObject({
        state: 'failed',
        install: { why: 'not-recorded' },
      });
      expect(first.install).toHaveBeenCalledTimes(1);
      expect(built.sent.at(-1)).toEqual({
        taskId: 'task-2',
        text: new ToolDecisionMessages().notInstalled('git'),
      });
    });

    it('keeps how it ended when the file cannot be written', async () => {
      // Arrange
      const built = await office({ proposals: [jq()] });
      const first = held(built);
      await approve(built, 'jq');
      await first.started();
      built.repository.failOn('save', new StorageFailure('disk'));

      // Act
      first.finish();
      await settledDown(built);

      // Assert
      expect(found(built, 'jq')?.state).toBe('installed');
    });

    it.each(['failed', 'expired', 'cancelled'] as const)(
      'can be approved again once %s',
      async (state) => {
        // Arrange
        const install = {
          approvedAt: '2025-01-01T00:00:00.000Z',
          approvedVersion: '1.7.1',
          why: 'exited' as const,
          detail: 'old',
        };
        const built = await office({ proposals: [aProposal({ id: 'jq', state, install })] });

        // Act
        const [again] = await approve(built, 'jq');
        await settledDown(built);

        // Assert
        expect(again?.install).toEqual({ approvedAt: TEST_NOW, approvedVersion: '1.7.1' });
        expect(found(built, 'jq')?.state).toBe('installed');
      },
    );

    it('is not approved again while a newer proposal of the tool waits on the floor', async () => {
      // Arrange
      const built = await office({
        proposals: [aProposal({ id: 'jq', state: 'failed' }), aProposal({ id: 'newer' })],
      });

      // Act
      const [, failure] = await approve(built, 'jq');

      // Assert
      expect(failure).toMatchObject({
        why: 'state',
        message: 'A newer proposal of jq replaced this one.',
      });
    });

    it.each(['linux', 'win32'] as const)(
      'refuses to approve on %s, and does not offer it',
      async (platform) => {
        // Arrange
        const built = await office({ proposals: [jq()] });
        built.finder.platform = platform;

        // Act
        const [, failure] = await approve(built, 'jq');

        // Assert
        expect(failure).toMatchObject({ why: 'system' });
        expect(built.service.approveOffered(found(built, 'jq')!)).toBe(false);
        expect(built.installer.installed).toEqual([]);
      },
    );

    it('offers approving only for a proposal it would accept', async () => {
      // Arrange
      const { plan: _plan, ...bare } = aProposal({ id: 'bare', tool: 'gh' });
      const built = await office({
        proposals: [jq(), aProposal({ id: 'no', tool: 'git', state: 'declined' })],
      });

      // Act
      const offered = [...built.service.list(), bare].map((one) => [
        one.id,
        built.service.approveOffered(one),
      ]);

      // Assert
      expect(Object.fromEntries(offered)).toEqual({ jq: true, no: false, bare: false });
    });

    it('gives brew exactly the stored arguments, and nothing else runs as a change', async () => {
      // Arrange
      const programs = new FakePrograms({
        'brew info --json=v2 --formula jq': {
          stdout: JSON.stringify({
            formulae: [{ name: 'jq', tap: 'homebrew/core', versions: { stable: '1.7.1' } }],
          }),
        },
        'brew install --formula homebrew/core/jq': {},
        'brew list --versions jq': { stdout: 'jq 1.7.1\n' },
      });
      const installer = new MacInstaller(
        new PackageProbes(programs, models.packageIds),
        models.installPlans,
        new PackageInstalls(programs),
      );
      const installs = installsOf(installer);
      const proposal = jq();
      const service = newService(
        new InMemoryRepository<ToolProposal>([proposal]),
        installer,
        mock<TaskJournal>({ onClosed: () => undefined }),
        new RecordingEvents(),
        undefined,
        undefined,
        undefined,
        undefined,
        installs,
      );
      await service.load();

      // Act
      await service.approve('jq', proposal.plan?.digest ?? '');
      await installs.idle();

      // Assert
      expect(programs.changes.map((run) => [run.program, ...run.args].join(' '))).toEqual([
        'brew install --formula homebrew/core/jq',
      ]);
      expect(service.list()[0]?.state).toBe('installed');
    });
  });

  describe('a decision whose plan no longer verifies still covers only what its card showed', () => {
    /** The card showed brew's `zz-helper`; the apt id was never on it. */
    const broken = (state: 'declined' | 'skipped') => {
      const proposal = aProposal({
        id: 'helper',
        tool: 'zz-helper',
        ids: { brew: 'zz-helper', apt: 'ripgrep' },
        state,
      });
      return { ...proposal, plan: { ...proposal.plan, digest: 'f'.repeat(64) } };
    };

    it.each(['declined', 'skipped'] as const)(
      'lets the package of an unshown id be proposed after one was %s',
      async (state) => {
        // Arrange
        const built = await office({ edited: [broken(state)] });

        // Act
        const [proposed, failure] = await built.service.propose('task-1', {
          tool: 'finder',
          why: 'x',
          packages: { apt: 'ripgrep' },
        });

        // Assert
        expect({ failure, state: proposed?.proposal.state }).toEqual({
          failure: undefined,
          state: 'pending',
        });
      },
    );

    it('still refuses the package the card showed', async () => {
      // Arrange
      const built = await office({ edited: [broken('declined')] });

      // Act
      const [, failure] = await built.service.propose('task-2', {
        tool: 'finder',
        why: 'x',
        packages: { brew: 'zz-helper' },
      });

      // Assert
      expect(failure).toMatchObject({ why: 'declined' });
    });

    it.each([
      ['no readable plan', { method: 'brew' }],
      ['a plan naming what is no id', { plan: { method: 'brew', packageId: 'a b' } }],
    ])('covers every id named when there is %s to say what was shown', async (_name, plan) => {
      // Arrange
      const built = await office({ edited: [{ ...broken('declined'), plan }] });

      // Act
      const [, failure] = await built.service.propose('task-2', {
        tool: 'finder',
        why: 'x',
        packages: { apt: 'ripgrep' },
      });

      // Assert
      expect(failure).toMatchObject({ why: 'declined' });
    });
  });

  describe('a plan the user runs is not approved', () => {
    it('refuses to approve a you-run-it plan, even with its own digest', async () => {
      // Arrange
      const proposal = aProposal({}, 'you-run-it');
      const built = await office({ proposals: [proposal] });

      // Act
      const [, failure] = await built.service.approve(proposal.id, proposal.plan?.digest ?? '');

      // Assert
      expect(failure).toMatchObject({
        why: 'elevation',
        message: 'You run this command yourself: the office does not run it.',
      });
      expect(built.service.list()[0]?.state).toBe('pending');
    });
  });

  describe('a decline covers every name of the package', () => {
    const waiting = () => {
      const { plan: _plan, ...bare } = aProposal({
        id: 'note',
        tool: 'rg-y',
        ids: { apt: 'ripgrep' },
        taskIds: ['task-4'],
      });
      const note: ToolProposal = {
        ...bare,
        state: 'cannot-install',
        cannotInstall: { why: 'manager-missing', message: 'No manager.', ids: bare.ids },
      };
      return [
        aProposal({ id: 'main', tool: 'rg', taskIds: ['task-1'] }),
        aProposal({ id: 'alias', tool: 'rg-x', ids: { brew: 'ripgrep' }, taskIds: ['task-2'] }),
        note,
        aProposal({ id: 'elsewhere', tool: 'ripgrep', floorId: 'floor-2', taskIds: ['task-3'] }),
        aProposal({ id: 'other', tool: 'git', taskIds: ['task-5'] }),
      ];
    };
    const states = (service: ToolProposalsService) =>
      Object.fromEntries(service.list().map((proposal) => [proposal.id, proposal.state]));
    const declinedAndPending = () => [
      aProposal({ id: 'declined', tool: 'ripgrep', state: 'declined' }),
      aProposal({ id: 'alias', tool: 'rg-x', ids: { brew: 'ripgrep' } }),
    ];

    it('declines the floor’s other waiting proposals of the package and tells their tasks', async () => {
      // Arrange
      const built = await office({ proposals: waiting() });

      // Act
      const [declined] = await built.service.decline('main');

      // Assert
      expect(declined?.id).toBe('main');
      expect(states(built.service)).toEqual({
        main: 'declined',
        alias: 'declined',
        note: 'declined',
        elsewhere: 'pending',
        other: 'pending',
      });
      expect(built.sent).toEqual([
        { taskId: 'task-1', text: new ToolDecisionMessages().declined('rg') },
        { taskId: 'task-2', text: new ToolDecisionMessages().declined('rg-x') },
        { taskId: 'task-4', text: new ToolDecisionMessages().declined('rg-y') },
      ]);
    });

    it('does not cascade a skip', async () => {
      // Arrange
      const built = await office({ proposals: waiting() });

      // Act
      await built.service.skip('main');

      // Assert
      expect(states(built.service)).toMatchObject({ alias: 'pending', note: 'cannot-install' });
    });

    it('says so when another proposal of the package cannot be declined, and still declines the rest', async () => {
      // Arrange
      const built = await office({ proposals: waiting() });
      const save = built.repository.save.bind(built.repository);
      vi.spyOn(built.repository, 'save').mockImplementation(async (proposal) =>
        proposal.id === 'alias' ? Fail(new StorageFailure('disk')) : save(proposal),
      );

      // Act
      const [, failure] = await built.service.decline('main');

      // Assert
      expect(failure).toBeInstanceOf(StorageFailure);
      expect(states(built.service)).toMatchObject({
        main: 'declined',
        alias: 'pending',
        note: 'declined',
      });
    });

    it('refuses to approve a proposal whose own package was declined', async () => {
      // Arrange
      const proposals = declinedAndPending();
      const built = await office({ proposals });

      // Act
      const [, failure] = await built.service.approve('alias', proposals[1]?.plan?.digest ?? '');

      // Assert
      expect(failure).toMatchObject({ why: 'declined' });
      expect(states(built.service).alias).toBe('pending');
    });

    it('refuses to join a proposal whose own package was declined, though no id is named', async () => {
      // Arrange
      const built = await office({ proposals: declinedAndPending() });

      // Act
      const [, failure] = await built.service.propose('task-2', { tool: 'rg-x', why: 'x' });

      // Assert
      expect(failure).toMatchObject({ why: 'declined' });
      expect(built.service.list().find((each) => each.id === 'alias')?.taskIds).toEqual(['task-1']);
    });
  });

  describe('a skip holds for the task that asked (AC-C7)', () => {
    it('refuses the same task proposing the tool again, and takes it from a later task', async () => {
      // Arrange
      const built = await office();
      const [first] = await built.service.propose('task-1', JQ);
      await built.service.skip(first?.proposal.id ?? '');

      // Act
      const [, again] = await built.service.propose('task-1', JQ);
      const [later, failure] = await built.service.propose('task-2', JQ);

      // Assert
      expect(again).toMatchObject({
        why: 'skipped',
        message:
          'The user answered "use what’s installed" for jq in this task. Check whether it is on this computer, and carry on without it if it is not.',
      });
      expect({ failure, state: later?.proposal.state }).toEqual({
        failure: undefined,
        state: 'pending',
      });
    });

    it('refuses the same task the package under another name', async () => {
      // Arrange
      const built = await office({ proposals: [aProposal({ tool: 'ripgrep', state: 'skipped' })] });

      // Act
      const [, failure] = await built.service.propose('task-1', {
        tool: 'rg-x',
        why: 'x',
        packages: { brew: 'ripgrep' },
      });

      // Assert
      expect(failure).toMatchObject({
        why: 'skipped',
        message:
          'The user answered "use what’s installed" for ripgrep in this task, and rg-x is the same package. Check whether it is on this computer, and carry on without it if it is not.',
      });
    });

    it('does not let the task join a waiting proposal of the package, though no id is named', async () => {
      // Arrange
      const built = await office({
        proposals: [
          aProposal({ id: 'skipped', tool: 'ripgrep', state: 'skipped' }),
          aProposal({ id: 'alias', tool: 'rg-x', ids: { brew: 'ripgrep' }, taskIds: ['task-2'] }),
        ],
      });

      // Act
      const [, failure] = await built.service.propose('task-1', { tool: 'rg-x', why: 'x' });

      // Assert
      expect(failure).toMatchObject({ why: 'skipped' });
      expect(built.service.list().find((each) => each.id === 'alias')?.taskIds).toEqual(['task-2']);
    });
  });

  describe('a decision covers only the package its card showed', () => {
    // On a Homebrew system the card shows `zz-helper`; the apt id is never shown.
    const HELPER: ToolProposalInput = {
      tool: 'zz-helper',
      why: 'To help.',
      packages: { brew: 'zz-helper', apt: 'git' },
    };
    const helper = (overrides: Partial<ToolProposal> = {}): ToolProposal =>
      aProposal({
        id: 'helper',
        tool: 'zz-helper',
        ids: { brew: 'zz-helper', apt: 'git' },
        ...overrides,
      });
    const declinedGit = (): ToolProposal =>
      aProposal({ id: 'git', tool: 'git', state: 'declined' });

    it('declines only what was shown: another task’s tool named by an unshown id still waits', async () => {
      // Arrange
      const built = await office();
      await built.service.propose('task-2', { tool: 'git', why: 'x' });
      const [first] = await built.service.propose('task-1', HELPER);

      // Act
      await built.service.decline(first?.proposal.id ?? '');
      const [again, failure] = await built.service.propose('task-1', { tool: 'git', why: 'x' });

      // Assert
      expect({ failure, state: again?.proposal.state }).toEqual({
        failure: undefined,
        state: 'pending',
      });
      expect(built.sent.map(({ taskId }) => taskId)).toEqual(['task-1']);
    });

    it('leaves a waiting proposal whose unshown id is the package declined', async () => {
      // Arrange
      const built = await office({
        proposals: [helper({ taskIds: ['task-2'] }), aProposal({ id: 'git', tool: 'git' })],
      });

      // Act
      await built.service.decline('git');

      // Assert
      expect(built.service.list().find((one) => one.id === 'helper')?.state).toBe('pending');
      expect(built.sent.map(({ taskId }) => taskId)).toEqual(['task-1']);
    });

    it('lets a task that skipped a tool propose the package of its unshown id', async () => {
      // Arrange
      const built = await office();
      const [first] = await built.service.propose('task-1', HELPER);
      await built.service.skip(first?.proposal.id ?? '');

      // Act
      const [git, failure] = await built.service.propose('task-1', { tool: 'git', why: 'x' });

      // Assert
      expect({ failure, state: git?.proposal.state }).toEqual({
        failure: undefined,
        state: 'pending',
      });
    });

    it('declines together two names whose cards show the same package', async () => {
      // Arrange
      const built = await office({
        proposals: [
          aProposal({ id: 'one', tool: 'one', ids: { brew: 'shared' } }),
          aProposal({ id: 'two', tool: 'two', ids: { brew: 'shared' }, taskIds: ['task-2'] }),
        ],
      });

      // Act
      await built.service.decline('one');

      // Assert
      expect(built.service.list().map((one) => one.state)).toEqual(['declined', 'declined']);
    });

    it('approves a proposal whose unshown id is a declined package', async () => {
      // Arrange
      const pending = helper();
      const built = await office({ proposals: [declinedGit(), pending] });

      // Act
      const [approved, failure] = await built.service.approve('helper', pending.plan?.digest ?? '');

      // Assert
      expect({ failure, state: approved?.state }).toEqual({
        failure: undefined,
        state: 'approved',
      });
    });

    it('lets a task join a proposal whose unshown id is a declined package', async () => {
      // Arrange
      const built = await office({ proposals: [declinedGit(), helper()] });

      // Act
      const [joined, failure] = await built.service.propose('task-2', {
        tool: 'zz-helper',
        why: 'x',
      });

      // Assert
      expect({ failure, taskIds: joined?.proposal.taskIds }).toEqual({
        failure: undefined,
        taskIds: ['task-1', 'task-2'],
      });
    });

    it('renews a note of a package that a declined card held only as an unshown id', async () => {
      // Arrange
      const { plan: _plan, ...bare } = aProposal({ id: 'note', tool: 'git' });
      const note: ToolProposal = {
        ...bare,
        state: 'cannot-install',
        cannotInstall: { why: 'manager-missing', message: 'No manager.', ids: {} },
      };
      const built = await office({ proposals: [helper({ state: 'declined' }), note] });

      // Act
      const [renewed, failure] = await built.service.propose('task-2', { tool: 'git', why: 'x' });

      // Assert
      expect({ failure, state: renewed?.proposal.state }).toEqual({
        failure: undefined,
        state: 'pending',
      });
    });
  });

  describe('a failed proposal that a newer one of the tool replaced', () => {
    const install = {
      approvedAt: '2025-01-01T00:00:00.000Z',
      approvedVersion: '1.7.1',
      why: 'exited' as const,
    };
    const old = () =>
      aProposal({ id: 'old', state: 'failed', install, createdAt: '2025-01-01T00:00:00.000Z' });
    const next = (overrides: Partial<ToolProposal> = {}) =>
      aProposal({
        id: 'new',
        taskIds: ['task-2'],
        createdAt: '2025-01-02T00:00:00.000Z',
        ...overrides,
      });
    const byId = (built: Awaited<ReturnType<typeof office>>, id: string) =>
      built.service.list().find((one) => one.id === id);

    it.each([
      ['a newer one of the tool on its floor waits', next(), true],
      ['the newer one failed too', next({ state: 'failed', install }), true],
      ['the newer one is of another floor', next({ floorId: 'floor-2' }), false],
      ['the newer one is of another tool', next({ tool: 'git' }), false],
      ['the other one is older', next({ createdAt: '2024-01-01T00:00:00.000Z' }), false],
    ])('is replaced when %s: %#', async (_name, other, replaced) => {
      // Arrange
      const built = await office({ proposals: [old(), other] });

      // Act
      const said = built.service.replaced(byId(built, 'old')!);

      // Assert
      expect(said).toBe(replaced);
    });

    it('says only a failed one is replaced', async () => {
      // Arrange
      const built = await office({ proposals: [{ ...old(), state: 'expired' }, next()] });

      // Act
      const said = built.service.replaced(byId(built, 'old')!);

      // Assert
      expect(said).toBe(false);
    });

    it('is not approved again, though the newer one no longer waits', async () => {
      // Arrange
      const built = await office({ proposals: [old(), next({ state: 'skipped' })] });
      const stored = byId(built, 'old')!;

      // Act
      const [, failure] = await built.service.approve(
        'old',
        stored.plan!.digest,
        install.approvedAt,
      );

      // Assert
      expect(failure).toMatchObject({ why: 'state' });
      expect(built.service.approveRefused(stored)).toBe('newer');
    });

    it('is only cleared by skip: no task is told and nothing else is decided', async () => {
      // Arrange
      const built = await office({ proposals: [old(), next()] });

      // Act
      const [, failure] = await built.service.skip('old');

      // Assert
      expect(failure).toBeUndefined();
      expect(built.service.list().map(({ id, state }) => [id, state])).toEqual([
        ['new', 'pending'],
      ]);
      expect((await built.repository.list())[0]?.map(({ id }) => id)).toEqual(['new']);
      expect(built.sent).toEqual([]);
      const [again] = await built.service.propose('task-1', JQ);
      expect(again?.proposal.id).toBe('new');
    });

    it('is not declined: the stale card is told it no longer waits, and nothing changes', async () => {
      // Arrange
      const built = await office({ proposals: [old(), next()] });

      // Act
      const [, failure] = await built.service.decline('old');

      // Assert
      expect(failure).toMatchObject({ why: 'state' });
      expect(built.service.list().map(({ id, state }) => [id, state])).toEqual([
        ['old', 'failed'],
        ['new', 'pending'],
      ]);
      expect(built.sent).toEqual([]);
    });

    it('stays when it cannot be removed from the file', async () => {
      // Arrange
      const built = await office({ proposals: [old(), next()] });
      built.repository.failOn('remove', new StorageFailure('disk'));

      // Act
      const [, failure] = await built.service.skip('old');

      // Assert
      expect(failure).toBeInstanceOf(StorageFailure);
      expect(byId(built, 'old')?.state).toBe('failed');
    });
  });

  describe('loading drops a note that was replaced', () => {
    const note = (): ToolProposal => {
      const { plan: _plan, ...bare } = aProposal({
        id: 'note',
        createdAt: '2026-01-01T00:00:00.000Z',
      });
      return {
        ...bare,
        state: 'cannot-install',
        cannotInstall: { why: 'manager-missing', message: 'No manager.', ids: {} },
      };
    };

    it('drops a note that has a newer proposal of the same floor and tool, from the file too', async () => {
      // Arrange
      const built = await office({ proposals: [note(), aProposal({ id: 'newer' })] });

      // Act
      const [stored] = await built.repository.list();

      // Assert
      expect(built.service.list().map((each) => each.id)).toEqual(['newer']);
      expect(stored?.map((each) => each.id)).toEqual(['newer']);
    });

    it.each([
      ['on another floor', { floorId: 'floor-2' }],
      ['for another tool', { tool: 'git' }],
      ['made before it', { createdAt: '2025-01-01T00:00:00.000Z' }],
    ])('keeps the note beside a proposal %s', async (_name, overrides) => {
      // Arrange
      const proposals = [note(), aProposal({ id: 'other', ...overrides })];

      // Act
      const built = await office({ proposals });

      // Assert
      expect(built.service.list().map((each) => each.id)).toContain('note');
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

    it.each([
      [
        'what it leaves out, with why',
        [null, { ...aProposal({ id: 'bad' }), plan: { method: 'brew' } }, aProposal()],
        [[['not-a-proposal', 'unverified-plan']]],
      ],
      ['nothing when it leaves nothing out', [aProposal()], []],
    ])('tells the log %s', async (_name, entries, calls) => {
      // Arrange
      const built = await office();
      const log = mock<ProposalLog>({ dropped: vi.fn() });
      const service = newService(
        new EditedRepository(entries),
        built.installer,
        built.journal,
        built.events,
        log,
      );

      // Act
      await service.load();

      // Assert
      expect(vi.mocked(log.dropped).mock.calls).toEqual(calls);
    });

    it('fails to load when the proposals cannot be read', async () => {
      // Arrange
      const repository = new InMemoryRepository<ToolProposal>();
      repository.failOn('list', new StorageFailure('disk'));
      const built = await office();
      const service = newService(
        repository,
        built.installer,
        mock<TaskJournal>({ onClosed: () => undefined }),
        new RecordingEvents(),
      );

      // Act
      const [, failure] = await service.load();

      // Assert
      expect(failure).toBeInstanceOf(StorageFailure);
    });
  });

  describe('a floor’s list stays short', () => {
    const tasks = Array.from({ length: 6 }, (_, index) => aTask({ id: `cap-${index}` }));
    const names = (count: number) => Array.from({ length: count }, (_, index) => `tool-${index}`);

    it('refuses the eleventh pending proposal of a floor, joins one that waits, and counts only this floor’s', async () => {
      // Arrange
      const built = await office({ tasks: [...tasks, aTask({ id: 'other', floorId: 'floor-2' })] });
      for (const [index, name] of names(10).entries()) {
        await built.service.propose(`cap-${Math.floor(index / 2)}`, { tool: name, why: 'x' });
      }

      // Act
      const [, over] = await built.service.propose('cap-5', { tool: 'tool-10', why: 'x' });
      const [joined] = await built.service.propose('cap-5', { tool: 'tool-0', why: 'x' });
      const [elsewhere] = await built.service.propose('other', { tool: 'tool-10', why: 'x' });

      // Assert
      expect(over).toMatchObject({
        why: 'limit',
        message: `${MAX_PENDING_PER_FLOOR} tools already wait for the user on this floor. Carry on without tool-10.`,
      });
      expect({ joined: joined?.joined, elsewhere: elsewhere?.proposal.floorId }).toEqual({
        joined: true,
        elsewhere: 'floor-2',
      });
    });

    it('counts the tools that cannot be installed among the ones that wait', async () => {
      // Arrange
      const built = await office({ tasks });
      for (const [index, name] of names(MAX_PENDING_PER_FLOOR).entries()) {
        built.installer.answers.set(
          name,
          new ResolveFailure('manager-missing', 'No brew.', [], {}),
        );
        await built.service.propose(`cap-${Math.floor(index / 2)}`, { tool: name, why: 'x' });
      }

      // Act
      const [, over] = await built.service.propose('cap-5', { tool: 'tool-10', why: 'x' });

      // Assert
      expect(over).toMatchObject({ why: 'limit' });
    });

    it.each(['skip', 'decline'] as const)(
      'makes room again once the user clears a note that cannot be installed: %s',
      async (decision) => {
        // Arrange
        const built = await office({ tasks });
        for (const [index, name] of names(MAX_PENDING_PER_FLOOR).entries()) {
          built.installer.answers.set(
            name,
            new ResolveFailure('manager-missing', 'No brew.', [], {}),
          );
          await built.service.propose(`cap-${Math.floor(index / 2)}`, { tool: name, why: 'x' });
        }

        // Act
        const [, undecided] = await built.service[decision](built.service.list()[0]?.id ?? '');
        const [proposed] = await built.service.propose('cap-5', { tool: 'tool-10', why: 'x' });

        // Assert
        expect({ undecided, tool: proposed?.proposal.tool }).toEqual({
          undecided: undefined,
          tool: 'tool-10',
        });
      },
    );

    it('proposes again once the user decides one', async () => {
      // Arrange
      const built = await office({ tasks });
      for (const [index, name] of names(10).entries()) {
        await built.service.propose(`cap-${Math.floor(index / 2)}`, { tool: name, why: 'x' });
      }
      await built.service.skip(built.service.list()[0]?.id ?? '');

      // Act
      const [proposed, failure] = await built.service.propose('cap-5', {
        tool: 'tool-10',
        why: 'x',
      });

      // Assert
      expect({ failure, tool: proposed?.proposal.tool }).toEqual({
        failure: undefined,
        tool: 'tool-10',
      });
    });
  });

  describe('loading a file someone edited', () => {
    const good = aProposal();
    const cannotInstallWith = (cannotInstall: unknown) => ({
      ...good,
      id: 'x',
      state: 'cannot-install',
      plan: undefined,
      cannotInstall,
    });
    const loadedIds = async (...entries: unknown[]) => {
      const built = await office({ edited: [good, ...entries] });
      return built.service.list().map((proposal) => proposal.id);
    };

    it.each([
      ['null', null],
      ['a number', 7],
      ['a text', 'proposal'],
      ['an empty object', {}],
      ['an unknown state', { ...good, id: 'x', state: 'approvedd' }],
      ['no state', { ...good, id: 'x', state: undefined }],
      ['an id that is no text', { ...good, id: 5 }],
      ['no floor', { ...good, id: 'x', floorId: undefined }],
      ['a tool that is no name', { ...good, id: 'x', tool: '../etc/passwd' }],
      ['a tool that is no text', { ...good, id: 'x', tool: ['jq'] }],
      ['a brew id that is no id', { ...good, id: 'x', ids: { brew: 'a;b' } }],
      ['an id for a manager there is none of', { ...good, id: 'x', ids: { snap: 'jq' } }],
      ['ids that are no object', { ...good, id: 'x', ids: 'jq' }],
      [
        'an id other than the catalogue’s for a listed tool',
        { ...good, id: 'x', ids: { brew: 'jqq' } },
      ],
      ['a why that is too long', { ...good, id: 'x', why: 'w'.repeat(301) }],
      ['an instead that is too long', { ...good, id: 'x', instead: 'w'.repeat(201) }],
      ['an evidence that is too long', { ...good, id: 'x', evidence: 'w'.repeat(501) }],
      ['task ids that are no list', { ...good, id: 'x', taskIds: 'task-1' }],
      ['a date that is too long', { ...good, id: 'x', createdAt: 'd'.repeat(41) }],
      [
        'a cannot-install reason that is none',
        cannotInstallWith({ why: 'because', message: 'No.', ids: {} }),
      ],
      [
        'a cannot-install id that is no id',
        cannotInstallWith({ why: 'manager-missing', message: 'No.', ids: { apt: 'A B' } }),
      ],
    ])('skips a proposal with %s, and keeps the good ones', async (_name, entry) => {
      // Act
      const ids = await loadedIds(entry);

      // Assert
      expect(ids).toEqual(['tool-proposal-9']);
    });

    it.each([
      ['texts that are too long', { why: 'w'.repeat(301), evidence: 'e'.repeat(900) }],
      ['ids that are not the catalogue’s', { ids: { brew: 'jqq', apt: 'a b', snap: 'x' } }],
      ['no task ids and a broken plan', { taskIds: 'task-1', plan: { method: 'brew' } }],
      ['a date that is not one', { createdAt: 7 }],
      ['ids that are no object', { ids: 'jq' }],
    ])(
      'keeps a decline with %s as a bare decline, so the tool is still refused',
      async (_name, damage) => {
        // Arrange
        const declined = { ...aProposal({ id: 'no', state: 'declined' }), ...damage };
        const built = await office({ edited: [declined] });

        // Act
        const [, failure] = await built.service.propose('task-2', JQ);

        // Assert
        expect({ kept: built.service.list().map((p) => [p.id, p.state, p.tool]), failure }).toEqual(
          {
            kept: [['no', 'declined', 'jq']],
            failure: expect.objectContaining({ why: 'declined' }),
          },
        );
      },
    );

    it('keeps the shaped ids of a damaged decline, so its package is refused under another name', async () => {
      // Arrange
      const declined = {
        ...aProposal({ id: 'no', state: 'declined', tool: 'rg-x' }),
        ids: { apt: 'ripgrep', brew: 'a b' },
        why: 'w'.repeat(999),
      };
      const built = await office({ edited: [declined] });

      // Act
      const [, failure] = await built.service.propose('task-2', {
        tool: 'finder',
        why: 'x',
        packages: { apt: 'ripgrep' },
      });

      // Assert
      expect(failure).toMatchObject({ why: 'declined' });
    });

    it.each([
      ['a manager there is none of', { apt: 'ripgrep', snap: 'x' }],
      ['an id that is no text', { apt: 'ripgrep', brew: 7 }],
      ['an id that is no id', { apt: 'ripgrep', brew: 'a b' }],
    ])('keeps the apt id of a damaged decline whose ids hold %s', async (_name, ids) => {
      // Arrange
      const declined = {
        ...aProposal({ id: 'no', state: 'declined', tool: 'rg-x' }),
        ids,
        why: 'w'.repeat(999),
      };
      const built = await office({ edited: [declined] });

      // Act
      const [, failure] = await built.service.propose('task-2', {
        tool: 'finder',
        why: 'x',
        packages: { apt: 'ripgrep' },
      });

      // Assert
      expect(failure).toMatchObject({ why: 'declined' });
    });

    it('does not keep a damaged decline that is not a decline of a tool name', async () => {
      // Arrange
      const declined = {
        ...aProposal({ id: 'no', state: 'declined' }),
        tool: '../x',
        why: 'w'.repeat(999),
      };

      // Act
      const ids = await loadedIds(declined, { id: 'y', floorId: 'floor-1', state: 'declined' });

      // Assert
      expect(ids).toEqual(['tool-proposal-9']);
    });

    it('keeps the instead and the evidence of a proposal', async () => {
      // Arrange
      const full = aProposal({ id: 'full', instead: 'Use node.', evidence: 'Checked.' });

      // Act
      const built = await office({ edited: [full] });

      // Assert
      expect(built.service.list()).toEqual([full]);
    });

    it('skips a valid plan that sits on a proposal for another package', async () => {
      // Arrange
      const other = { ...aProposal({ id: 'other', tool: 'git' }), plan: good.plan };

      // Act
      const ids = await loadedIds(other);

      // Assert
      expect(ids).toEqual(['tool-proposal-9']);
    });

    it('skips a pending proposal whose plan is for another floor', async () => {
      // Arrange
      const moved = { ...aProposal({ id: 'moved' }), floorId: 'floor-2' };

      // Act
      const ids = await loadedIds(moved);

      // Assert
      expect(ids).toEqual(['tool-proposal-9']);
    });

    it('skips a pending proposal whose digest is the plain hash of its plan', async () => {
      // Arrange
      const { digest: _digest, ...install } = good.plan!;
      const sorted = Object.fromEntries(
        Object.entries(install).sort(([a], [b]) => a.localeCompare(b)),
      );
      const plain = createHash('sha256').update(JSON.stringify(sorted)).digest('hex');

      // Act
      const ids = await loadedIds({
        ...aProposal({ id: 'plain' }),
        plan: { ...install, digest: plain },
      });

      // Assert
      expect(ids).toEqual(['tool-proposal-9']);
    });

    it('keeps a tool that is only a name with the ids it names', async () => {
      // Arrange
      const named = aProposal({ id: 'named', tool: 'rg-x', ids: { brew: 'rg-pkg' } });

      // Act
      const built = await office({ edited: [named] });

      // Assert
      expect(built.service.list()).toEqual([named]);
    });

    it('leaves out keys it does not know', async () => {
      // Arrange
      const extra = {
        ...aProposal({ id: 'extra' }),
        command: 'delete everything',
        ids: { brew: undefined },
      };

      // Act
      const built = await office({ edited: [extra] });

      // Assert
      expect(built.service.list()).toEqual([aProposal({ id: 'extra' })]);
    });

    it.each([
      ['approved', 'expired', 'not-started'],
      ['installing', 'failed', 'office-stopped'],
    ] as const)(
      'ends a stored %s proposal as %s, keeps its plan and writes that back',
      async (state, ended, why) => {
        // Arrange
        const install = { approvedAt: TEST_NOW, approvedVersion: '1.7.1' };
        const repository = new InMemoryRepository<ToolProposal>([aProposal({ state, install })]);
        const built = await office();
        const service = newService(
          repository,
          built.installer,
          mock<TaskJournal>({ onClosed: () => undefined }),
          new RecordingEvents(),
        );

        // Act
        await service.load();
        const [listed] = service.list();
        const [again] = await service.approve(
          'tool-proposal-9',
          listed?.plan?.digest ?? '',
          listed?.install?.approvedAt,
        );

        // Assert
        expect(listed).toMatchObject({
          state: ended,
          updatedAt: TEST_NOW,
          install: { ...install, why },
        });
        expect({ plan: listed?.plan?.plan.packageId, again: again?.state }).toEqual({
          plan: 'jq',
          again: 'approved',
        });
      },
    );

    it('expires an approved proposal even when the file cannot be written, and a pending one stays pending', async () => {
      // Arrange
      const repository = new InMemoryRepository<ToolProposal>([
        aProposal({ id: 'a', state: 'approved' }),
        aProposal({ id: 'p' }),
      ]);
      repository.failOn('save', new StorageFailure('disk'));
      const built = await office();
      const service = newService(
        repository,
        built.installer,
        mock<TaskJournal>({ onClosed: () => undefined }),
        new RecordingEvents(),
      );

      // Act
      const [, failure] = await service.load();

      // Assert
      const states = service
        .list()
        .map((proposal) => proposal.state)
        .sort();
      expect({ failure, states }).toEqual({ failure: undefined, states: ['expired', 'pending'] });
    });

    it('lets the person dismiss an approval the office stopped before running', async () => {
      // Arrange
      const built = await office({ proposals: [aProposal({ state: 'approved' })] });

      // Act
      const [skipped, failure] = await built.service.skip('tool-proposal-9');

      // Assert
      expect({ state: skipped?.state, failure }).toEqual({ state: 'skipped', failure: undefined });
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

  describe('after an approval', () => {
    const messages = new ToolDecisionMessages();
    const record = { approvedAt: TEST_NOW, approvedVersion: '1.7.1' };
    const LATER = '2027-01-02T00:00:00.000Z';
    type Built = Awaited<ReturnType<typeof office>>;

    const approve = (built: Built, id: string) => {
      const shown = built.service.list().find((one) => one.id === id);
      return built.service.approve(id, shown?.plan?.digest ?? '', shown?.install?.approvedAt);
    };
    const found = (built: Built, id: string) => built.service.list().find((one) => one.id === id);
    const settledDown = async (built: Built) => {
      await built.service.allowAgain('no-floor', 'no-tool');
      await built.installs.idle();
    };
    /** The next install does not end until the test says how. */
    const held = (built: Built) => {
      let finish: (end: Result<InstallDone, InstallFailure>) => void = () => undefined;
      const end = new Promise<Result<InstallDone, InstallFailure>>((done) => {
        finish = done;
      });
      const install = vi.spyOn(built.installer, 'install').mockImplementationOnce(() => end);
      const started = () => vi.waitFor(() => expect(install).toHaveBeenCalled());
      return {
        started,
        finish: (how: Result<InstallDone, InstallFailure> = Ok(true)) => finish(how),
      };
    };
    const jq = (overrides: Partial<ToolProposal> = {}) =>
      aProposal({ id: 'jq', taskIds: ['task-1'], ...overrides });
    const git = () => aProposal({ id: 'git', tool: 'git', taskIds: ['task-2'] });

    it.each(['failed', 'cancelled', 'expired'] as const)(
      'lets the person dismiss a %s proposal, either way',
      async (state) => {
        // Arrange
        const built = await office({
          proposals: [
            jq({ state, install: record }),
            aProposal({ id: 'git', tool: 'git', state, install: record }),
          ],
        });

        // Act
        await built.service.skip('jq');
        await built.service.decline('git');

        // Assert
        expect([found(built, 'jq')?.state, found(built, 'git')?.state]).toEqual([
          'skipped',
          'declined',
        ]);
      },
    );

    it('does not approve again once a later proposal of the tool was installed', async () => {
      // Arrange
      const later = jq({ id: 'later', state: 'installed', install: record, createdAt: LATER });
      const built = await office({ proposals: [jq({ state: 'failed', install: record }), later] });

      // Act
      const [, failure] = await approve(built, 'jq');

      // Assert
      expect(failure).toMatchObject({ why: 'state' });
      expect(built.service.approveRefused(found(built, 'jq')!)).toBe('newer');
    });

    it('approves again when the installed proposal of the tool is the older one', async () => {
      // Arrange
      const earlier = jq({ id: 'earlier', state: 'installed', install: record });
      const failed = jq({ state: 'failed', install: record, createdAt: LATER });
      const built = await office({ proposals: [earlier, failed] });

      // Act
      const [, failure] = await approve(built, 'jq');

      // Assert
      expect(failure).toBeUndefined();
    });

    it('is not held back by a proposal of the tool waiting on another floor', async () => {
      // Arrange
      const elsewhere = jq({ id: 'elsewhere', floorId: 'floor-2', taskIds: ['task-3'] });
      const built = await office({
        proposals: [jq({ state: 'failed', install: record }), elsewhere],
      });

      // Act
      const [, failure] = await approve(built, 'jq');

      // Assert
      expect(failure).toBeUndefined();
    });

    it.each([
      ['installing', []],
      ['approved', [git()]],
    ])('does not approve again while a newer one is %s', async (state, before) => {
      // Arrange
      const newer = jq({ id: 'newer', createdAt: LATER });
      const built = await office({
        proposals: [...before, jq({ state: 'failed', install: record }), newer],
      });
      const first = held(built);
      for (const one of before) await approve(built, one.id);
      await approve(built, 'newer');
      await first.started();

      // Act
      const [, failure] = await approve(built, 'jq');

      // Assert
      expect(found(built, 'newer')?.state).toBe(state);
      expect(failure).toMatchObject({ why: 'state' });
      first.finish();
      await settledDown(built);
    });

    it('keeps a waiting approval when a task that is none of its own closes', async () => {
      // Arrange
      const built = await office({ proposals: [jq(), git()] });
      const first = held(built);
      await approve(built, 'jq');
      built.close('task-2');
      await approve(built, 'git');
      await first.started();

      // Act
      built.close('task-3');
      await built.service.allowAgain('no-floor', 'no-tool');

      // Assert
      expect(found(built, 'git')?.state).toBe('approved');
      first.finish();
      await settledDown(built);
    });

    it('expires a waiting approval when its last open task closes, a removed one not counting', async () => {
      // Arrange
      const shared = aProposal({ id: 'git', tool: 'git', taskIds: ['task-removed', 'task-2'] });
      const built = await office({ proposals: [jq(), shared] });
      const first = held(built);
      await approve(built, 'jq');
      await approve(built, 'git');
      await first.started();

      // Act
      built.close('task-2');
      await built.service.allowAgain('no-floor', 'no-tool');

      // Assert
      expect(found(built, 'git')).toMatchObject({
        state: 'expired',
        install: { why: 'task-closed' },
      });
      first.finish();
      await settledDown(built);
    });

    it('runs nothing for an approval whose time cannot be read', async () => {
      // Arrange
      const built = await office({ proposals: [jq(), git()] });
      const first = held(built);
      await approve(built, 'jq');
      await approve(built, 'git');
      await first.started();
      const waiting = found(built, 'git')!;
      built.service['proposals'].set('git', {
        ...waiting,
        install: { ...waiting.install!, approvedAt: 'soon' },
      });

      // Act
      first.finish();
      await settledDown(built);

      // Assert
      expect(found(built, 'git')).toMatchObject({
        state: 'expired',
        install: { why: 'approval-expired' },
      });
    });

    it('settles a run that throws as failed, and tells its tasks', async () => {
      // Arrange
      const built = await office({ proposals: [jq()] });
      vi.spyOn(built.installer, 'install').mockRejectedValueOnce(new Error('broken'));

      // Act
      await approve(built, 'jq');
      await settledDown(built);

      // Assert
      expect(found(built, 'jq')).toMatchObject({
        state: 'failed',
        install: { why: 'office-error' },
      });
      expect(built.sent).toEqual([{ taskId: 'task-1', text: messages.notInstalled('jq') }]);
    });

    it('tells the agent a restart is pending', async () => {
      // Arrange
      const built = await office({ proposals: [jq()] });
      built.installer.result = Ok('restart-pending');

      // Act
      await approve(built, 'jq');
      await settledDown(built);

      // Assert
      expect(built.sent.map(({ text }) => text)).toEqual([messages.installed('jq', '1.7.1', true)]);
      expect(built.sent[0]?.text).toContain('after the computer restarts');
    });

    it('marks an install it could not confirm, and tells the agent to check first', async () => {
      // Arrange
      const built = await office({ proposals: [jq()] });
      built.installer.record = Fail(new InstallFailure('unchecked'));

      // Act
      await approve(built, 'jq');
      await settledDown(built);

      // Assert
      expect(found(built, 'jq')).toMatchObject({
        state: 'installed',
        install: { unconfirmed: true },
      });
      expect(built.sent.map(({ text }) => text)).toEqual([messages.unconfirmed('jq')]);
    });

    it('marks a run past its limit while it holds the queue, and no longer once it ends', async () => {
      // Arrange
      const built = await office({ proposals: [jq()] });
      let end: (ran: Result<InstallDone, InstallFailure>) => void = () => undefined;
      const later = new Promise<Result<InstallDone, InstallFailure>>((done) => {
        end = done;
      });
      built.installer.result = Fail(new InstallFailure('still-running', '', later));
      await approve(built, 'jq');
      await vi.waitFor(() => expect(found(built, 'jq')?.install?.overdue).toBe(true));
      const meanwhile = found(built, 'jq')?.state;

      // Act
      end(Ok(true));
      await settledDown(built);

      // Assert
      expect(meanwhile).toBe('installing');
      expect(found(built, 'jq')?.state).toBe('installed');
      expect(found(built, 'jq')?.install).not.toHaveProperty('overdue');
    });

    it('marks nothing as past its limit when the floor closed meanwhile', async () => {
      // Arrange
      const built = await office({ proposals: [jq()] });
      const first = held(built);
      await approve(built, 'jq');
      await first.started();
      await built.service.removeFloor('floor-1');

      // Act
      first.finish(Fail(new InstallFailure('still-running', '', Promise.resolve(Ok(true)))));
      await settledDown(built);

      // Assert
      expect(built.service.list()).toEqual([]);
      expect(built.sent).toEqual([]);
    });

    it.each([
      ['you run the command', 'elevation', jq({ plan: aProposal({}, 'you-run-it').plan! })],
      ['the plan is another floor’s decline', 'declined', jq()],
    ])('says why approving is not offered when %s', async (_name, why, proposal) => {
      // Arrange
      const declined = aProposal({
        id: 'no',
        tool: 'other',
        ids: { brew: 'jq' },
        state: 'declined',
      });
      const others = why === 'declined' ? [declined] : [];
      const built = await office({ proposals: [proposal, ...others] });

      // Act
      const refused = built.service.approveRefused(found(built, 'jq')!);

      // Assert
      expect(refused).toBe(why);
    });

    it('says the system is why, where installing was not tried', async () => {
      // Arrange
      const built = await office({ proposals: [jq()] });
      built.finder.platform = 'linux';

      // Act
      const refused = built.service.approveRefused(found(built, 'jq')!);

      // Assert
      expect(refused).toBe('system');
    });

    it.each([
      ['approving is offered', jq()],
      ['the proposal is done', jq({ state: 'installed', install: record })],
      ['there is no plan', jq({ state: 'skipped', plan: undefined })],
    ])('gives no reason when %s', async (_name, proposal) => {
      // Arrange
      const built = await office({ proposals: [proposal] });

      // Act
      const refused = built.service.approveRefused(found(built, 'jq')!);

      // Assert
      expect(refused).toBeUndefined();
    });

    it.each(['declined', 'failed'] as const)(
      'keeps a %s proposal whose install record is damaged, without the record',
      async (state) => {
        // Arrange
        const entry = { ...jq({ state }), install: { approvedAt: 7 } };

        // Act
        const built = await office({ edited: [entry] });

        // Assert
        expect(found(built, 'jq')).toMatchObject({ state, why: 'To read the JSON.' });
        expect(found(built, 'jq')).not.toHaveProperty('install');
      },
    );
  });

  describe('a card that no longer shows where the proposal stands', () => {
    const first = { approvedAt: '2025-01-01T00:00:00.000Z', approvedVersion: '1.7.1' };

    it.each([
      ['an earlier approval', '2024-12-31T00:00:00.000Z'],
      ['no approval at all', undefined],
    ])('is not approved from one that shows %s', async (_name, shown) => {
      // Arrange
      const failed = aProposal({ id: 'jq', state: 'failed', install: first });
      const built = await office({ proposals: [failed] });

      // Act
      const [, refused] = await built.service.approve('jq', failed.plan!.digest, shown);
      await built.installs.idle();

      // Assert
      expect(refused).toMatchObject({ why: 'stale' });
      expect(built.installer.installed).toEqual([]);
      expect(built.service.list()[0]?.state).toBe('failed');
    });

    it('is approved from one that shows the last approval', async () => {
      // Arrange
      const failed = aProposal({ id: 'jq', state: 'failed', install: first });
      const built = await office({ proposals: [failed] });

      // Act
      const [approved] = await built.service.approve('jq', failed.plan!.digest, first.approvedAt);
      await built.installs.idle();

      // Assert
      expect(approved?.state).toBe('approved');
    });
  });

  describe('an approval the office could not run', () => {
    it('says nothing ran for one still queued when Cubo stopped', async () => {
      // Arrange
      const install = { approvedAt: TEST_NOW, approvedVersion: '1.7.1' };

      // Act
      const built = await office({ proposals: [aProposal({ state: 'approved', install })] });

      // Assert
      expect(built.service.list()[0]).toMatchObject({
        state: 'expired',
        install: { why: 'not-started' },
      });
    });

    it('logs the cause of a run that threw, with secrets hidden', async () => {
      // Arrange
      const failed = vi.fn();
      const log = mock<ProposalLog>({ dropped: () => undefined, failed });
      const built = await office({ proposals: [aProposal({ id: 'jq' })], log });
      const cause = new Error('spawn broke at /Users/ada/x with password=hunter2');
      vi.spyOn(built.installer, 'install').mockRejectedValueOnce(cause);

      // Act
      await built.service.approve('jq', built.service.list()[0]!.plan!.digest);
      await built.installs.idle();

      // Assert
      expect(failed).toHaveBeenCalledExactlyOnceWith(
        'jq',
        'Error: spawn broke at ~/x with password=[hidden]',
      );
    });

    it('still ends the approval when the cause of a run that threw cannot be told', async () => {
      // Arrange
      const built = await office({ proposals: [aProposal({ id: 'jq' })] });
      vi.spyOn(built.installer, 'install').mockRejectedValueOnce(new Error('broken'));
      vi.spyOn(built.installs, 'cause').mockRejectedValueOnce(new Error('no secrets'));

      // Act
      await built.service.approve('jq', built.service.list()[0]!.plan!.digest);
      await built.installs.idle();

      // Assert
      expect(built.service.list()[0]).toMatchObject({
        state: 'failed',
        install: { why: 'office-error' },
      });
    });

    it('marks nothing as past its limit once the run has ended', async () => {
      // Arrange
      const built = await office({ proposals: [aProposal({ id: 'jq' })] });
      let late: () => Promise<void> = async () => undefined;
      vi.spyOn(built.installs, 'run').mockImplementationOnce(async (_plan, overdue) => {
        late = overdue!;
        return { state: 'installed' };
      });
      await built.service.approve('jq', built.service.list()[0]!.plan!.digest);
      await built.installs.idle();

      // Act
      await late();

      // Assert
      expect(built.service.list()[0]?.state).toBe('installed');
      expect(built.service.list()[0]?.install).not.toHaveProperty('overdue');
    });
  });
});
