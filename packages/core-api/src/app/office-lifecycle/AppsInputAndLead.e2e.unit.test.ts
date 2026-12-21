import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';

const created = z.object({ id: z.string() });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });
const ran = z.object({ ok: z.boolean(), output: z.string(), note: z.string().optional() });

const ALL_COMMANDS = ['echo', 'start', 'fail', 'quiet', 'spare'];

type Board = {
  readonly floorId: string;
  readonly appId: string;
  readonly folder: string;
  readonly lead: string;
  readonly builder: string;
  readonly spare: string;
};

/** The APP.md of a board whose `Lead: yes` commands hand work to its lead, with the lead and leads given. */
function appMd(lead: string, leads: string): string {
  const node = (script: string) => `Run: "${process.execPath}" .cubo/apps/board/${script}`;
  return [
    '---',
    'name: board',
    'title: Board',
    'description: Cards to build.',
    `lead: ${lead}`,
    `leads: ${leads}`,
    '---',
    'Lead the card.',
    '## Echo',
    node('echo.mjs'),
    '## Start',
    node('start.mjs'),
    'Lead: yes',
    '## Fail',
    node('fail.mjs'),
    'Lead: yes',
    '## Quiet',
    node('quiet.mjs'),
    'Lead: yes',
    '## Spare',
    node('spare.mjs'),
    'Lead: yes',
  ].join('\n');
}

/**
 * An office on the fake ACP agent with three agent types: the board's lead and a builder, each with a person, and a
 * spare type nobody works as; the board lists the builder and the spare in its leads, every grant on but people's tools
 * and automations.
 */
async function aBoard(office: OfficeTesting): Promise<Board> {
  await office.start();
  const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
  await office.run('settings.update', { officeHarnessId: harness.id });
  const type = async (title: string) =>
    valueIn(
      await office.run('agentTypes.create', {
        title,
        harnessId: harness.id,
        defaultRunMode: 'yolo',
      }),
      created,
    ).id;
  const lead = await type('Lead');
  const builder = await type('Builder');
  const spare = await type('Spare');
  const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
  const department = valueIn(
    await office.run('departments.add', { floorId: floor.id, name: 'Product' }),
    floorWithDepartment,
  ).departments[0].id;
  await office.run('staff.hire', {
    floorId: floor.id,
    departmentId: department,
    agentTypeId: lead,
    name: 'Margaret',
  });
  await office.run('staff.hire', {
    floorId: floor.id,
    departmentId: department,
    agentTypeId: builder,
    name: 'Barbara',
  });
  const folder = join(office.project, '.cubo', 'apps', 'board');
  await mkdir(folder, { recursive: true });
  await writeFile(
    join(folder, 'echo.mjs'),
    'process.stdout.write(JSON.stringify(process.env.CUBO_INPUT ?? null));',
  );
  await writeFile(
    join(folder, 'start.mjs'),
    [
      "import { existsSync } from 'node:fs';",
      "if (process.env.CUBO_INPUT === 'hold') {",
      "  while (!existsSync('.cubo/apps/board/release')) await new Promise((r) => setTimeout(r, 20));",
      '}',
      `process.stdout.write('Lead: ${builder}\\nBuild card ' + process.env.CUBO_INPUT);`,
    ].join('\n'),
  );
  await writeFile(
    join(folder, 'fail.mjs'),
    `process.stdout.write('Lead: ${builder}\\nBuild it'); process.exit(1);`,
  );
  await writeFile(join(folder, 'quiet.mjs'), "process.stdout.write('  \\n  ');");
  await writeFile(join(folder, 'spare.mjs'), `process.stdout.write('Lead: ${spare}\\nGo');`);
  await writeFile(join(folder, 'APP.md'), appMd(lead, `${builder}, ${spare}`));
  const app = valueIn(
    await office.run('apps.install', {
      floorId: floor.id,
      folder,
      grants: {
        page: false,
        lead: true,
        tools: false,
        automations: false,
        commands: ALL_COMMANDS,
      },
    }),
    created,
  );
  return { floorId: floor.id, appId: app.id, folder, lead, builder, spare };
}

