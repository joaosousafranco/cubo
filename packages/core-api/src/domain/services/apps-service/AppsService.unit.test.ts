import { MAX_APP_RUNS } from '@cubo/contract/kernel/Apps';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

import { aFloor, anAgentType, aStaffMember } from '../../../../test/builders';
import { answerOracle, flush, testOffice } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import { AppFolderFailure } from '../../models/AppFolderFailure';
import { AppNotFoundFailure } from '../../models/AppNotFoundFailure';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { InvalidAppFailure } from '../../models/InvalidAppFailure';
import { StorageFailure } from '../../models/StorageFailure';
import { APP_COMMAND_TIMEOUT_MS } from './AppsService';

const FOLDER = '/apps/notes';

const APP_MD = [
  '---',
  'name: release-notes',
  'title: Release notes',
  'description: Collects merged work into the next release notes.',
  'page: page.html',
  'lead: writer',
  '---',
  'Write for the people who use the product.',
  '## Refresh',
  'Run: npm run notes',
  'State: yes',
  '## Publish',
  'Run: npm run publish',
].join('\n');

const ALL = {
  page: true,
  lead: true,
  tools: true,
  automations: true,
  commands: ['refresh', 'publish'],
};
const NONE = { page: false, lead: false, tools: false, automations: false, commands: [] };

function office() {
  const made = testOffice({
    floors: [aFloor(), aFloor({ id: 'floor-2', name: 'web', path: '/work/web' })],
    agentTypes: [
      anAgentType(),
      anAgentType({ id: 'writer', title: 'Writer' }),
      anAgentType({ id: 'tmp', temporary: true }),
      anAgentType({ id: 'floor-director', hidden: true }),
      anAgentType({ id: 'drafted', proposal: { taskId: 'task-9', taskTitle: 'Build a team' } }),
    ],
    staff: [
      aStaffMember(),
      aStaffMember({ id: 'staff-2', name: 'Wendy', agentTypeId: 'writer' }),
      aStaffMember({ id: 'staff-3', floorId: 'floor-2', name: 'Ana' }),
      aStaffMember({ id: 'staff-4', floorId: 'floor-2', name: 'Bea', agentTypeId: 'writer' }),
    ],
  });
  made.appFolders.write(FOLDER, 'APP.md', APP_MD);
  made.appFolders.write(FOLDER, 'page.html', '<h1>Notes</h1>');
  return made;
}

async function installed(grants = ALL) {
  const made = office();
  const [app] = await made.apps.install('floor-1', FOLDER, grants);
  return { ...made, appId: app!.id };
}

describe('AppsService and the limits', () => {
  const REFUSED =
    'The office refused this, not the user: the limit “No publishing” stops it. Do not try to get around it.';

  async function limited(scope: { readonly agentTypeId?: string } = {}) {
    const made = await installed();
    await made.rules.add({
      kind: 'limit',
      limitOn: 'command',
      title: 'No publishing',
      text: 'run publish',
      ...scope,
    });
    return made;
  }

  describe('happy path', () => {
    it('runs a command no limit denies, and any command the person runs, as before', async () => {
      // Arrange
      const { apps, appCommands, appId } = await limited();
      appCommands.prints('notes', 'published');

      // Act
      const [tool] = await apps.run(appId, 'refresh', 'tool');
      const [person] = await apps.run(appId, 'publish', 'you');

      // Assert
      expect({
        outputs: [tool?.output, person?.output],
        commands: appCommands.calls.map((call) => call.command),
      }).toEqual({
        outputs: ['notes', 'published'],
        commands: ['npm run notes', 'npm run publish'],
      });
    });
  });

  describe('error handling', () => {
    it('starts nothing for a person’s tool or an automation when a limit denies the line, and records why', async () => {
      // Arrange
      const { apps, appCommands, appId } = await limited();

      // Act
      const [tool] = await apps.run(appId, 'publish', 'tool', 'floor-1', 'card-7');
      const [step] = await apps.step(appId, 'publish', 'floor-1');

      // Assert
      expect({
        tool: { ok: tool?.ok, output: tool?.output },
        step,
        calls: appCommands.calls,
        runs: apps.list()[0]?.runs.map((run) => [run.by, run.ok, run.output]),
        running: apps.runningOf(appId),
      }).toEqual({
        tool: { ok: false, output: REFUSED },
        step: `The command did not succeed:\n${REFUSED}`,
        calls: [],
        runs: [
          ['tool', false, REFUSED],
          ['automation', false, REFUSED],
        ],
        running: [],
      });
    });

    it('reads a limit of one agent type for that type alone', async () => {
      // Arrange
      const { apps, appCommands, appId } = await limited({ agentTypeId: 'writer' });
      appCommands.prints('published');

      // Act
      const [writer] = await apps.run(appId, 'publish', 'tool', 'floor-1', undefined, 'writer');
      const [step] = await apps.step(appId, 'publish', 'floor-1', undefined, 'writer');
      const [other] = await apps.run(appId, 'publish', 'tool', 'floor-1', undefined, 'engineer');

      // Assert
      expect({ ok: [writer?.ok, other?.ok], step, calls: appCommands.calls.length }).toEqual({
        ok: [false, true],
        step: `The command did not succeed:\n${REFUSED}`,
        calls: 1,
      });
    });
  });
});

describe('AppsService and a run the app’s page asks for', () => {
  const REFUSED =
    'The office refused this, not the user: the limit “No publishing” stops it. Do not try to get around it.';
  const later = (ms: number) => new Date(Date.parse(TEST_NOW) + ms).toISOString();
  const noPublishing = {
    kind: 'limit',
    limitOn: 'command',
    title: 'No publishing',
    text: 'run publish',
  } as const;

  async function limited() {
    const made = await installed();
    await made.rules.add(noPublishing);
    const lift = () => {
      for (const rule of made.rules.list().filter((each) => each.title === 'No publishing'))
        made.rules.remove(rule.id);
    };
    const ask = () => made.apps.run(made.appId, 'publish', 'page', 'floor-1');
    return { ...made, ask, lift };
  }

  describe('happy path', () => {
    it('runs a command no limit denies, even with people’s tools and automations off', async () => {
      // Arrange
      const grants = { ...ALL, tools: false, automations: false };
      const { apps, appCommands, appId } = await installed(grants);
      appCommands.prints('notes');

      // Act
      const [run] = await apps.run(appId, 'refresh', 'page');

      // Assert
      expect(run).toEqual({
        command: 'refresh',
        at: TEST_NOW,
        by: 'page',
        ok: true,
        output: 'notes',
      });
    });
  });

  describe('error handling', () => {
    it('starts nothing when a limit denies the line, and says which limit refused it', async () => {
      // Arrange
      const { apps, appCommands, appId, ask } = await limited();

      // Act
      const [run] = await ask();

      // Assert
      expect({ run, calls: appCommands.calls, running: apps.runningOf(appId) }).toEqual({
        run: {
          command: 'publish',
          at: TEST_NOW,
          by: 'page',
          ok: false,
          output: REFUSED,
          refused: { kind: 'limit', limit: 'No publishing' },
        },
        calls: [],
        running: [],
      });
    });

    it('says the office’s own address refused it', async () => {
      // Arrange
      const made = office();
      made.addresses.listening([4517], ['127.0.0.1']);
      const line = 'node ping.js http://127.0.0.1:4517/api/snapshot';
      made.appFolders.write(FOLDER, 'APP.md', APP_MD.replace('npm run publish', line));
      const [app] = await made.apps.install('floor-1', FOLDER, ALL);

      // Act
      const [run] = await made.apps.run(app!.id, 'publish', 'page');

      // Assert
      expect([run?.refused, made.appCommands.calls]).toEqual([{ kind: 'officeAddress' }, []]);
    });

    it('drops a repeat while the same refusal is still kept, however long ago: nothing recorded or announced', async () => {
      // Arrange
      const { apps, clock, events, ask } = await limited();
      const [first] = await ask();
      const announced = events.events.length;
      clock.set(later(24 * 60 * 60_000));

      // Act
      const [repeat] = await ask();

      // Assert
      expect({
        repeat,
        recorded: apps.list()[0]?.runs.length,
        announced: events.events.length - announced,
      }).toEqual({ repeat: first, recorded: 1, announced: 0 });
    });

    it('records it once when the page asks twice at once', async () => {
      // Arrange
      const { apps, ask } = await limited();

      // Act
      await Promise.all([ask(), ask()]);

      // Assert
      expect(apps.list()[0]?.runs.length).toBe(1);
    });

    it('records it again once the runs since pushed it out of those kept', async () => {
      // Arrange
      const { apps, appCommands, appId, ask } = await limited();
      await ask();
      for (let run = 0; run < MAX_APP_RUNS; run += 1) {
        appCommands.prints('mine');
        await apps.run(appId, 'refresh', 'you', 'floor-1');
      }

      // Act
      await ask();

      // Assert
      expect(apps.list()[0]?.runs.at(-1)?.command).toBe('publish');
    });

    it('records it again when the command’s line changed', async () => {
      // Arrange
      const { apps, appFolders, appId, ask } = await limited();
      await ask();
      appFolders.write(
        FOLDER,
        'APP.md',
        APP_MD.replace('npm run publish', 'npm run publish --tag'),
      );
      await apps.reinstall(appId);
      await apps.grant(appId, ALL);

      // Act
      await ask();

      // Assert
      expect(apps.list()[0]?.runs.length).toBe(2);
    });

    it('records it again for another floor the page is used on', async () => {
      // Arrange
      const { apps, appId, ask } = await limited();
      await apps.setGlobal(appId, true);
      await ask();

      // Act
      await apps.run(appId, 'publish', 'page', 'floor-2');

      // Assert
      expect(apps.list()[0]?.runs.length).toBe(2);
    });

    it.each(['tool', 'automation'] as const)(
      'never drops a refused %s run, nor takes it for the page’s',
      async (by) => {
        // Arrange
        const { apps, appId, ask } = await limited();

        // Act
        await apps.run(appId, 'publish', by, 'floor-1');
        await apps.run(appId, 'publish', by, 'floor-1');
        await ask();

        // Assert
        expect(apps.list()[0]?.runs.map((run) => run.by)).toEqual([by, by, 'page']);
      },
    );

    it('records it again when another limit is the one that refuses now', async () => {
      // Arrange
      const { rules, ask, lift } = await limited();
      await ask();
      lift();
      await rules.add({ ...noPublishing, title: 'Nothing out' });

      // Act
      const [again] = await ask();

      // Assert
      expect(again?.refused).toEqual({ kind: 'limit', limit: 'Nothing out' });
    });

    it('never drops the person’s own run, and runs at once when the limit is gone', async () => {
      // Arrange
      const { apps, appCommands, appId, ask, lift } = await limited();
      await ask();
      appCommands.prints('mine', 'published');
      const [mine] = await apps.run(appId, 'publish', 'you', 'floor-1');
      lift();

      // Act
      const [asked] = await ask();

      // Assert
      expect([mine?.output, asked?.output]).toEqual(['mine', 'published']);
    });
  });
});

