import { Fail, mock } from '@jsfsi-core/ts-crossplatform';
import { aFloor, aTask } from '../../../../test/builders';
import { TestModels } from '../../../../test/TestModels';
import { testOffice } from '../../../../test/TestOffice';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import type { TaskTerminalAccess } from '../../../domain/services/task-terminal-access/TaskTerminalAccess';
import { AppTools } from './AppTools';

const models = new TestModels();

const APP_MD =
  '---\nname: notes\ntitle: Notes\ndescription: Release notes.\n---\n## Refresh\nRun: npm run notes\nState: yes\n## Publish\nRun: npm run publish';
const GRANTS = { page: false, lead: false, tools: true, automations: false, commands: ['refresh'] };

async function setup(grants = GRANTS) {
  const built = testOffice({
    floors: [aFloor(), aFloor({ id: 'floor-2', name: 'web', path: '/work/web' })],
    tasks: [aTask(), aTask({ id: 'task-2', floorId: 'floor-2' })],
  });
  await built.journal.load();
  built.appFolders.write('/apps/notes', 'APP.md', APP_MD);
  const [app] = await built.apps.install('floor-1', '/apps/notes', grants);
  const seats = mock<TaskTerminalAccess>({
    seat: async (taskId: string) =>
      taskId === 'task-2'
        ? { floorId: 'floor-2', name: 'Ana', cwd: '/work/web/.worktrees/task-2' }
        : undefined,
  });
  const [list, run, install] = new AppTools(
    built.apps,
    built.journal,
    seats,
    models.appRules,
  ).tools();
  return { built, appId: app!.id, list: list!, run: run!, install: install! };
}

