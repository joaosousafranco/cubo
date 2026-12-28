import { mock, Ok } from '@jsfsi-core/ts-crossplatform';
import {
  aDesign,
  aFloor,
  aHarness,
  anAgentType,
  anAnyHarnessAgentType,
  aStaffMember,
  aTask,
} from '../../../../test/builders';
import { InMemoryUsageStore } from '../../../../test/InMemoryUsageStore';
import { TestModels } from '../../../../test/TestModels';
import { testOffice } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import type { KeptScript } from '../../models/KeptScript';
import { DEFAULT_SETTINGS } from '../../models/OfficeSettings';
import type { Skill } from '../../models/Skill';
import { StorageFailure } from '../../models/StorageFailure';
import type { ToolProposal } from '../../models/ToolProposal';
import type { ConsoleBuild } from '../../ports/ConsoleBuild';
import { UsageLedger } from '../usage-ledger/UsageLedger';
import { OfficeQueries } from './OfficeQueries';

const models = new TestModels();

const withoutEnv = ({ env: _env, ...rest }: ReturnType<typeof aHarness>) => rest;

function queriesFor(
  office: ReturnType<typeof testOffice>,
  usage = false,
  buildId: string | undefined = undefined,
) {
  return new OfficeQueries(
    office.floorsService,
    office.staffService,
    office.agentTypesService,
    office.harnessesService,
    office.tasksService,
    office.settingsService,
    office.notices,
    office.terminals,
    office.browsers,
    office.chats,
    office.rules,
    office.acting,
    office.skills,
    office.skillSources,
    usage
      ? office.usage
      : new UsageLedger(
          new InMemoryUsageStore(),
          office.clock,
          office.events,
          models.usageEntries,
          models.usageReport,
        ),
    office.lead,
    office.connectors,
    office.playbookLibrary,
    office.notebook,
    office.apps,
    office.visitors,
    office.workshops,
    office.designs,
    models.playbookRules,
    models.appRules,
    models.designRules,
    office.scripts,
    office.tools,
    office.toolProposals,
    models.toolProposalViews,
    office.spec,
    office.specChanges,
    mock<ConsoleBuild>({ id: () => buildId }),
    office.eventSources,
    office.eventProposals,
    models.workshopRules,
  );
}