describe('Apps: a page’s input and Lead: yes commands (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    await office.dispose();
  });

  const boardTasks = (board: Board) =>
    office.tasks().filter((task) => task.startedByApp === board.appId);

  const runOn = (board: Board, command: string, input?: string) =>
    office.run('apps.run', {
      appId: board.appId,
      command,
      floorId: board.floorId,
      ...(input === undefined ? {} : { input }),
    });

  const appView = async (board: Board) =>
    (await office.snapshot()).apps.find((app) => app.id === board.appId);

  describe('happy path', () => {
    it('gives the command every input as it is, at most 200 characters, and the shell never runs any of it', async () => {
      // Arrange
      const board = await aBoard(office);
      const marker = join(office.project, 'pwned');
      const touch = 'touch pwned';
      const shellish = `; ${touch}; $(${touch}) \`${touch}\` | ${touch} && ${touch} '"`;
      const inputs = [
        '',
        'card-7',
        'Olá ção — 漢字 🃏',
        `; ${touch}`,
        `$(${touch})`,
        `\`${touch}\``,
        `"; ${touch}; "`,
        `'; ${touch}; '`,
        `a\n${touch}\nb`,
        // biome-ignore lint/suspicious/noTemplateCurlyInString: the input is shell variable syntax the command must get as it is
        '$HOME ${PATH} %PATH%',
        shellish.padEnd(200, 'x'),
      ];

      // Act
      const outputs: string[] = [];
      for (const input of inputs) {
        outputs.push(valueIn(await runOn(board, 'echo', input), ran).output);
      }
      const without = valueIn(await runOn(board, 'echo'), ran).output;

      // Assert
      expect({
        outputs,
        without,
        pwned: existsSync(marker),
        longest: inputs.at(-1)?.length,
      }).toEqual({
        outputs: inputs.map((input) => JSON.stringify(input)),
        without: 'null',
        pwned: false,
        longest: 200,
      });
    }, 60_000);

    it('keeps handing work to its lead when it is installed again with the same lead and leads, in another order', async () => {
      // Arrange
      const board = await aBoard(office);
      await writeFile(
        join(board.folder, 'APP.md'),
        appMd(board.lead, `[${board.spare} ${board.builder}]`),
      );

      // Act
      await office.run('apps.reinstall', { appId: board.appId });
      const run = valueIn(await runOn(board, 'start', 'card-1'), ran);

      // Assert
      const tasks = boardTasks(board);
      expect({
        lead: (await appView(board))?.grants.lead,
        note: run.note,
        types: tasks.map((task) => task.agentTypeId),
      }).toEqual({
        lead: true,
        note: `Started its lead: task ${tasks[0]?.id}.`,
        types: [board.builder],
      });
    }, 30_000);
  });

  describe('error handling', () => {
    it('refuses an input of 201 characters without running the command', async () => {
      // Arrange
      const board = await aBoard(office);
      const marker = join(office.project, 'pwned');

      // Act
      const refused = await runOn(board, 'echo', '; touch pwned'.padEnd(201, 'x'));

      // Assert
      expect({
        ok: refused.ok,
        runs: (await appView(board))?.runs.length,
        pwned: existsSync(marker),
      }).toEqual({ ok: false, runs: 0, pwned: false });
    }, 30_000);

    it('starts no task when a Lead: yes command fails, or prints nothing but spaces', async () => {
      // Arrange
      const board = await aBoard(office);

      // Act
      const failed = valueIn(await runOn(board, 'fail'), ran);
      const quiet = valueIn(await runOn(board, 'quiet'), ran);

      // Assert
      expect({
        failed: [failed.ok, failed.note],
        quiet: [quiet.ok, quiet.note],
        tasks: boardTasks(board).length,
      }).toEqual({
        failed: [false, undefined],
        quiet: [true, 'It printed nothing, so its lead did not start.'],
        tasks: 0,
      });
    }, 30_000);

    it('starts no task when the user switched handing work to its lead off', async () => {
      // Arrange
      const board = await aBoard(office);
      await office.run('apps.grant', {
        appId: board.appId,
        grants: {
          page: false,
          lead: false,
          tools: false,
          automations: false,
          commands: ALL_COMMANDS,
        },
      });

      // Act
      const run = valueIn(await runOn(board, 'start', 'card-1'), ran);

      // Assert
      expect({ ok: run.ok, note: run.note, tasks: boardTasks(board).length }).toEqual({
        ok: true,
        note: 'Board may not hand work to its lead, so its lead did not start.',
        tasks: 0,
      });
    }, 30_000);

    it('refuses a type its leads list once the office deleted it', async () => {
      // Arrange
      const board = await aBoard(office);
      const removed = await office.run('agentTypes.remove', { agentTypeId: board.spare });

      // Act
      const run = valueIn(await runOn(board, 'spare'), ran);

      // Assert
      expect({ removed: removed.ok, note: run.note, tasks: boardTasks(board).length }).toEqual({
        removed: true,
        note: `Its lead did not start: "${board.spare}" is not an agent type of the office.`,
        tasks: 0,
      });
    }, 30_000);

    it.each([
      ['its leads', (board: Board) => appMd(board.lead, board.builder)],
      ['its own lead', (board: Board) => appMd(board.builder, `${board.builder}, ${board.spare}`)],
    ])(
      'switches handing work to its lead off when it is installed again with other %s, and starts no task',
      async (_, changed) => {
        // Arrange
        const board = await aBoard(office);
        await writeFile(join(board.folder, 'APP.md'), changed(board));

        // Act
        const reinstalled = await office.run('apps.reinstall', { appId: board.appId });
        const run = valueIn(await runOn(board, 'start', 'card-1'), ran);

        // Assert
        expect({
          reinstalled: reinstalled.ok,
          lead: (await appView(board))?.grants.lead,
          note: run.note,
          tasks: boardTasks(board).length,
        }).toEqual({
          reinstalled: true,
          lead: false,
          note: 'Board may not hand work to its lead, so its lead did not start.',
          tasks: 0,
        });
      },
      30_000,
    );

    it('refuses the same command while it runs, and starts one task', async () => {
      // Arrange
      const board = await aBoard(office);
      const first = runOn(board, 'start', 'hold');
      await vi.waitFor(async () => expect((await appView(board))?.running).toEqual(['start']), {
        timeout: 10_000,
      });

      // Act
      const second = await runOn(board, 'start', 'card-2');
      await writeFile(join(board.folder, 'release'), '');
      const done = valueIn(await first, ran);

      // Assert
      const tasks = boardTasks(board);
      expect({
        second,
        first: [done.ok, done.note],
        tasks: tasks.map((task) => task.agentTypeId),
        prompt: tasks[0]?.prompt,
      }).toEqual({
        second: {
          ok: false,
          failure: expect.objectContaining({ message: 'Start is running already.' }),
        },
        first: [true, `Started its lead: task ${tasks[0]?.id}.`],
        tasks: [board.builder],
        prompt: expect.stringContaining('The user asks:\nBuild card hold'),
      });
    }, 30_000);
  });
});