describe('AppTools', () => {
  it('lists the floor’s apps a person may use, with their commands switched on and their state', async () => {
    // Arrange
    const { built, appId, list } = await setup();
    built.appCommands.prints('3 changes');
    await built.apps.run(appId, 'refresh', 'you');

    // Act
    const replies = [
      await list.call({ taskId: 'task-1' }, {}),
      await list.call({ taskId: 'task-2' }, {}),
      await list.call({ taskId: 'gone' }, {}),
    ];

    // Assert
    expect(replies.map((reply) => reply.text)).toEqual([
      '## Notes (notes): Release notes.\n- refresh: Refresh, runs `npm run notes`\nState now:\n3 changes',
      'There are no apps on your floor you may use.',
      'There are no apps on your floor you may use.',
    ]);
  });

  it('lists an app without a state, and none when people may not use it', async () => {
    // Arrange
    const used = await setup();
    const unused = await setup({ ...GRANTS, tools: false });

    // Act
    const replies = [
      await used.list.call({ taskId: 'task-1' }, {}),
      await unused.list.call({ taskId: 'task-1' }, {}),
    ];

    // Assert
    expect(replies.map((reply) => reply.text)).toEqual([
      '## Notes (notes): Release notes.\n- refresh: Refresh, runs `npm run notes`',
      'There are no apps on your floor you may use.',
    ]);
  });

  it('runs a command for a person and gives back what it printed, or why not', async () => {
    // Arrange
    const { built, run } = await setup();
    built.appCommands.prints('done', '', undefined);

    // Act
    const replies = [
      await run.call({ taskId: 'task-1' }, { app: 'notes', command: 'refresh' }),
      await run.call({ taskId: 'task-1' }, { app: 'notes', command: 'refresh' }),
      await run.call({ taskId: 'task-1' }, { app: 'notes', command: 'refresh' }),
      await run.call({ taskId: 'task-1' }, { app: 'notes', command: 'publish' }),
      await run.call({ taskId: 'task-2' }, { app: 'notes', command: 'refresh' }),
    ];

    // Assert
    expect(replies).toEqual([
      { text: 'done', isError: false },
      { text: 'It printed nothing.', isError: false },
      { text: 'The check did not succeed.', isError: true },
      { text: 'Publish of Notes is switched off.', isError: true },
      { text: 'There is no app notes on your floor you may use.', isError: true },
    ]);
  });

  it('starts nothing when a limit of the floor or of the caller’s agent type denies the command', async () => {
    // Arrange
    const { built, run } = await setup();
    await built.rules.add({
      kind: 'limit',
      limitOn: 'command',
      title: 'No notes',
      text: 'run notes',
      agentTypeId: built.journal.get('task-1')!.agentTypeId,
    });

    // Act
    const reply = await run.call({ taskId: 'task-1' }, { app: 'notes', command: 'refresh' });

    // Assert
    expect({ reply, calls: built.appCommands.calls }).toEqual({
      reply: {
        text: 'The office refused this, not the user: the limit “No notes” stops it. Do not try to get around it.',
        isError: true,
      },
      calls: [],
    });
  });

  it('gives the command the input a person passes, and refuses one with a control character', async () => {
    // Arrange
    const { built, run } = await setup();
    built.appCommands.prints('moved');

    // Act
    const replies = [
      await run.call({ taskId: 'task-1' }, { app: 'notes', command: 'refresh', input: 'card-7' }),
      await run.call(
        { taskId: 'task-1' },
        { app: 'notes', command: 'refresh', input: 'card\u00007' },
      ),
    ];

    // Assert
    expect({ replies, inputs: built.appCommands.inputs }).toEqual({
      replies: [
        { text: 'moved', isError: false },
        { text: 'A command’s input has no control characters.', isError: true },
      ],
      inputs: ['card-7'],
    });
  });

  it('gives back what a command that starts its lead noted, after what it printed', async () => {
    // Arrange
    const { built, run } = await setup();
    built.appFolders.write(
      '/apps/notes',
      'APP.md',
      APP_MD.replace('Run: npm run notes\nState: yes', 'Run: npm run notes\nLead: yes'),
    );
    const [app] = await built.apps.reinstall((await built.apps.list())[0]!.id);
    await built.apps.grant(app!.id, GRANTS);
    built.appCommands.prints('brief', '');

    // Act
    const replies = [
      await run.call({ taskId: 'task-1' }, { app: 'notes', command: 'refresh' }),
      await run.call({ taskId: 'task-1' }, { app: 'notes', command: 'refresh' }),
    ];

    // Assert
    expect(replies).toEqual([
      { text: 'brief\n\nNotes has no lead, so no lead started.', isError: false },
      {
        text: 'It printed nothing.\n\nIt printed nothing, so its lead did not start.',
        isError: false,
      },
    ]);
  });

  it('says when the office could not run it', async () => {
    // Arrange
    const { built, run } = await setup();
    vi.spyOn(built.floors, 'get').mockResolvedValueOnce(Fail(new StorageFailure('disk')));

    // Act
    const reply = await run.call({ taskId: 'task-1' }, { app: 'notes', command: 'refresh' });

    // Assert
    expect(reply).toEqual({ text: 'The office could not run it.', isError: true });
  });

  it('lists and runs a global app on any floor, with its state on that floor', async () => {
    // Arrange
    const { built, appId, list, run } = await setup();
    await built.apps.setGlobal(appId, true);
    built.appCommands.prints('web changes');

    // Act
    const ran = await run.call({ taskId: 'task-2' }, { app: 'notes', command: 'refresh' });
    const listed = await list.call({ taskId: 'task-2' }, {});

    // Assert
    expect({ ran, listed: listed.text, cwd: built.appCommands.calls[0]?.cwd }).toEqual({
      ran: { text: 'web changes', isError: false },
      listed:
        '## Notes (notes): Release notes.\n- refresh: Refresh, runs `npm run notes`\nState now:\nweb changes',
      cwd: '/work/web',
    });
  });

  it('puts an app a person made on their floor from a folder in their working folder, or a full path', async () => {
    // Arrange
    const { built, install } = await setup();
    built.appFolders.write(
      '/work/web/.worktrees/task-2/.cubo/apps/board',
      'APP.md',
      APP_MD.replace('notes', 'board'),
    );
    built.appFolders.write(
      '/apps/notes',
      'APP.md',
      APP_MD.replace('npm run publish', 'npm run ship'),
    );

    // Act
    const replies = [
      await install.call({ taskId: 'task-2' }, { folder: '.cubo/apps/board' }),
      await install.call({ taskId: 'task-2' }, { folder: '/apps/notes' }),
    ];

    // Assert
    expect({
      replies,
      apps: built.apps.list().map((app) => [app.name, app.floorId, app.folder]),
    }).toEqual({
      replies: [
        {
          text: 'Notes (board) is on the floor. The user switches on what it may do in Library › Apps; call apps_install again to update it.',
          isError: false,
        },
        {
          text: 'Notes (notes) is on the floor. The user switches on what it may do in Library › Apps; call apps_install again to update it.',
          isError: false,
        },
      ],
      apps: [
        ['notes', 'floor-1', '/apps/notes'],
        ['board', 'floor-2', '/work/web/.worktrees/task-2/.cubo/apps/board'],
        ['notes', 'floor-2', '/apps/notes'],
      ],
    });
  });

  it('says why it could not put an app on the floor', async () => {
    // Arrange
    const { built, install } = await setup();
    built.appFolders.write('/apps/bad', 'APP.md', 'no frontmatter');
    built.appFolders.write('/apps/good', 'APP.md', APP_MD.replace('notes', 'good'));
    vi.spyOn(built.floors, 'get').mockResolvedValueOnce(Fail(new StorageFailure('disk')));

    // Act
    const replies = [
      await install.call({ taskId: 'task-2' }, { folder: '/apps/good' }),
      await install.call({ taskId: 'task-1' }, { folder: '/apps/good' }),
      await install.call({ taskId: 'task-2' }, { folder: '/apps/none' }),
      await install.call({ taskId: 'task-2' }, { folder: '/apps/bad' }),
    ];

    // Assert
    expect(replies).toEqual([
      { text: 'The office could not put it on the floor.', isError: true },
      { text: 'Your task has no floor.', isError: true },
      { text: 'There is no APP.md in /apps/none.', isError: true },
      {
        text: 'An APP.md starts with frontmatter between two "---" lines, with its name, title and description.',
        isError: true,
      },
    ]);
  });

  it('puts an app a person made on every floor when they ask', async () => {
    // Arrange
    const { built, install } = await setup();
    built.appFolders.write('/data/global/apps/board', 'APP.md', APP_MD.replace('notes', 'board'));

    // Act
    const reply = await install.call(
      { taskId: 'task-2' },
      { folder: '/data/global/apps/board', global: true },
    );

    // Assert
    expect({
      reply,
      global: built.apps.list().find((app) => app.name === 'board')?.global,
    }).toEqual({
      reply: {
        text: 'Notes (board) is on every floor. The user switches on what it may do in Library › Apps; call apps_install again to update it.',
        isError: false,
      },
      global: true,
    });
  });
});