describe('OfficeQueries', () => {
  it('gathers the whole office into one snapshot', async () => {
    // Arrange
    const skill: Skill = {
      id: 'review',
      description: 'Reviews code',
      userInvocable: false,
      text: '---\nname: review\ndescription: Reviews code\n---\nRead the diff.',
      builtIn: false,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
      files: [{ path: 'checklist.md', text: '- tests' }],
      floors: ['floor-1'],
      registry: 'src-1',
    };
    const office = testOffice({ tasks: [aTask({ status: 'idle' })], skills: [skill] });
    await office.skills.load();
    await office.tasksService.recover();
    const [tab] = await office.terminals.start('floor-1', { kind: 'you' });
    await office.skillSources.add('git', 'https://example.com/team/skills.git', {
      name: 'Team',
      ref: 'v1',
    });

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    expect(snapshot).toEqual({
      floors: [aFloor()],
      staff: [aStaffMember()],
      agentTypes: [anAgentType()],
      harnesses: [{ ...withoutEnv(aHarness()), envNames: [] }],
      tasks: [aTask({ status: 'idle' })],
      settings: DEFAULT_SETTINGS,
      notices: [],
      terminals: [tab],
      browserTabs: [],
      floorChats: [],
      rules: office.rules.list(),
      acting: [],
      leadLog: [],
      notebook: [],
      spec: [],
      specChanges: [],
      scripts: [],
      tools: { tools: [] },
      toolProposals: [],
      apps: [],
      visitors: [],
      designs: [],
      connectors: [],
      eventSources: [],
      eventTriggerProposals: [],
      playbooks: [],
      agentTypeProposals: [],
      skillProposals: [],
      skills: [
        {
          id: 'review',
          description: 'Reviews code',
          userInvocable: false,
          builtIn: false,
          floors: ['floor-1'],
          files: [{ path: 'checklist.md', size: 7 }],
          registry: 'src-1',
        },
      ],
      skillSources: [
        {
          id: 'src-1',
          kind: 'git',
          url: 'https://example.com/team/skills.git',
          name: 'Team',
          ref: 'v1',
        },
      ],
    });
  });

  it('shows a skill on every floor, without files or a source, as it is', async () => {
    // Arrange
    const skill: Skill = {
      id: 'plain',
      description: 'Plain',
      userInvocable: true,
      text: '---\nname: plain\ndescription: Plain\n---\nDo it.',
      builtIn: true,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
      files: [],
    };
    const office = testOffice({ skills: [skill] });
    await office.skills.load();

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    expect(snapshot?.skills).toEqual([
      { id: 'plain', description: 'Plain', userInvocable: true, builtIn: true },
    ]);
  });

  it('shows what tasks proposed apart from the library, so no list carries it', async () => {
    // Arrange
    const proposal = { taskId: 'task-1', taskTitle: 'Grow', name: 'Rita' };
    const skill: Skill = {
      id: 'post',
      description: 'Posts',
      userInvocable: false,
      text: '---\nname: post\ndescription: Posts\n---\nDo it.',
      builtIn: false,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
      files: [{ path: 'a.sh', text: 'echo' }],
      proposal,
    };
    const writer = anAgentType({ id: 'writer', builtIn: false, harnessId: 'harness-1', proposal });
    const anyWriter = anAnyHarnessAgentType({ id: 'any-writer', builtIn: false, proposal });
    const office = testOffice({ agentTypes: [anAgentType(), writer, anyWriter], skills: [skill] });
    await office.skills.load();

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    expect(snapshot?.agentTypes.map((type) => type.id)).toEqual(['software-engineer']);
    expect(snapshot?.skills).toEqual([]);
    expect(snapshot?.agentTypeProposals).toEqual([
      { ...writer, harnessId: 'harness-1' },
      { ...anyWriter, harnessId: 'claude-code', anyHarness: true },
    ]);
    expect(snapshot?.skillProposals).toEqual([
      {
        id: 'post',
        description: 'Posts',
        userInvocable: false,
        text: skill.text,
        builtIn: false,
        files: [{ path: 'a.sh', size: 4 }],
        proposal,
      },
    ]);
  });

  it('shows today’s tokens on each person and floor that used any', async () => {
    // Arrange
    const office = testOffice({ floors: [aFloor(), aFloor({ id: 'floor-2' })] });
    office.usage.record({
      floorId: 'floor-1',
      subject: { kind: 'task', id: 'task-1', title: 'Fix it', staffId: 'staff-1' },
      tokens: { input: 1, output: 1, cachedRead: 0, cachedWrite: 0, total: 2 },
      warm: false,
    });

    // Act
    const [snapshot] = await queriesFor(office, true).snapshot();

    // Assert
    expect({
      floors: snapshot?.floors.map((floor) => floor.tokensToday),
      staff: snapshot?.staff[0]?.tokensToday,
    }).toEqual({
      floors: [2, undefined],
      staff: 2,
    });
  });

  it('names the console build it serves, and leaves the name out when it serves none', async () => {
    // Arrange
    const office = testOffice();

    // Act
    const [built] = await queriesFor(office, false, 'b1d5e7a0c3f92468').snapshot();
    const [unbuilt] = await queriesFor(office).snapshot();

    // Assert
    expect({ built: built?.buildId, unbuilt: unbuilt && 'buildId' in unbuilt }).toEqual({
      built: 'b1d5e7a0c3f92468',
      unbuilt: false,
    });
  });

  it('lists the workshops without their folder, and leaves them out when there are none', async () => {
    // Arrange
    const office = testOffice();
    const [before] = await queriesFor(office).snapshot();
    await office.workshops.start('skill', 'A lint skill', { floorId: 'floor-1' });

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    expect({ before: before && 'workshops' in before, workshops: snapshot?.workshops }).toEqual({
      before: false,
      workshops: [
        {
          id: 'workshop-1',
          kind: 'skill',
          title: 'A lint skill',
          startedAt: TEST_NOW,
          floorId: 'floor-1',
          working: true,
        },
      ],
    });
  });

  it.each([
    ['an allow rule', 'rule', '---\nkind: allow\nlimit-on: command\n---\nnpm test', true],
    ['its kind quoted', 'rule', '---\nkind: "allow"\nlimit-on: command\n---\nnpm test', true],
    ['its kind folded', 'rule', '---\nkind: >\n  allow\nlimit-on: command\n---\nnpm test', true],
    ['its key capitalised', 'rule', '---\nKind: allow\nlimit-on: command\n---\nnpm test', true],
    ['a limit', 'rule', '---\nkind: limit\nlimit-on: command\n---\nnpm test', false],
    ['nothing written yet', 'rule', undefined, false],
    ['a skill', 'skill', '---\nkind: allow\nlimit-on: command\n---\nnpm test', false],
  ] as const)(
    'says whether saving a workshop’s draft would cover a title: %s',
    async (_, kind, draft, covers) => {
      // Arrange
      const office = testOffice();
      vi.spyOn(office.workshops, 'list').mockReturnValue([
        {
          id: 'workshop-1',
          kind,
          title: 'A rule',
          folder: '/workshops/workshop-1',
          startedAt: TEST_NOW,
          working: false,
          ...(draft ? { draft } : {}),
        },
      ]);

      // Act
      const [snapshot] = await queriesFor(office).snapshot();

      // Assert
      expect(snapshot?.workshops?.[0]?.coversByTitle ?? false).toBe(covers);
    },
  );

  it('keeps what an “Always” rule holds of its request out of the snapshot', async () => {
    // Arrange
    const office = testOffice();
    await office.rules.add({ kind: 'exact', title: 'Allow: ls', text: 'Allow: ls', digest: 'd-1' });

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    const kept = snapshot!.rules.filter((rule) => rule.kind === 'exact');
    expect(kept).toEqual([expect.objectContaining({ title: 'Allow: ls' })]);
    expect(JSON.stringify(kept)).not.toContain('d-1');
  });

  it('shows the context of workshops and floor chats', async () => {
    // Arrange
    const office = testOffice();
    const usage = { type: 'usage', usage: { used: 160_000, size: 200_000 } } as const;
    const compaction = {
      type: 'compaction',
      record: { at: TEST_NOW, reason: 'between-turns', before: 160_000 },
    } as const;
    await office.workshops.start('skill', 'A lint skill');
    office.runtime.lastSession.emit(usage);
    office.runtime.lastSession.emit(compaction);
    await office.chats.start('floor-1', 'Ideas');
    office.runtime.lastSession.emit({ type: 'compacting', active: true });

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    expect({
      workshop: [snapshot?.workshops?.[0]?.usage, snapshot?.workshops?.[0]?.compactions],
      chat: snapshot?.floorChats[0]?.compacting,
    }).toEqual({ workshop: [usage.usage, [compaction.record]], chat: true });
  });

  it('lists the floor chats without their agent’s session', async () => {
    // Arrange
    const chat = {
      id: 'c1',
      floorId: 'floor-1',
      title: 'Ideas',
      startedAt: TEST_NOW,
      updatedAt: TEST_NOW,
    };
    const office = testOffice({ chats: [{ ...chat, sessionId: 'secret-session' }] });
    await office.chats.load();

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    expect(snapshot?.floorChats).toEqual([{ ...chat, working: false }]);
  });

  it('sends no time to leave for anyone: people leave when their last task closes', async () => {
    // Arrange
    const office = testOffice({
      staff: [
        aStaffMember(),
        aStaffMember({ id: 'busy' }),
        aStaffMember({ id: 'lost', floorId: 'gone' }),
      ],
      tasks: [aTask({ staffId: 'busy', status: 'idle' })],
    });
    await office.tasksService.recover();

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    expect(snapshot?.staff.map((member) => [member.id, 'releaseAt' in member])).toEqual([
      ['staff-1', false],
      ['busy', false],
      ['lost', false],
    ]);
  });

  it('shows the connections, whether each holds a sign-in, and fails when they cannot be read', async () => {
    // Arrange
    const office = testOffice();
    await office.connectors.add(
      {
        name: 'Tracker',
        kind: 'openapi',
        address: 'https://tracker.example.com/openapi.json',
        signIn: { kind: 'bearer' },
        writes: 'off',
      },
      'token',
    );
    const failing = testOffice();
    const failure = new StorageFailure(new Error('disk'));
    failing.connectorRecords.failOn('list', failure);

    // Act
    const [snapshot] = await queriesFor(office).snapshot();
    const [, error] = await queriesFor(failing).snapshot();

    // Assert
    expect({
      connectors: snapshot?.connectors.map(({ name, signedIn, operations }) => [
        name,
        signedIn,
        operations.length,
      ]),
      error,
    }).toEqual({ connectors: [['Tracker', true, 2]], error: failure });
  });

  it('shows the playbooks with how each did on the tasks that followed it', async () => {
    // Arrange
    const office = testOffice({
      tasks: [
        aTask({
          tokens: 500,
          playbook: {
            playbookId: 'quick',
            title: 'Quick',
            steps: [],
            step: 0,
            sentBack: 0,
            maxSendBacks: 1,
            state: 'done',
            done: [],
            touches: 0,
          },
        }),
      ],
    });
    await office.tasksService.recover();
    await office.playbookLibrary.add(
      '---\nname: quick\ndescription: Quick.\n---\n## Do\nWho: software-engineer\n',
    );

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    expect({
      playbooks: snapshot?.playbooks,
      notebook: snapshot?.notebook,
      apps: snapshot?.apps,
      visitors: snapshot?.visitors,
      designs: snapshot?.designs,
    }).toEqual({
      playbooks: [
        {
          id: 'quick',
          title: 'quick',
          description: 'Quick.',
          floors: 'any',
          sendBack: 2,
          steps: [
            {
              title: 'Do',
              who: { kind: 'agentType', agentTypeId: 'software-engineer' },
              instructions: '',
            },
          ],
          text: '---\nname: quick\ndescription: Quick.\n---\n## Do\nWho: software-engineer\n',
          builtIn: false,
          record: { runs: 1, done: 1, untouched: 1, medianTokens: 500 },
        },
      ],
      notebook: [],
      apps: [],
      visitors: [],
      designs: [],
    });
  });

  it('shows the mock-ups and decks without their pages', async () => {
    // Arrange
    const deck = aDesign({
      id: 'deck-1',
      kind: 'deck',
      options: [],
      slides: [
        { id: 'slide-1', title: 'Plan', html: '<h1>Plan</h1>', mockup: { designId: 'design-1' } },
      ],
    });
    const office = testOffice({ designs: [aDesign(), deck] });
    await office.designs.load();

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    expect(snapshot?.designs.map((design) => [design.options, design.slides])).toEqual([
      [
        [
          { id: 'a', label: 'One page', screens: [{ id: 's1', title: 'Cart' }] },
          {
            id: 'b',
            label: 'Steps',
            summary: 'A step per page.',
            screens: [
              { id: 's1', title: 'Cart' },
              { id: 's2', title: 'Pay' },
            ],
          },
        ],
        [],
      ],
      [[], [{ id: 'slide-1', title: 'Plan', mockup: { designId: 'design-1' } }]],
    ]);
  });

  it('shows the visitors last seen at each floor’s door', async () => {
    // Arrange
    const office = testOffice();
    office.runtime.listings['harness-1'] = Ok({
      sessions: [{ sessionId: 'outside-1' }],
      resumable: true,
    });
    await office.visitors.look('floor-1');

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    expect(snapshot?.visitors).toEqual([
      { sessionId: 'outside-1', floorId: 'floor-1', harnessId: 'harness-1', canMoveIn: true },
    ]);
  });

  it('shows the apps without their page, with the commands running now', async () => {
    // Arrange
    const office = testOffice();
    office.appFolders.write(
      '/apps/a',
      'APP.md',
      '---\nname: a\ndescription: A.\npage: p.html\n---\n## Go\nRun: make',
    );
    office.appFolders.write('/apps/a', 'p.html', '<p>hi</p>');
    const grants = { page: true, lead: false, tools: false, automations: false, commands: ['go'] };
    const [app] = await office.apps.install('floor-1', '/apps/a', grants);
    office.appCommands.hold();
    const running = office.apps.run(app!.id, 'go', 'you');
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Act
    const [snapshot] = await queriesFor(office).snapshot();
    office.appCommands.release();
    await running;

    // Assert
    expect(snapshot?.apps).toEqual([
      {
        id: app!.id,
        floorId: 'floor-1',
        folder: '/apps/a',
        name: 'a',
        title: 'a',
        description: 'A.',
        page: 'p.html',
        instructions: '',
        commands: [{ name: 'go', title: 'Go', run: 'make', state: false }],
        grants,
        runs: [],
        running: ['go'],
        installedAt: app!.installedAt,
        updatedAt: app!.updatedAt,
      },
    ]);
  });

  it('tells which floors an app hangs on, once it is hung on a wall', async () => {
    // Arrange
    const office = testOffice();
    office.appFolders.write(
      '/apps/w',
      'APP.md',
      '---\nname: w\ndescription: W.\n---\n## Go\nRun: make',
    );
    const grants = { page: false, lead: false, tools: false, automations: false, commands: ['go'] };
    const [app] = await office.apps.install('floor-1', '/apps/w', grants);
    const [before] = await queriesFor(office).snapshot();
    await office.apps.setOnWall(app!.id, 'floor-1', true);

    // Act
    const [hung] = await queriesFor(office).snapshot();
    await office.apps.setOnWall(app!.id, 'floor-1', false);
    const [down] = await queriesFor(office).snapshot();

    // Assert
    expect([before, hung, down].map((each) => each?.apps[0]?.wallFloors)).toEqual([
      undefined,
      ['floor-1'],
      undefined,
    ]);
  });

  it('sends no app state in the snapshot, however large, only a mark of it that changes with each print', async () => {
    // Arrange
    const office = testOffice();
    office.appFolders.write(
      '/apps/b',
      'APP.md',
      '---\nname: b\ndescription: B.\n---\n## Read\nRun: make\nState: yes',
    );
    const grants = {
      page: false,
      lead: false,
      tools: false,
      automations: false,
      commands: ['read'],
    };
    const [app] = await office.apps.install('floor-1', '/apps/b', grants);
    office.appCommands.prints(`board\n${'x'.repeat(1024 * 1024)}`);
    await office.apps.run(app!.id, 'read', 'you');

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    const [shown] = snapshot?.apps ?? [];
    expect({
      mark: shown?.stateMark,
      state: shown && 'state' in shown,
      size: JSON.stringify(snapshot?.apps).length < 10_000,
    }).toEqual({ mark: { at: TEST_NOW, line: 'board' }, state: false, size: true });
  });

  it('shows each floor’s notebook with what to point out about each entry', async () => {
    // Arrange
    const office = testOffice({
      notebook: [
        {
          id: 'old',
          floorId: 'floor-1',
          kind: 'link',
          text: 'Docs live in docs/.',
          paths: ['docs/index.md'],
          source: { kind: 'interview' },
          kept: true,
          uses: 0,
          createdAt: '2026-01-01T10:00:00.000Z',
          updatedAt: '2026-01-01T10:00:00.000Z',
        },
      ],
    });
    await office.notebook.load();

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    expect(snapshot?.notebook).toEqual([
      {
        id: 'old',
        floorId: 'floor-1',
        kind: 'link',
        text: 'Docs live in docs/.',
        paths: ['docs/index.md'],
        source: { kind: 'interview' },
        kept: true,
        uses: 0,
        createdAt: '2026-01-01T10:00:00.000Z',
        unused: true,
        broken: true,
      },
    ]);
  });

  it('shows every floor’s spec, the newest capability first', async () => {
    // Arrange
    const capability = (id: string, createdAt: string) => ({
      id,
      floorId: 'floor-1',
      name: id,
      description: '',
      requirements: [],
      kept: id === 'older',
      source: { kind: 'you' } as const,
      createdAt,
      updatedAt: createdAt,
    });
    const older = capability('older', '2026-01-01T10:00:00.000Z');
    const newer = capability('newer', '2026-02-01T10:00:00.000Z');
    const office = testOffice({ spec: [older, newer] });
    await office.spec.load();

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    expect(snapshot?.spec).toEqual([newer, older]);
  });

  it('shows every intended change by its task, with the deltas the spec moved past', async () => {
    // Arrange
    const requirement = {
      id: 'req-pay',
      title: 'Pay by card',
      statement: 'A buyer pays with a card.',
      scenarios: [],
    };
    const office = testOffice({
      spec: [
        {
          id: 'cap-checkout',
          floorId: 'floor-1',
          name: 'Checkout',
          description: '',
          requirements: [{ ...requirement, title: 'Pay' }],
          kept: true,
          source: { kind: 'you' },
          createdAt: TEST_NOW,
          updatedAt: TEST_NOW,
        },
      ],
      specChanges: [
        {
          id: 'task-1',
          floorId: 'floor-1',
          deltas: [
            {
              id: 'dlt-1',
              kind: 'remove',
              capabilityId: 'cap-checkout',
              requirementId: 'req-pay',
              why: 'Gone.',
              base: requirement,
            },
          ],
          marks: [],
          createdAt: TEST_NOW,
          updatedAt: TEST_NOW,
        },
      ],
    });
    await office.spec.load();
    await office.specChanges.load();

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    expect(snapshot?.specChanges).toEqual([
      {
        taskId: 'task-1',
        floorId: 'floor-1',
        deltas: [expect.objectContaining({ id: 'dlt-1' })],
        marks: [],
        outdated: ['dlt-1'],
        updatedAt: TEST_NOW,
      },
    ]);
  });

  it('shows which tools the computer has, by name and version only, once the office has looked', async () => {
    // Arrange
    const office = testOffice();
    const before = (await queriesFor(office).snapshot())[0]?.tools;
    office.toolFinder.presence = { node: 'found', jq: 'found' };
    office.toolVersions.versions = { node: '22.1.0' };
    await office.tools.check();

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    expect(before).toEqual({ tools: [] });
    expect(snapshot?.tools.checkedAt).toBe(TEST_NOW);
    expect(snapshot?.tools.tools.filter((tool) => tool.state === 'installed')).toEqual([
      { name: 'node', state: 'installed', version: '22.1.0' },
      { name: 'jq', state: 'installed' },
    ]);
    expect(JSON.stringify(snapshot?.tools)).not.toContain('/fake/bin');
  });

  it('shows the tool proposals as the card draws them, once the office has loaded them', async () => {
    // Arrange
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
      { floorId: 'floor-1', tool: 'jq', ids: {} },
    );
    const stored: ToolProposal = {
      id: 'tool-proposal-1',
      floorId: 'floor-1',
      tool: 'jq',
      ids: {},
      why: 'To read JSON.',
      taskIds: ['task-1'],
      state: 'pending',
      plan: sealed!,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
    };
    const office = testOffice({ toolProposals: [stored] });
    await office.toolProposals.load();

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    expect(snapshot?.toolProposals).toEqual([
      models.toolProposalViews.view({ ...stored, plan: sealed }, false, 'system'),
    ]);
    expect(JSON.stringify(snapshot?.toolProposals)).not.toContain('argv');
  });

  it('tells the console which failed proposal a newer one replaced', async () => {
    // Arrange
    const failed: ToolProposal = {
      id: 'old',
      floorId: 'floor-1',
      tool: 'jq',
      ids: {},
      why: 'To read JSON.',
      taskIds: ['task-1'],
      state: 'failed',
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: TEST_NOW,
    };
    const newer: ToolProposal = {
      ...failed,
      id: 'new',
      state: 'skipped',
      createdAt: '2025-01-02T00:00:00.000Z',
    };
    const office = testOffice({ toolProposals: [failed, newer] });
    await office.toolProposals.load();

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    expect(snapshot?.toolProposals.map(({ id, replaced }) => [id, replaced])).toEqual([
      ['old', true],
      ['new', undefined],
    ]);
  });

  it('tells the console that approving is offered, where installing is enabled', async () => {
    // Arrange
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
      { floorId: 'floor-1', tool: 'jq', ids: {} },
    );
    const stored: ToolProposal = {
      id: 'tool-proposal-1',
      floorId: 'floor-1',
      tool: 'jq',
      ids: {},
      why: 'To read JSON.',
      taskIds: ['task-1'],
      state: 'pending',
      plan: sealed!,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
    };
    const office = testOffice({ toolProposals: [stored] });
    office.toolFinder.platform = 'darwin';
    await office.toolProposals.load();

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    expect(snapshot?.toolProposals[0]?.approveOffered).toBe(true);
  });

  it('shows the kept scripts with their path and the proposals without their text', async () => {
    // Arrange
    const script: KeptScript = {
      id: 'kept',
      floorId: 'floor-1',
      scope: 'floor',
      name: 'db-report',
      file: 'db-report.mjs',
      description: 'Counts.',
      usage: 'node {path}',
      source: { kind: 'you' },
      kept: true,
      createdAt: '2026-01-01T10:00:00.000Z',
      updatedAt: '2026-01-01T10:00:00.000Z',
    };
    const office = testOffice({
      scripts: [
        script,
        {
          ...script,
          id: 'proposal',
          kept: false,
          text: 'echo 1',
          stagedPath: '.cubo/scripts/db-report.mjs',
          taskId: 'task-1',
          createdAt: TEST_NOW,
        },
      ],
    });
    await office.scripts.load();

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    expect(snapshot?.scripts).toEqual([
      { ...script, path: '/data/floors/floor-1/scripts/db-report.mjs', missing: true },
      {
        ...script,
        id: 'proposal',
        kept: false,
        missing: false,
        createdAt: TEST_NOW,
      },
    ]);
  });

  it('shows a harness’s environment by its variables’ names only, never their values', async () => {
    // Arrange
    const office = testOffice({
      harnesses: [aHarness({ env: { API_KEY: 'sk-secret-value', BASE_URL: 'http://gateway' } })],
    });

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    expect({
      envNames: snapshot?.harnesses[0]?.envNames,
      leaks: JSON.stringify(snapshot).includes('sk-secret-value'),
      hasEnv: snapshot?.harnesses[0] !== undefined && 'env' in snapshot.harnesses[0],
    }).toEqual({ envNames: ['API_KEY', 'BASE_URL'], leaks: false, hasEnv: false });
  });

  it('shows a type on any harness on the office’s harness, and says it runs on any', async () => {
    // Arrange
    const office = testOffice({
      agentTypes: [anAgentType(), anAnyHarnessAgentType({ id: 'analyst' })],
    });

    // Act
    const [snapshot] = await queriesFor(office).snapshot();

    // Assert
    expect(
      snapshot?.agentTypes.map(({ id, harnessId, anyHarness }) => ({ id, harnessId, anyHarness })),
    ).toEqual([
      { id: 'software-engineer', harnessId: 'harness-1', anyHarness: undefined },
      { id: 'analyst', harnessId: DEFAULT_SETTINGS.officeHarnessId, anyHarness: true },
    ]);
  });

  it('shows the event sources, and fails when they cannot be read', async () => {
    // Arrange
    const office = testOffice();
    await office.eventSourceRecords.save({
      id: 'source-1',
      connectorId: 'connector-1',
      name: 'Tracker',
      createdAt: TEST_NOW,
    });
    const failing = testOffice();
    const failure = new StorageFailure(new Error('disk'));
    failing.eventSourceRecords.failOn('list', failure);

    // Act
    const [snapshot] = await queriesFor(office).snapshot();
    const [, error] = await queriesFor(failing).snapshot();

    // Assert
    expect({ sources: snapshot?.eventSources, error }).toEqual({
      sources: [
        {
          id: 'source-1',
          connectorId: 'connector-1',
          name: 'Tracker',
          createdAt: TEST_NOW,
          today: { accepted: 0, refused: 0 },
        },
      ],
      error: failure,
    });
  });

  it.each(['floors', 'staff', 'agentTypes', 'harnesses', 'eventProposalRecords'] as const)(
    'fails when the %s cannot be read',
    async (store) => {
      // Arrange
      const office = testOffice();
      const failure = new StorageFailure(new Error('disk'));
      office[store].failOn('list', failure);

      // Act
      const [, error] = await queriesFor(office).snapshot();

      // Assert
      expect(error).toEqual(failure);
    },
  );
});
    it('says rules written as sentences are in force only when the office checks them', async () => {
      // Arrange
      const office = testOffice();
      const before = await queriesFor(office).snapshot();
      vi.spyOn(office.rules, 'checksSentences').mockReturnValue(true);

      // Act
      const [snapshot] = await queriesFor(office).snapshot();

      // Assert
      expect([before[0]?.sentenceRules, snapshot?.sentenceRules]).toEqual([undefined, true]);
    });