describe('AppsService and the office’s own address', () => {
  const REFUSED = "The office's own console is not open to agents.";
  const LINE = 'curl http://127.0.0.1:4517/api/snapshot';

  async function naming() {
    const made = office();
    made.addresses.listening([4517], ['127.0.0.1']);
    made.appFolders.write(FOLDER, 'APP.md', APP_MD.replace('npm run publish', LINE));
    const [app] = await made.apps.install('floor-1', FOLDER, ALL);
    return { ...made, appId: app!.id };
  }

  describe('happy path', () => {
    it('runs a command that names it when the person starts it', async () => {
      // Arrange
      const { apps, appCommands, appId } = await naming();
      appCommands.prints('snapshot');

      // Act
      const [person] = await apps.run(appId, 'publish', 'you');

      // Assert
      expect({
        output: person?.output,
        calls: appCommands.calls.map((call) => call.command),
      }).toEqual({ output: 'snapshot', calls: [LINE] });
    });
  });

  describe('error handling', () => {
    it('starts nothing for a person’s tool or an automation, and records why', async () => {
      // Arrange
      const { apps, appCommands, appId } = await naming();

      // Act
      const [tool] = await apps.run(appId, 'publish', 'tool');
      const [step] = await apps.step(appId, 'publish', 'floor-1');

      // Assert
      expect({
        tool: { ok: tool?.ok, output: tool?.output },
        step,
        calls: appCommands.calls,
        running: apps.runningOf(appId),
      }).toEqual({
        tool: { ok: false, output: REFUSED },
        step: `The command did not succeed:\n${REFUSED}`,
        calls: [],
        running: [],
      });
    });
  });
});

describe('AppsService', () => {
  it('shows what a folder offers before it is installed', async () => {
    // Arrange
    const { apps } = office();

    // Act
    const [read] = await apps.inspect(FOLDER);

    // Assert
    expect(read).toEqual(
      expect.objectContaining({
        name: 'release-notes',
        page: 'page.html',
        lead: 'writer',
        pageHtml: '<h1>Notes</h1>',
      }),
    );
  });

  it('installs an app on a floor with what the user switched on, and loads it again', async () => {
    // Arrange
    const { apps, appRecords, events } = office();

    // Act
    const [app] = await apps.install('floor-1', FOLDER, {
      ...ALL,
      tools: false,
      commands: ['refresh'],
    });
    const again = testOffice({ apps: [...(await appRecords.list())[0]!] });
    await again.apps.load();

    // Assert
    expect({
      app,
      listed: again.apps.list().map((each) => each.id),
      told: events.events.some((event) => event.type === 'office.changed'),
    }).toEqual({
      app: expect.objectContaining({
        id: 'app-1',
        floorId: 'floor-1',
        folder: FOLDER,
        pageHtml: '<h1>Notes</h1>',
        grants: { page: true, lead: true, tools: false, automations: true, commands: ['refresh'] },
        runs: [],
        installedAt: TEST_NOW,
      }),
      listed: ['app-1'],
      told: true,
    });
  });

  it('refuses a floor that is gone, a folder without an app, a bad APP.md, a missing page and a name taken', async () => {
    // Arrange
    const { apps, appFolders } = await installed();
    appFolders.write('/apps/bad', 'APP.md', 'no frontmatter');
    appFolders.write(
      '/apps/nopage',
      'APP.md',
      APP_MD.replace('name: release-notes', 'name: other'),
    );

    // Act
    const failures = [
      (await apps.install('gone', FOLDER, ALL))[1],
      (await apps.install('floor-1', '/apps/none', ALL))[1],
      (await apps.install('floor-1', '/apps/bad', ALL))[1],
      (await apps.install('floor-1', '/apps/nopage', ALL))[1],
      (await apps.install('floor-1', FOLDER, ALL))[1],
    ];

    // Assert
    expect(failures).toEqual([
      new FloorNotFoundFailure('gone'),
      new AppFolderFailure('There is no APP.md in /apps/none.'),
      new InvalidAppFailure(expect.stringContaining('starts with frontmatter')),
      new AppFolderFailure('There is no page.html in /apps/nopage.'),
      new InvalidAppFailure('orders-api already has an app called release-notes.'),
    ]);
  });

  it('does not offer a temporary type as a lead, and says when it cannot read the floors or the types', async () => {
    // Arrange
    const { apps, appFolders, floors, agentTypes } = office();
    appFolders.write('/apps/tmp', 'APP.md', APP_MD.replace('lead: writer', 'lead: tmp'));
    const broken = new StorageFailure('disk');

    // Act
    appFolders.write(
      '/apps/hidden',
      'APP.md',
      APP_MD.replace('lead: writer', 'lead: floor-director'),
    );
    appFolders.write('/apps/drafted', 'APP.md', APP_MD.replace('lead: writer', 'lead: drafted'));
    const temporary = (await apps.inspect('/apps/tmp'))[1];
    const hidden = (await apps.inspect('/apps/hidden'))[1];
    const proposed = (await apps.inspect('/apps/drafted'))[1];
    vi.spyOn(floors, 'get').mockResolvedValueOnce(Fail(broken));
    const floor = (await apps.install('floor-1', FOLDER, ALL))[1];
    vi.spyOn(agentTypes, 'list').mockResolvedValueOnce(Fail(broken));
    const types = (await apps.inspect(FOLDER))[1];

    // Assert
    expect([temporary, hidden, proposed, floor, types]).toEqual([
      new InvalidAppFailure('Its lead "tmp" is not an agent type of the office.'),
      new InvalidAppFailure('Its lead "floor-director" is not an agent type of the office.'),
      new InvalidAppFailure('Its lead "drafted" is not an agent type of the office.'),
      broken,
      broken,
    ]);
  });

  it('installs again from the folder: a changed or new command starts off, the state stays', async () => {
    // Arrange
    const { apps, appFolders, appCommands, appId } = await installed();
    appCommands.prints('v1');
    await apps.run(appId, 'refresh', 'you');
    appFolders.write(
      FOLDER,
      'APP.md',
      APP_MD.replace('npm run publish', 'npm run publish -- --all')
        .replace('page: page.html\n', '')
        .replace('lead: writer\n', '')
        .concat('\n## Lint\nRun: npm run lint'),
    );

    // Act
    const [app] = await apps.reinstall(appId);

    // Assert
    expect(app).toEqual(
      expect.objectContaining({
        id: appId,
        state: 'v1',
        stateAt: TEST_NOW,
        grants: { page: false, lead: false, tools: true, automations: true, commands: ['refresh'] },
      }),
    );
    expect(app).not.toHaveProperty('pageHtml');
    expect(app).not.toHaveProperty('lead');
  });

  it('refuses to install again an app that is gone, whose folder is gone, or whose name changed', async () => {
    // Arrange
    const { apps, appFolders, appId } = await installed({ ...NONE });
    const unread = new AppFolderFailure('There is no APP.md in /apps/notes.');

    // Act
    const same = (await apps.reinstall(appId))[0];
    const gone = (await apps.reinstall('nope'))[1];
    appFolders.write(FOLDER, 'APP.md', APP_MD.replace('name: release-notes', 'name: renamed'));
    const renamed = (await apps.reinstall(appId))[1];
    appFolders.files.clear();
    const missing = (await apps.reinstall(appId))[1];

    // Assert
    expect(same).not.toHaveProperty('state');
    expect([gone, renamed, missing]).toEqual([
      new AppNotFoundFailure('nope'),
      new InvalidAppFailure(
        "Keep the app's name release-notes; install it as a new app for another name.",
      ),
      unread,
    ]);
  });

  it('lists the apps by title', async () => {
    // Arrange
    const { apps, appFolders } = await installed();
    appFolders.write(
      '/apps/board',
      'APP.md',
      '---\nname: board\ntitle: Board\ndescription: A board.\n---\n## Go\nRun: make',
    );

    // Act
    await apps.install('floor-1', '/apps/board', ALL);

    // Assert
    expect(apps.list().map((app) => app.title)).toEqual(['Board', 'Release notes']);
  });

  it('changes what an app may do, and removes it', async () => {
    // Arrange
    const { apps, appRecords, appId } = await installed();

    // Act
    const [changed] = await apps.grant(appId, {
      ...NONE,
      page: true,
      commands: ['publish', 'nope'],
    });
    const [, removed] = await apps.remove(appId);

    // Assert
    expect({
      grants: changed?.grants,
      removed,
      left: apps.list(),
      stored: (await appRecords.list())[0],
      again: [(await apps.grant(appId, ALL))[1], (await apps.remove(appId))[1]],
    }).toEqual({
      grants: { page: true, lead: false, tools: false, automations: false, commands: ['publish'] },
      removed: undefined,
      left: [],
      stored: [],
      again: [new AppNotFoundFailure(appId), new AppNotFoundFailure(appId)],
    });
  });

  it('says when it cannot save or remove', async () => {
    // Arrange
    const { apps, appRecords, appId } = await installed();
    const broken = new StorageFailure('disk');

    // Act
    vi.spyOn(appRecords, 'save').mockResolvedValueOnce(Fail(broken));
    const saved = (await apps.grant(appId, ALL))[1];
    vi.spyOn(appRecords, 'remove').mockResolvedValueOnce(Fail(broken));
    const removed = (await apps.remove(appId))[1];
    vi.spyOn(appRecords, 'list').mockResolvedValueOnce(Fail(broken));
    const loaded = (await apps.load())[1];

    // Assert
    expect([saved, removed, loaded, apps.list().length]).toEqual([broken, broken, broken, 1]);
  });

  it('shows its page only when the user lets it', async () => {
    // Arrange
    const { apps, appId } = await installed();

    // Act
    const shown = apps.page(appId)[0];
    await apps.grant(appId, NONE);
    const hidden = apps.page(appId)[1];

    // Assert
    expect([shown, hidden, apps.page('nope')[1]]).toEqual([
      '<h1>Notes</h1>',
      new InvalidAppFailure('Release notes may not show its page.'),
      new AppNotFoundFailure('nope'),
    ]);
  });

  it('runs a command in the floor’s folder with no model, keeping its run and, for a state command, its state', async () => {
    // Arrange
    const { apps, appCommands, appId } = await installed();
    appCommands.prints('3 changes', 'published');
    appCommands.hold();

    // Act
    const running = apps.run(appId, 'refresh', 'you');
    await flush();
    const during = apps.runningOf(appId);
    appCommands.release();
    const [run] = await running;
    await apps.run(appId, 'publish', 'tool');
    await apps.run(appId, 'refresh', 'automation');
    const app = apps.list()[0]!;

    // Assert
    expect({
      during,
      run,
      calls: appCommands.calls,
      state: app.state,
      runs: app.runs,
      after: apps.runningOf(appId),
    }).toEqual({
      during: ['refresh'],
      run: { command: 'refresh', at: TEST_NOW, by: 'you', ok: true, output: '3 changes' },
      calls: [
        { command: 'npm run notes', cwd: '/work/orders-api', timeoutMs: APP_COMMAND_TIMEOUT_MS },
        { command: 'npm run publish', cwd: '/work/orders-api', timeoutMs: APP_COMMAND_TIMEOUT_MS },
        { command: 'npm run notes', cwd: '/work/orders-api', timeoutMs: APP_COMMAND_TIMEOUT_MS },
      ],
      state: '3 changes',
      runs: [
        run,
        { command: 'publish', at: TEST_NOW, by: 'tool', ok: true, output: 'published' },
        {
          command: 'refresh',
          at: TEST_NOW,
          by: 'automation',
          ok: false,
          output: 'The check did not succeed.',
        },
      ],
      after: [],
    });
  });

  it('keeps all a state command printed as its state, however long, and the end of it as the run', async () => {
    // Arrange
    const { apps, appCommands, appId } = await installed();
    const printed = `${'s'.repeat(1024 * 1024)}end`;
    appCommands.prints(printed);

    // Act
    const [run] = await apps.run(appId, 'refresh', 'you');
    const app = apps.list()[0]!;

    // Assert
    expect({
      ran: run?.output === printed,
      state: app.state === printed,
      read: apps.state(appId, 'floor-1')[0] === printed,
      length: app.state?.length,
      kept: app.runs.at(-1)?.output.length,
    }).toEqual({
      ran: true,
      state: true,
      read: true,
      length: 1024 * 1024 + 3,
      kept: 4000,
    });
  });

  it('refuses a command it does not have, one switched off, people or automations it does not let, and a second run', async () => {
    // Arrange
    const { apps, appCommands, appId } = await installed({ ...NONE, commands: ['refresh'] });
    appCommands.hold();
    const first = apps.run(appId, 'refresh', 'you');
    await flush();

    // Act
    const failures = [
      (await apps.run('nope', 'refresh', 'you'))[1],
      (await apps.run(appId, 'lint', 'you'))[1],
      (await apps.run(appId, 'publish', 'you'))[1],
      (await apps.run(appId, 'refresh', 'tool'))[1],
      (await apps.run(appId, 'refresh', 'automation'))[1],
      (await apps.run(appId, 'refresh', 'you'))[1],
    ];
    appCommands.release();
    await first;

    // Assert
    expect(failures).toEqual([
      new AppNotFoundFailure('nope'),
      new InvalidAppFailure('Release notes has no command lint.'),
      new InvalidAppFailure('Publish of Release notes is switched off.'),
      new InvalidAppFailure("People may not run Release notes's commands."),
      new InvalidAppFailure("Automations may not run Release notes's commands."),
      new InvalidAppFailure('Refresh is running already.'),
    ]);
  });

  it('writes out the titles of an app kept from before, in what it refuses', async () => {
    // Arrange
    const [installedApp] = await office().apps.install('floor-1', FOLDER, {
      ...NONE,
      commands: ['refresh'],
    });
    const older = {
      ...installedApp!,
      title: 'Notes\u201D \u202Ex',
      lead: undefined,
      commands: installedApp!.commands.map((command) => ({
        ...command,
        title: `${command.title} \u202Eq`,
      })),
    };
    const { apps, appCommands } = testOffice({
      floors: [aFloor(), aFloor({ id: 'floor-2', name: 'web', path: '/work/web' })],
      apps: [older],
    });
    await apps.load();
    appCommands.hold();
    const first = apps.run(older.id, 'refresh', 'you');
    await flush();

    // Act
    const failures = [
      apps.page(older.id)[1],
      apps.state(older.id, 'floor-2')[1],
      (await apps.run(older.id, 'refresh', 'you', 'floor-2'))[1],
      (await apps.run(older.id, 'lint\u202E', 'you'))[1],
      (await apps.run(older.id, 'publish', 'you'))[1],
      (await apps.run(older.id, 'refresh', 'tool'))[1],
      (await apps.run(older.id, 'refresh', 'automation'))[1],
      (await apps.run(older.id, 'refresh', 'you'))[1],
      (await apps.ask(older.id, 'Go', 'floor-2'))[1],
      (await apps.ask(older.id, 'Go'))[1],
      (await apps.setOnWall(older.id, 'floor-2', true))[1],
    ];
    appCommands.release();
    await first;

    // Assert
    const title = "Notes' \\u202ex";
    expect(failures).toEqual([
      new InvalidAppFailure(`${title} may not show its page.`),
      new InvalidAppFailure(`${title} is not on that floor.`),
      new InvalidAppFailure(`${title} is not on that floor.`),
      new InvalidAppFailure(`${title} has no command lint\\u202e.`),
      new InvalidAppFailure(`Publish \\u202eq of ${title} is switched off.`),
      new InvalidAppFailure(`People may not run ${title}'s commands.`),
      new InvalidAppFailure(`Automations may not run ${title}'s commands.`),
      new InvalidAppFailure('Refresh \\u202eq is running already.'),
      new InvalidAppFailure(`${title} is not on that floor.`),
      new InvalidAppFailure(`${title} has no lead to ask.`),
      new InvalidAppFailure(`${title} is not on that floor.`),
    ]);
  });

  it('says when the floor is gone or cannot be read, keeps nothing of an app removed while it ran, and when it cannot save', async () => {
    // Arrange
    const { apps, appCommands, appRecords, floors, appId } = await installed();
    const broken = new StorageFailure('disk');

    // Act
    vi.spyOn(floors, 'get').mockResolvedValueOnce(Fail(broken));
    const unread = (await apps.run(appId, 'refresh', 'you'))[1];
    vi.spyOn(floors, 'get').mockResolvedValueOnce([undefined, undefined]);
    const gone = (await apps.run(appId, 'refresh', 'you'))[1];
    appCommands.prints('x');
    appCommands.hold();
    const removedWhile = apps.run(appId, 'refresh', 'you');
    await flush();
    await apps.remove(appId);
    appCommands.release();
    const [ran] = await removedWhile;
    const second = await installed();
    second.appCommands.prints('y');
    vi.spyOn(second.appRecords, 'save').mockResolvedValueOnce(Fail(broken));
    const unsaved = (await second.apps.run(second.appId, 'refresh', 'you'))[1];

    // Assert
    expect({ unread, gone, ran: ran?.output, left: (await appRecords.list())[0], unsaved }).toEqual(
      {
        unread: broken,
        gone: new FloorNotFoundFailure('floor-1'),
        ran: 'x',
        left: [],
        unsaved: broken,
      },
    );
  });

  it('runs a command as an automation’s step, only when the app lets automations run it', async () => {
    // Arrange
    const { apps, appCommands, appId } = await installed({ ...ALL, commands: ['refresh'] });
    appCommands.prints('ready', undefined);

    // Act
    const steps = [
      (await apps.step(appId, 'refresh'))[0],
      (await apps.step(appId, 'refresh'))[0],
      (await apps.step(appId, 'publish'))[1],
    ];
    const steppable = [
      apps.steppable(appId, 'refresh'),
      apps.steppable(appId, 'publish'),
      apps.steppable('nope', 'refresh'),
    ];
    await apps.grant(appId, { ...ALL, automations: false });

    // Assert
    expect({ steps, steppable, after: apps.steppable(appId, 'refresh') }).toEqual({
      steps: [
        'ready',
        'The command did not succeed:\nThe check did not succeed.',
        new InvalidAppFailure('Publish of Release notes is switched off.'),
      ],
      steppable: [true, false, false],
      after: false,
    });
  });

  it('hands a request to the app’s lead, as a task for a person of that type who reads the app first', async () => {
    // Arrange
    const { apps, appId, journal } = await installed();

    // Act
    const [started] = await apps.ask(appId, '  Write the notes  ');
    await flush();
    const task = journal.get(started!.taskId)!;

    // Assert
    expect({
      type: task.agentTypeId,
      staffId: task.staffId,
      prompt: task.prompt,
      startedByApp: task.startedByApp,
    }).toEqual({
      type: 'writer',
      staffId: 'staff-2',
      prompt: expect.stringMatching(
        /^\[App: Release notes\][\s\S]*The user asks:\nWrite the notes$/,
      ),
      startedByApp: appId,
    });
  });

  it('refuses to ask an app that is gone, without a lead or not let to, an empty request, and passes on why the task did not start', async () => {
    // Arrange
    const { apps, appId, tasksService } = await installed({ ...ALL, lead: false });
    const second = await installed();
    vi.spyOn(second.tasksService, 'create').mockResolvedValueOnce(
      Fail(new FloorNotFoundFailure('x')),
    );

    // Act
    const failures = [
      (await apps.ask('nope', 'Go'))[1],
      (await apps.ask(appId, 'Go'))[1],
      (await second.apps.ask(second.appId, '  '))[1],
      (await second.apps.ask(second.appId, 'Go'))[1],
    ];

    // Assert
    expect({ failures, created: vi.isMockFunction(tasksService.create) }).toEqual({
      failures: [
        new AppNotFoundFailure('nope'),
        new InvalidAppFailure('Release notes has no lead to ask.'),
        new InvalidAppFailure('Say what the lead should do.'),
        new FloorNotFoundFailure('x'),
      ],
      created: false,
    });
  });

  it('starts the work of making an app the user describes, as a task on the floor', async () => {
    // Arrange
    const made = office();
    const { apps, journal } = made;

    // Act
    const creating = apps.create('floor-2', '  A board of the open pull requests  ');
    await answerOracle(made, 'type: software-engineer\nname: PR board\nsplit: no');
    const [started] = await creating;
    const task = journal.get(started?.taskId ?? '');

    // Assert
    expect({ floorId: task?.floorId, prompt: task?.prompt }).toEqual({
      floorId: 'floor-2',
      prompt: expect.stringMatching(
        /^\[New app\][\s\S]*A board of the open pull requests\n\nHow to make it:/,
      ),
    });
  });

  it('starts the work of changing an app as the user asks, as a task on the app’s own floor', async () => {
    // Arrange
    const made = await installed();
    const { apps, journal, appId } = made;

    // Act
    const changing = apps.change(appId, '  Add a button that publishes  ');
    await answerOracle(made, 'type: software-engineer\nname: Notes change\nsplit: no');
    const [started] = await changing;
    const task = journal.get(started?.taskId ?? '');

    // Assert
    expect({ floorId: task?.floorId, prompt: task?.prompt }).toEqual({
      floorId: 'floor-1',
      prompt: expect.stringMatching(
        /^\[Change app\][\s\S]*Add a button that publishes\n\n[\s\S]*`\/apps\/notes`/,
      ),
    });
  });

  it('refuses to change an app that is gone, for an empty request, or when the task does not start', async () => {
    // Arrange
    const { apps, appId, tasksService } = await installed();
    vi.spyOn(tasksService, 'create').mockResolvedValueOnce(Fail(new FloorNotFoundFailure('x')));

    // Act
    const failures = [
      (await apps.change('gone', 'Go'))[1],
      (await apps.change(appId, '  '))[1],
      (await apps.change(appId, 'Go'))[1],
    ];

    // Assert
    expect(failures).toEqual([
      new AppNotFoundFailure('gone'),
      new InvalidAppFailure('Say what should change.'),
      new FloorNotFoundFailure('x'),
    ]);
  });

  it('refuses to make an app on a floor that is gone or cannot be read, for an empty request, or when the task does not start', async () => {
    // Arrange
    const { apps, floors, tasksService } = office();
    const broken = new StorageFailure('disk');
    vi.spyOn(floors, 'get').mockResolvedValueOnce(Fail(broken));
    vi.spyOn(tasksService, 'create').mockResolvedValueOnce(Fail(new FloorNotFoundFailure('x')));

    // Act
    const failures = [
      (await apps.create('floor-1', 'Go'))[1],
      (await apps.create('gone', 'Go'))[1],
      (await apps.create('floor-1', '  '))[1],
      (await apps.create('floor-1', 'Go'))[1],
    ];

    // Assert
    expect(failures).toEqual([
      broken,
      new FloorNotFoundFailure('gone'),
      new InvalidAppFailure('Say what the app should do.'),
      new FloorNotFoundFailure('x'),
    ]);
  });

  it('puts an app an agent made on its floor with its page, lead and commands on, and updates it from a new folder', async () => {
    // Arrange
    const { apps, appFolders } = office();
    appFolders.write(
      '/work/web/.cubo/apps/notes',
      'APP.md',
      APP_MD.replace('npm run publish', 'npm run ship'),
    );
    appFolders.write('/work/web/.cubo/apps/notes', 'page.html', '<h1>New</h1>');

    // Act
    const [made] = await apps.put('floor-1', FOLDER);
    const [updated] = await apps.put('floor-1', '/work/web/.cubo/apps/notes');

    // Assert
    expect({ made: made?.grants, updated, count: apps.list().length }).toEqual({
      made: {
        page: true,
        lead: true,
        tools: false,
        automations: false,
        commands: ['refresh', 'publish'],
      },
      updated: expect.objectContaining({
        id: made?.id,
        folder: '/work/web/.cubo/apps/notes',
        pageHtml: '<h1>New</h1>',
        grants: { page: true, lead: true, tools: false, automations: false, commands: ['refresh'] },
      }),
      count: 1,
    });
  });

  it('refuses to put an app whose folder cannot be read', async () => {
    // Arrange
    const { apps } = office();

    // Act
    const [, failure] = await apps.put('floor-1', '/apps/none');

    // Assert
    expect(failure).toBeInstanceOf(AppFolderFailure);
  });

  it('has no state for an app whose state command has not run yet', async () => {
    // Arrange
    const { apps, appId } = await installed();

    // Act
    const [state] = apps.state(appId, 'floor-1');

    // Assert
    expect(state).toBeNull();
  });

  it('makes an app global, runs it on any floor keeping each floor’s state, and takes it back to its own floor', async () => {
    // Arrange
    const { apps, appCommands, appId } = await installed();
    appCommands.prints('web state', 'own state');

    // Act
    const [global] = await apps.setGlobal(appId, true);
    await apps.run(appId, 'refresh', 'you', 'floor-2');
    await apps.run(appId, 'refresh', 'you', 'floor-1');
    const ran = apps.list()[0];
    const read = [apps.state(appId, 'floor-2')[0], apps.state(appId, 'floor-1')[0]];
    const [local] = await apps.setGlobal(appId, false);

    // Assert
    expect({
      global: global?.global,
      cwd: appCommands.calls.map((call) => call.cwd),
      states: [ran?.state, ran?.states, ran?.stateAt, ran?.statesAt],
      read,
      local: [local?.global, local?.state, local?.states],
      refused: (await apps.run(appId, 'refresh', 'you', 'floor-2'))[1],
      unread: [apps.state(appId, 'floor-2')[1], apps.state('nope', 'floor-1')[1]],
    }).toEqual({
      global: true,
      cwd: ['/work/web', '/work/orders-api'],
      states: ['own state', { 'floor-2': 'web state' }, TEST_NOW, { 'floor-2': TEST_NOW }],
      read: ['web state', 'own state'],
      local: [undefined, 'own state', undefined],
      refused: new InvalidAppFailure('Release notes is not on that floor.'),
      unread: [
        new InvalidAppFailure('Release notes is not on that floor.'),
        new AppNotFoundFailure('nope'),
      ],
    });
  });

  it('keeps an app global, and its states, when it is installed again', async () => {
    // Arrange
    const { apps, appCommands, appId } = await installed();
    appCommands.prints('web state');
    await apps.setGlobal(appId, true);
    await apps.run(appId, 'refresh', 'you', 'floor-2');

    // Act
    const [again] = await apps.reinstall(appId);

    // Assert
    expect([again?.global, again?.states, again?.statesAt]).toEqual([
      true,
      { 'floor-2': 'web state' },
      { 'floor-2': TEST_NOW },
    ]);
  });

  it('refuses to make global an app that is gone, or whose name another floor’s app has', async () => {
    // Arrange
    const { apps, appId } = await installed();
    await apps.install('floor-2', FOLDER, ALL);

    // Act
    const failures = [
      (await apps.setGlobal('nope', true))[1],
      (await apps.setGlobal(appId, true))[1],
    ];

    // Assert
    expect(failures).toEqual([
      new AppNotFoundFailure('nope'),
      new InvalidAppFailure(
        'Another floor has an app called release-notes; it cannot be on every floor.',
      ),
    ]);
  });

  it('copies an app to another floor with what it may do, without its runs or state', async () => {
    // Arrange
    const { apps, appCommands, appId } = await installed();
    appCommands.prints('own state');
    await apps.run(appId, 'refresh', 'you');

    // Act
    const [copy] = await apps.copy(appId, 'floor-2');

    // Assert
    expect({ state: copy?.state, ...copy }).toEqual(
      expect.objectContaining({
        id: 'app-2',
        floorId: 'floor-2',
        folder: FOLDER,
        grants: ALL,
        runs: [],
        state: undefined,
      }),
    );
  });

  it('refuses to copy an app that is gone, to a floor that is gone or cannot be read, or that has the name, or a global app', async () => {
    // Arrange
    const { apps, floors, appId } = await installed();
    const broken = new StorageFailure('disk');
    vi.spyOn(floors, 'get').mockResolvedValueOnce(Fail(broken));

    // Act
    const failures = [
      (await apps.copy(appId, 'floor-2'))[1],
      (await apps.copy('nope', 'floor-2'))[1],
      (await apps.copy(appId, 'gone'))[1],
      (await apps.copy(appId, 'floor-1'))[1],
    ];
    await apps.setGlobal(appId, true);
    failures.push((await apps.copy(appId, 'floor-2'))[1]);

    // Assert
    expect(failures).toEqual([
      broken,
      new AppNotFoundFailure('nope'),
      new FloorNotFoundFailure('gone'),
      new InvalidAppFailure('orders-api already has an app called release-notes.'),
      new InvalidAppFailure('web already has an app called release-notes.'),
    ]);
  });

  it('lets automations on any floor run a global app’s command, and only on its own floor otherwise', async () => {
    // Arrange
    const { apps, appCommands, appId } = await installed({ ...ALL, commands: ['refresh'] });
    appCommands.prints('web');

    // Act
    const before = apps.steppable(appId, 'refresh', 'floor-2');
    await apps.setGlobal(appId, true);
    const after = apps.steppable(appId, 'refresh', 'floor-2');
    const [printed] = await apps.step(appId, 'refresh', 'floor-2');

    // Assert
    expect({ before, after, printed, cwd: appCommands.calls[0]?.cwd }).toEqual({
      before: false,
      after: true,
      printed: 'web',
      cwd: '/work/web',
    });
  });

  it('asks a global app’s lead on the floor it is used on, and refuses another floor for an app that is not global', async () => {
    // Arrange
    const { apps, appId, journal } = await installed();

    // Act
    const refused = (await apps.ask(appId, 'Go', 'floor-2'))[1];
    await apps.setGlobal(appId, true);
    const [started] = await apps.ask(appId, 'Go', 'floor-2');
    await flush();

    // Assert
    expect({ refused, floorId: journal.get(started?.taskId ?? '')?.floorId }).toEqual({
      refused: new InvalidAppFailure('Release notes is not on that floor.'),
      floorId: 'floor-2',
    });
  });

  it('starts making a global app, written in the user’s apps folder', async () => {
    // Arrange
    const made = office();

    // Act
    const creating = made.apps.create('floor-1', 'A changelog board', true);
    await answerOracle(made, 'type: software-engineer\nname: Changelog\nsplit: no');
    const [started] = await creating;

    // Assert
    expect(made.journal.get(started?.taskId ?? '')?.prompt).toMatch(
      /^\[New app\] Make an app for every floor[\s\S]*`\/data\/global\/apps`/,
    );
  });

  it('installs an app on every floor, only when no floor has an app of its name', async () => {
    // Arrange
    const { apps } = office();

    // Act
    const [global] = await apps.install('floor-1', FOLDER, ALL, true);
    await apps.setGlobal(global?.id ?? '', false);
    await apps.copy(global?.id ?? '', 'floor-2');
    const [, refused] = await apps.install('floor-1', FOLDER, ALL, true);

    // Assert
    expect({ global: global?.global, refused }).toEqual({
      global: true,
      refused: new InvalidAppFailure(
        'A floor has an app called release-notes; it cannot be on every floor.',
      ),
    });
  });

  it('puts an app an agent made on every floor, and makes an app it updates global when asked', async () => {
    // Arrange
    const { apps, appFolders } = office();
    appFolders.write('/data/global/apps/board', 'APP.md', APP_MD.replace('release-notes', 'board'));
    appFolders.write('/data/global/apps/board', 'page.html', '<h1>Board</h1>');

    // Act
    const [board] = await apps.put('floor-2', '/data/global/apps/board', true);
    const [again] = await apps.put('floor-1', '/data/global/apps/board', true);
    const [local] = await apps.put('floor-1', FOLDER);
    const [made] = await apps.put('floor-1', FOLDER, true);

    // Assert
    expect({
      board: [board?.floorId, board?.global],
      again: [again?.id, again?.floorId, again?.global],
      local: local?.global,
      made: [made?.id, made?.global],
      count: apps.list().length,
    }).toEqual({
      board: ['floor-2', true],
      again: [board?.id, 'floor-2', true],
      local: undefined,
      made: [local?.id, true],
      count: 2,
    });
  });

  it('hangs an app on a floor’s wall and takes it down, and keeps it there when installed again', async () => {
    // Arrange
    const { apps, appId } = await installed();

    // Act
    const [hung] = await apps.setOnWall(appId, 'floor-1', true);
    const [again] = await apps.reinstall(appId);
    const [down] = await apps.setOnWall(appId, 'floor-1', false);

    // Assert
    expect([hung?.wallFloors, again?.wallFloors, down?.wallFloors]).toEqual([
      ['floor-1'],
      ['floor-1'],
      undefined,
    ]);
  });

  it('hangs a global app on any floor’s wall, and leaves the other floors’ walls when it is only on its own again', async () => {
    // Arrange
    const { apps, appId } = await installed();
    await apps.setGlobal(appId, true);

    // Act
    await apps.setOnWall(appId, 'floor-2', true);
    const [both] = await apps.setOnWall(appId, 'floor-1', true);
    const [local] = await apps.setGlobal(appId, false);

    // Assert
    expect([both?.wallFloors, local?.wallFloors]).toEqual([['floor-2', 'floor-1'], ['floor-1']]);
  });

  it('refuses an app that is gone or not on the floor, and a wall that is full', async () => {
    // Arrange
    const { apps, appFolders, appId } = await installed();
    const hungIds: string[] = [];
    for (const name of ['one', 'two', 'three']) {
      appFolders.write(`/apps/${name}`, 'APP.md', APP_MD.replace('release-notes', name));
      appFolders.write(`/apps/${name}`, 'page.html', '<h1>Page</h1>');
      const [app] = await apps.install('floor-1', `/apps/${name}`, ALL);
      await apps.setOnWall(app?.id ?? '', 'floor-1', true);
      hungIds.push(app?.id ?? '');
    }

    // Act
    const failures = [
      (await apps.setOnWall('nope', 'floor-1', true))[1],
      (await apps.setOnWall(appId, 'floor-2', true))[1],
      (await apps.setOnWall(appId, 'floor-1', true))[1],
    ];
    const [taken] = await apps.setOnWall(hungIds[0] ?? '', 'floor-1', false);
    const [hung] = await apps.setOnWall(appId, 'floor-1', true);

    // Assert
    expect({ failures, taken: taken?.wallFloors, hung: hung?.wallFloors }).toEqual({
      failures: [
        new AppNotFoundFailure('nope'),
        new InvalidAppFailure('Release notes is not on that floor.'),
        new InvalidAppFailure('The wall has 3 screens already: take one down first.'),
      ],
      taken: undefined,
      hung: ['floor-1'],
    });
  });

  it('hangs only one of two apps pinned at once on a wall with one screen left, and leaves the wall as it was when it cannot save', async () => {
    // Arrange
    const { apps, appFolders, appRecords } = await installed();
    const ids: string[] = [];
    for (const name of ['one', 'two', 'three', 'four']) {
      appFolders.write(`/apps/${name}`, 'APP.md', APP_MD.replace('release-notes', name));
      appFolders.write(`/apps/${name}`, 'page.html', '<h1>Page</h1>');
      const [app] = await apps.install('floor-1', `/apps/${name}`, ALL);
      ids.push(app?.id ?? '');
    }
    await apps.setOnWall(ids[0] ?? '', 'floor-1', true);
    await apps.setOnWall(ids[1] ?? '', 'floor-1', true);
    const save = appRecords.save.bind(appRecords);
    vi.spyOn(appRecords, 'save').mockImplementation(async (app) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return save(app);
    });
    const broken = new StorageFailure('disk');

    // Act
    const [first, second] = await Promise.all([
      apps.setOnWall(ids[2] ?? '', 'floor-1', true),
      apps.setOnWall(ids[3] ?? '', 'floor-1', true),
    ]);
    vi.spyOn(appRecords, 'save').mockResolvedValueOnce(Fail(broken));
    const [, unsaved] = await apps.setOnWall(ids[2] ?? '', 'floor-1', false);

    // Assert
    expect({
      first: first[0]?.wallFloors,
      second: second[1],
      unsaved,
      hung: apps.list().filter((app) => app.wallFloors?.includes('floor-1')).length,
    }).toEqual({
      first: ['floor-1'],
      second: new InvalidAppFailure('The wall has 3 screens already: take one down first.'),
      unsaved: broken,
      hung: 3,
    });
  });

  it('keeps changing the wall after a save that threw', async () => {
    // Arrange
    const { apps, appId, appRecords } = await installed();
    vi.spyOn(appRecords, 'save').mockRejectedValueOnce(new Error('crash'));

    // Act
    const thrown = await apps.setOnWall(appId, 'floor-1', true).catch((error: unknown) => error);
    const [hung] = await apps.setOnWall(appId, 'floor-1', true);

    // Assert
    expect([thrown, hung?.wallFloors]).toEqual([new Error('crash'), ['floor-1']]);
  });

  it('hangs an app that is on the wall already only once', async () => {
    // Arrange
    const { apps, appId } = await installed();
    await apps.setOnWall(appId, 'floor-1', true);

    // Act
    const [again] = await apps.setOnWall(appId, 'floor-1', true);

    // Assert
    expect(again?.wallFloors).toEqual(['floor-1']);
  });

  it('says when it cannot keep an app it updates', async () => {
    // Arrange
    const { apps, appRecords } = await installed();
    const broken = new StorageFailure('disk');
    vi.spyOn(appRecords, 'save').mockResolvedValueOnce(Fail(broken));

    // Act
    const [, failure] = await apps.put('floor-1', FOLDER, true);

    // Assert
    expect(failure).toEqual(broken);
  });

  it('gives an automation’s step its input, and keeps the run’s note in what it looks at', async () => {
    // Arrange
    const made = office();
    made.appFolders.write(
      '/apps/ask',
      'APP.md',
      '---\nname: ask\ndescription: d\nlead: writer\n---\n## Ask\nRun: node ask.mjs\nLead: yes',
    );
    const [app] = await made.apps.install('floor-1', '/apps/ask', {
      ...ALL,
      commands: ['ask'],
    });
    made.appCommands.prints('Write the notes');

    // Act
    const [looked] = await made.apps.step(app!.id, 'ask', undefined, 'card-7');
    await flush();
    const task = made.journal.all().find((each) => each.startedByApp === app!.id);

    // Assert
    expect({ looked, inputs: made.appCommands.inputs }).toEqual({
      looked: `Write the notes\n\nStarted its lead: task ${task?.id}.`,
      inputs: ['card-7'],
    });
  });

  describe('a page’s input and a command that starts its lead', () => {
    const BOARD = '/apps/board';
    const BOARD_MD = [
      '---',
      'name: board',
      'title: Board',
      'description: A board of cards.',
      'lead: writer',
      'leads: software-engineer',
      '---',
      'Lead each card as a delivery.',
      '## State',
      'Run: node board.mjs state',
      'State: yes',
      '## Start',
      'Run: node board.mjs start',
      'Lead: yes',
    ].join('\n');

    async function board(grants = { ...ALL, commands: ['state', 'start'] }, text = BOARD_MD) {
      const made = office();
      made.appFolders.write(BOARD, 'APP.md', text);
      const [app] = await made.apps.install('floor-1', BOARD, grants);
      return { ...made, appId: app!.id };
    }

    describe('happy path', () => {
      it('gives the command the input, and no input to a run without one', async () => {
        // Arrange
        const { apps, appCommands, appId } = await installed();
        appCommands.prints('a', 'b');

        // Act
        await apps.run(appId, 'refresh', 'you', undefined, '1; rm -rf ~');
        await apps.run(appId, 'refresh', 'you');

        // Assert
        expect({
          inputs: appCommands.inputs,
          commands: appCommands.calls.map((call) => call.command),
        }).toEqual({
          inputs: ['1; rm -rf ~', undefined],
          commands: ['npm run notes', 'npm run notes'],
        });
      });

      it('starts exactly one lead task with what the command printed, and notes it', async () => {
        // Arrange
        const { apps, appCommands, appId, journal } = await board();
        appCommands.prints('Lead kanban card abc123: X\nD');

        // Act
        const [run] = await apps.run(appId, 'start', 'you', undefined, 'abc123');
        await flush();
        const tasks = journal.all().filter((task) => task.startedByApp === appId);

        // Assert
        expect({ run, inputs: appCommands.inputs, tasks: tasks.length }).toEqual({
          run: {
            command: 'start',
            at: TEST_NOW,
            by: 'you',
            ok: true,
            output: 'Lead kanban card abc123: X\nD',
            note: { kind: 'started', taskId: tasks[0]?.id },
          },
          inputs: ['abc123'],
          tasks: 1,
        });
        expect({ type: tasks[0]?.agentTypeId, prompt: tasks[0]?.prompt }).toEqual({
          type: 'writer',
          prompt: expect.stringMatching(/The user asks:\nLead kanban card abc123: X\nD$/),
        });
        expect(
          apps
            .list()
            .find((app) => app.id === appId)
            ?.runs.at(-1)?.note,
        ).toBe(run?.note);
      });

      it('gives the command an input of exactly 200 characters, and an empty one as empty', async () => {
        // Arrange
        const { apps, appCommands, appId } = await installed();
        appCommands.prints('a', 'b');
        const longest = 'x'.repeat(200);

        // Act
        const [atLimit] = await apps.run(appId, 'refresh', 'you', undefined, longest);
        const [empty] = await apps.run(appId, 'refresh', 'you', undefined, '');

        // Assert
        expect({ ok: [atLimit?.ok, empty?.ok], inputs: appCommands.inputs }).toEqual({
          ok: [true, true],
          inputs: [longest, ''],
        });
      });

      it('starts its lead whoever ran the command, as far as the user let them', async () => {
        // Arrange
        const { apps, appCommands, appId, journal } = await board({
          ...ALL,
          commands: ['state', 'start'],
        });
        appCommands.prints('by a tool', 'by an automation');

        // Act
        await apps.run(appId, 'start', 'tool');
        await apps.run(appId, 'start', 'automation');
        await flush();

        // Assert
        expect(journal.all().filter((task) => task.startedByApp === appId)).toHaveLength(2);
      });
    });

    describe('error handling', () => {
      it('refuses an input over 200 characters and does not run the command', async () => {
        // Arrange
        const { apps, appCommands, appId } = await installed();

        // Act
        const [, failure] = await apps.run(appId, 'refresh', 'you', undefined, 'x'.repeat(201));

        // Assert
        expect({ failure, calls: appCommands.calls }).toEqual({
          failure: new InvalidAppFailure('A command’s input has at most 200 characters.'),
          calls: [],
        });
      });

      it('refuses an input with a NUL or another control character and does not run the command', async () => {
        // Arrange
        const { apps, appCommands, appId } = await installed();

        // Act
        const failures = [
          (await apps.run(appId, 'refresh', 'you', undefined, 'card\u00007'))[1],
          (await apps.run(appId, 'refresh', 'you', undefined, 'card\u001b[2J'))[1],
        ];

        // Assert
        expect({ failures, calls: appCommands.calls, running: apps.runningOf(appId) }).toEqual({
          failures: [
            new InvalidAppFailure('A command’s input has no control characters.'),
            new InvalidAppFailure('A command’s input has no control characters.'),
          ],
          calls: [],
          running: [],
        });
      });

      it('keeps a run whose command could not start as failed, and does not leave it running', async () => {
        // Arrange
        const { apps, appCommands, appId } = await installed();
        appCommands.throws();
        appCommands.prints('again');

        // Act
        const [failed] = await apps.run(appId, 'refresh', 'you');
        const running = apps.runningOf(appId);
        const [again] = await apps.run(appId, 'refresh', 'you');

        // Assert
        expect({ failed, running, again: again?.output }).toEqual({
          failed: {
            command: 'refresh',
            at: TEST_NOW,
            by: 'you',
            ok: false,
            output: 'The command could not start.',
          },
          running: [],
          again: 'again',
        });
      });

      it('starts no lead when the command fails', async () => {
        // Arrange
        const { apps, appId, journal } = await board();

        // Act
        const [run] = await apps.run(appId, 'start', 'you', undefined, 'abc123');
        await flush();

        // Assert
        expect({
          ok: run?.ok,
          note: run?.note,
          tasks: journal.all().filter((task) => task.startedByApp === appId),
        }).toEqual({ ok: false, note: undefined, tasks: [] });
      });

      it('succeeds and notes why no lead started: nothing printed, no grant, no lead', async () => {
        // Arrange
        const empty = await board();
        empty.appCommands.prints('   ');
        const ungranted = await board({ ...ALL, lead: false, commands: ['state', 'start'] });
        ungranted.appCommands.prints('brief');
        const leaderless = await board(
          { ...ALL, commands: ['state', 'start'] },
          BOARD_MD.replace('lead: writer\nleads: software-engineer\n', ''),
        );
        leaderless.appCommands.prints('brief');

        // Act
        const runs = [
          (await empty.apps.run(empty.appId, 'start', 'you'))[0],
          (await ungranted.apps.run(ungranted.appId, 'start', 'you'))[0],
          (await leaderless.apps.run(leaderless.appId, 'start', 'you'))[0],
        ];
        await flush();

        // Assert
        expect({
          runs: runs.map((run) => [run?.ok, run?.note]),
          tasks: [empty, ungranted, leaderless].map(
            ({ journal }) => journal.all().filter((task) => task.startedByApp).length,
          ),
        }).toEqual({
          runs: [
            [true, { kind: 'nothingPrinted' }],
            [true, { kind: 'leadOff', app: 'Board' }],
            [true, { kind: 'noLead', app: 'Board' }],
          ],
          tasks: [0, 0, 0],
        });
      });

      it('notes why the lead task did not start, and when the app went while the command ran', async () => {
        // Arrange
        const refused = await board();
        refused.appCommands.prints('brief');
        vi.spyOn(refused.tasksService, 'create').mockResolvedValueOnce(
          Fail(new InvalidAppFailure('No one can lead it.')),
        );
        const broken = await board();
        broken.appCommands.prints('brief');
        vi.spyOn(broken.tasksService, 'create').mockResolvedValueOnce(
          Fail(new FloorNotFoundFailure('floor-1')),
        );
        const removed = await board();
        removed.appCommands.prints('brief');
        removed.appCommands.hold();

        // Act
        const notes = [
          (await refused.apps.run(refused.appId, 'start', 'you'))[0]?.note,
          (await broken.apps.run(broken.appId, 'start', 'you'))[0]?.note,
        ];
        const running = removed.apps.run(removed.appId, 'start', 'you');
        await flush();
        await removed.apps.remove(removed.appId);
        removed.appCommands.release();
        notes.push((await running)[0]?.note);

        // Assert
        expect(notes).toEqual([
          { kind: 'notStarted', detail: 'No one can lead it.' },
          { kind: 'notStarted' },
          { kind: 'appRemoved' },
        ]);
      });
    });

    describe('the lead a command names', () => {
      describe('happy path', () => {
        it('starts a task for the agent type its first `Lead:` line names, without that line', async () => {
          // Arrange
          const { apps, appCommands, appId, journal } = await board();
          appCommands.prints('Lead: software-engineer\nBuild card abc123');

          // Act
          const [run] = await apps.run(appId, 'start', 'you', undefined, 'abc123');
          await flush();
          const tasks = journal.all().filter((task) => task.startedByApp === appId);

          // Assert
          expect({
            note: run?.note,
            types: tasks.map((task) => task.agentTypeId),
            prompt: tasks[0]?.prompt,
          }).toEqual({
            note: { kind: 'started', taskId: tasks[0]?.id },
            types: ['software-engineer'],
            prompt: expect.stringMatching(/The user asks:\nBuild card abc123$/),
          });
        });

        it('starts a task for its own lead when the first `Lead:` line names it', async () => {
          // Arrange
          const { apps, appCommands, appId, journal } = await board();
          appCommands.prints('Lead: writer\nWrite it up');

          // Act
          await apps.run(appId, 'start', 'you');
          await flush();

          // Assert
          expect(
            journal
              .all()
              .filter((task) => task.startedByApp === appId)
              .map((task) => task.agentTypeId),
          ).toEqual(['writer']);
        });

        it('hands all it printed to its own lead when a first `Lead:` line names no one agent type', async () => {
          // Arrange
          const { apps, appCommands, appId, journal } = await board();
          appCommands.prints('Lead:\nGo', 'Lead: Product Owner');

          // Act
          await apps.run(appId, 'start', 'you');
          await apps.run(appId, 'start', 'you');
          await flush();

          // Assert
          expect(
            journal
              .all()
              .filter((task) => task.startedByApp === appId)
              .map((task) => ({
                type: task.agentTypeId,
                asks: task.prompt.split('The user asks:\n')[1],
              })),
          ).toEqual([
            { type: 'writer', asks: 'Lead:\nGo' },
            { type: 'writer', asks: 'Lead: Product Owner' },
          ]);
        });
      });

      describe('error handling', () => {
        it.each([
          ['an unknown type', 'Lead: ghost\nGo', BOARD_MD, 'ghost'],
          ['a temporary type', 'Lead: tmp\nGo', BOARD_MD, 'tmp'],
          [
            'a type of the office its leads do not list',
            'Lead: software-engineer\nGo',
            BOARD_MD.replace('leads: software-engineer\n', ''),
            'software-engineer',
          ],
        ])(
          'refuses %s with a clear note and starts no task',
          async (_, printed, text, agentType) => {
            // Arrange
            const { apps, appCommands, appId, journal } = await board(
              { ...ALL, commands: ['state', 'start'] },
              text,
            );
            appCommands.prints(printed);

            // Act
            const [run] = await apps.run(appId, 'start', 'you');
            await flush();

            // Assert
            expect({
              ok: run?.ok,
              note: run?.note,
              tasks: journal.all().filter((task) => task.startedByApp === appId).length,
            }).toEqual({
              ok: true,
              note: { kind: 'leadNotAllowed', app: 'Board', agentType },
              tasks: 0,
            });
          },
        );

        it('refuses a type its leads list that is only a proposal: it is not yet in the library', async () => {
          // Arrange
          const { apps, appCommands, appId, journal, agentTypes } = await board();
          appCommands.prints('Lead: software-engineer\nGo');
          vi.spyOn(agentTypes, 'list').mockResolvedValueOnce(
            Ok([
              anAgentType({
                id: 'software-engineer',
                proposal: { taskId: 'task-9', taskTitle: 'Build' },
              }),
            ]),
          );

          // Act
          const [run] = await apps.run(appId, 'start', 'you');
          await flush();

          // Assert
          expect({
            note: run?.note,
            tasks: journal.all().filter((task) => task.startedByApp === appId).length,
          }).toEqual({
            note: { kind: 'unknownAgentType', agentType: 'software-engineer' },
            tasks: 0,
          });
        });

        it('refuses a type its leads list that the office no longer has', async () => {
          // Arrange
          const { apps, appCommands, appId, journal, agentTypes } = await board();
          appCommands.prints('Lead: software-engineer\nGo');
          vi.spyOn(agentTypes, 'list').mockResolvedValueOnce(
            Ok([anAgentType({ id: 'writer', title: 'Writer' })]),
          );

          // Act
          const [run] = await apps.run(appId, 'start', 'you');
          await flush();

          // Assert
          expect({
            note: run?.note,
            tasks: journal.all().filter((task) => task.startedByApp === appId).length,
          }).toEqual({
            note: { kind: 'unknownAgentType', agentType: 'software-engineer' },
            tasks: 0,
          });
        });

        it('switches off handing work to its lead when it is installed again with other leads', async () => {
          // Arrange
          const { apps, appFolders, appId } = await board();
          appFolders.write(
            BOARD,
            'APP.md',
            BOARD_MD.replace('leads: software-engineer', 'leads: writer'),
          );

          // Act
          const [again] = await apps.reinstall(appId);

          // Assert
          expect({ lead: again?.grants.lead, leads: again?.leads }).toEqual({
            lead: false,
            leads: ['writer'],
          });
        });

        it('switches off handing work to its lead when it is installed again with another lead of its own', async () => {
          // Arrange
          const { apps, appFolders, appId, appCommands, journal } = await board();
          appFolders.write(
            BOARD,
            'APP.md',
            BOARD_MD.replace('lead: writer', 'lead: software-engineer'),
          );
          appCommands.prints('Go');

          // Act
          const [again] = await apps.reinstall(appId);
          const [run] = await apps.run(appId, 'start', 'you');
          await flush();

          // Assert
          expect({
            lead: again?.grants.lead,
            note: run?.note,
            tasks: journal.all().filter((task) => task.startedByApp === appId).length,
          }).toEqual({
            lead: false,
            note: { kind: 'leadOff', app: 'Board' },
            tasks: 0,
          });
        });

        it('notes why when it names a type but nothing to do, no lead is allowed, or the types cannot be read', async () => {
          // Arrange
          const bare = await board();
          bare.appCommands.prints('Lead: writer');
          const ungranted = await board({ ...ALL, lead: false, commands: ['state', 'start'] });
          ungranted.appCommands.prints('Lead: writer\nGo');
          const unread = await board();
          unread.appCommands.prints('Lead: writer\nGo');
          vi.spyOn(unread.agentTypes, 'list').mockResolvedValueOnce(
            Fail(new StorageFailure('disk')),
          );

          // Act
          const notes = [
            (await bare.apps.run(bare.appId, 'start', 'you'))[0]?.note,
            (await ungranted.apps.run(ungranted.appId, 'start', 'you'))[0]?.note,
            (await unread.apps.run(unread.appId, 'start', 'you'))[0]?.note,
          ];
          await flush();

          // Assert
          expect({
            notes,
            tasks: [bare, ungranted, unread].map(
              ({ journal }) => journal.all().filter((task) => task.startedByApp).length,
            ),
          }).toEqual({
            notes: [
              { kind: 'nothingPrinted' },
              { kind: 'leadOff', app: 'Board' },
              { kind: 'agentTypesUnread' },
            ],
            tasks: [0, 0, 0],
          });
        });
      });
    });
  });
});
