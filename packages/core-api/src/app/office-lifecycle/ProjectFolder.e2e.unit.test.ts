import { lstat, mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { ServerEvent } from '@cubo/contract/contract/ServerEvent';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';
import { GitCommand } from '../../adapters/git-command/GitCommand';
import { FloorsRepository } from '../../repositories/floors-repository/FloorsRepository';
import { MaterializedSetsRepository } from '../../repositories/materialized-sets-repository/MaterializedSetsRepository';

const created = z.object({ id: z.string() });
const started = z.object({ task: z.object({ id: z.string() }) });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });

/** The paths `git status` names in a folder, untracked files one by one. */
async function gitStatus(folder: string): Promise<string[]> {
  const [output, failure] = await new GitCommand().run(folder, [
    'status',
    '--porcelain',
    '--untracked-files=all',
  ]);
  if (failure) throw new Error(failure.message);
  return output
    .split('\n')
    .map((line) => line.slice(3).trim())
    .filter(Boolean);
}

async function git(folder: string, ...args: string[]): Promise<void> {
  const [, failure] = await new GitCommand().run(folder, args);
  if (failure) throw new Error(failure.message);
}

/** Paths the office writes into for its library: `.claude` for Claude Code, `.agents` for any other harness. */
const officeFolders = (paths: readonly string[]) =>
  paths.filter((path) => path.startsWith('.agents/') || path.startsWith('.claude/'));

describe('The project folder (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    await office.dispose();
    vi.restoreAllMocks();
  });

  /** A git floor on the fake agent, with one software engineer (a built-in type that uses skills). */
  async function gitFloor() {
    await git(office.project, 'init', '-q', '-b', 'main');
    await git(office.project, 'config', 'user.email', 'office@example.com');
    await git(office.project, 'config', 'user.name', 'Office');
    await git(office.project, 'config', 'commit.gpgsign', 'false');
    await writeFile(join(office.project, 'README.md'), '# Orders\n');
    await git(office.project, 'add', '.');
    await git(office.project, 'commit', '-q', '-m', 'First');
    await office.start({ listen: true });
    const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
    await office.run('settings.update', { officeHarnessId: harness.id });
    const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
    const withDepartment = valueIn(
      await office.run('departments.add', { floorId: floor.id, name: 'Engineering' }),
      floorWithDepartment,
    );
    const person = valueIn(
      await office.run('staff.hire', {
        floorId: floor.id,
        departmentId: withDepartment.departments[0].id,
        agentTypeId: 'software-engineer',
        name: 'Ada',
      }),
      created,
    );
    return { floorId: floor.id, staffId: person.id };
  }

  /** Runs one task to its first reply and gives back its id and worktree. */
  async function runTask(floorId: string, staffId: string, prompt = 'hello there') {
    const { task } = valueIn(
      await office.run('tasks.create', {
        floorId,
        prompt,
        target: { kind: 'person', staffId },
        finishOnItsOwn: false,
      }),
      started,
    );
    await vi.waitFor(
      () => expect(office.task(task.id)).toEqual(expect.objectContaining({ status: 'idle' })),
      { timeout: 20_000, interval: 100 },
    );
    return { taskId: task.id, worktree: office.task(task.id)?.worktree?.path };
  }

  /**
   * The agent's `turn`th reply on a task, once it is there and the turn has ended. Counting turns, not matching text: the
   * first reply echoes the system prompt, which already names the skills.
   */
  async function reply(taskId: string, turn: number): Promise<string> {
    let text = '';
    await vi.waitFor(
      async () => {
        const replies = (await office.transcript(taskId)).filter((entry) => entry.kind === 'agent');
        const found = replies[turn - 1];
        text = found && 'text' in found ? found.text : '';
        expect(text).not.toBe('');
        expect(office.task(taskId)?.status).toBe('idle');
      },
      { timeout: 20_000, interval: 100 },
    );
    return text;
  }

  /** The paths the office's record says it wrote into the floor, across harness folders. */
  async function officeRecord(floorId: string): Promise<string[]> {
    const [records, failure] = await office.get(MaterializedSetsRepository).list();
    if (failure) throw new Error('The office’s record could not be read.');
    return records.filter((one) => one.id.startsWith(floorId)).flatMap((one) => one.paths);
  }

  async function switchOff(floorId: string) {
    valueIn(
      await office.run('floors.setLibraryInProject', { floorId, on: false }),
      z.object({ id: z.string() }),
    );
  }

  /** The SKILL.md of each skill the office wrote, one per skill, each in a folder of its own. */
  const skillFiles = (paths: readonly string[]) =>
    paths.filter((path) => /^\.agents\/skills\/[^/]+\/SKILL\.md$/.test(path)).sort();

  const exists = (path: string) =>
    lstat(join(office.project, path)).then(
      () => true,
      () => false,
    );

  /** What each library-cleanup notice said. */
  const cleaned = (events: readonly ServerEvent[]) =>
    events.flatMap((event) =>
      event.type === 'notice' && event.notice.kind === 'libraryCleaned'
        ? [{ removed: event.notice.removed, kept: event.notice.kept }]
        : [],
    );

  describe('happy path', () => {
    it('leaves no library files in the floor or the task’s worktree after a task on a new git floor', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();

      // Act
      const { worktree } = await runTask(floorId, staffId);

      // Assert
      expect({
        hasWorktree: typeof worktree === 'string',
        floor: officeFolders(await gitStatus(office.project)),
        worktree: worktree ? officeFolders(await gitStatus(worktree)) : 'none',
      }).toEqual({ hasWorktree: true, floor: [], worktree: [] });
    }, 40_000);

    it('writes the library into the floor once the floor switches it on', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      valueIn(
        await office.run('floors.setLibraryInProject', { floorId, on: true }),
        z.object({ libraryInProject: z.literal(true) }),
      );

      // Act
      await runTask(floorId, staffId);

      // Assert
      const written = officeFolders(await gitStatus(office.project));
      expect({
        skill: written.includes('.agents/skills/test-first-change/SKILL.md'),
        agentType: written.includes('.agents/agents/software-engineer.md'),
      }).toEqual({ skill: true, agentType: true });
    }, 40_000);

    it('takes out only the office’s files from a floor that had them, and keeps the user’s own', async () => {
      // Arrange: the office wrote the library before, as it did before the switch existed.
      const { floorId, staffId } = await gitFloor();
      await office.run('floors.setLibraryInProject', { floorId, on: true });
      await runTask(floorId, staffId);
      const writtenBefore = officeFolders(await gitStatus(office.project));
      const mine = join(office.project, '.agents/skills/mine/SKILL.md');
      await mkdir(join(office.project, '.agents/skills/mine'), { recursive: true });
      await writeFile(mine, 'Mine.\n');
      // A floor stored before the switch: no flag, and the office's record of what it wrote.
      const floors = office.get(FloorsRepository);
      const [stored] = await floors.get(floorId);
      if (!stored) throw new Error('The floor is not stored.');
      const { libraryInProject: _on, ...before } = stored;
      await floors.save(before);

      // Act
      await runTask(floorId, staffId, 'again');

      // Assert
      expect({
        wroteBefore: writtenBefore.length > 1,
        left: officeFolders(await gitStatus(office.project)),
        mine: await readFile(mine, 'utf8'),
      }).toEqual({
        wroteBefore: true,
        left: ['.agents/skills/mine/SKILL.md'],
        mine: 'Mine.\n',
      });
    }, 60_000);

    it('removes every untouched office file and the folders left empty, keeping the harness folder itself, when the switch goes off', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      await office.run('floors.setLibraryInProject', { floorId, on: true });
      await runTask(floorId, staffId);
      const written = await officeRecord(floorId);
      const events = office.events();

      // Act
      await switchOff(floorId);
      await office.flushEvents();

      // Assert
      expect({
        wrote: written.length > 2,
        harnessFolder: await readdir(join(office.project, '.agents')),
        status: officeFolders(await gitStatus(office.project)),
        notices: cleaned(events),
        record: await officeRecord(floorId),
      }).toEqual({
        wrote: true,
        harnessFolder: [],
        status: [],
        notices: [{ removed: written.length, kept: 0 }],
        record: [],
      });
    }, 60_000);

    it('keeps what the user edited or put in place of an office file, removes a link by itself, and says so once', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      await office.run('floors.setLibraryInProject', { floorId, on: true });
      await runTask(floorId, staffId);
      const written = await officeRecord(floorId);
      const [untouched, linked, folded] = skillFiles(written);
      if (!untouched || !linked || !folded)
        throw new Error('The office wrote fewer than three skills.');
      const edited = '.agents/agents/software-engineer.md';
      // The user edits one office file, puts a link in place of another and a folder in place of a third.
      await writeFile(join(office.project, edited), 'My own engineer.\n');
      const target = join(office.project, 'target.md');
      await writeFile(target, 'The link’s target.\n');
      await rm(join(office.project, linked));
      await symlink(target, join(office.project, linked), 'file');
      await rm(join(office.project, folded));
      await mkdir(join(office.project, folded));
      await writeFile(join(office.project, folded, 'inside.md'), 'Inside.\n');
      const events = office.events();

      // Act
      await switchOff(floorId);
      await office.flushEvents();

      // Assert
      expect({
        edited: await readFile(join(office.project, edited), 'utf8'),
        untouched: await exists(untouched),
        untouchedFolder: await exists(dirname(untouched)),
        link: await exists(linked),
        target: await readFile(target, 'utf8'),
        folder: await readFile(join(office.project, folded, 'inside.md'), 'utf8'),
        notices: cleaned(events),
        left: officeFolders(await gitStatus(office.project)).sort(),
      }).toEqual({
        edited: 'My own engineer.\n',
        untouched: false,
        untouchedFolder: false,
        link: false,
        target: 'The link’s target.\n',
        folder: 'Inside.\n',
        notices: [{ removed: written.length - 2, kept: 2 }],
        left: [edited, `${folded}/inside.md`].sort(),
      });
    }, 60_000);

    it('removes from an old record without hashes only the files equal to what the office would write now', async () => {
      // Arrange: the record is from before hashes, and the user edited one of its files since.
      const { floorId, staffId } = await gitFloor();
      await office.run('floors.setLibraryInProject', { floorId, on: true });
      await runTask(floorId, staffId);
      const manifest = office.get(MaterializedSetsRepository);
      const [records] = await manifest.list();
      const record = records?.find((one) => one.id.startsWith(floorId) && one.paths.length > 0);
      if (!record) throw new Error('The office kept no record of what it wrote.');
      await manifest.save({ id: record.id, paths: record.paths });
      const edited = '.agents/agents/software-engineer.md';
      await writeFile(join(office.project, edited), 'My own engineer.\n');
      const [untouched] = skillFiles(record.paths);
      if (!untouched) throw new Error('The office wrote no skill.');
      const events = office.events();

      // Act
      await switchOff(floorId);
      await office.flushEvents();

      // Assert
      expect({
        hadHashes: record.hashes !== undefined,
        edited: await readFile(join(office.project, edited), 'utf8'),
        untouched: await exists(untouched),
        notices: cleaned(events),
        left: officeFolders(await gitStatus(office.project)),
      }).toEqual({
        hadHashes: true,
        edited: 'My own engineer.\n',
        untouched: false,
        notices: [{ removed: record.paths.length - 1, kept: 1 }],
        left: [edited],
      });
    }, 60_000);

    it('lets an agent list and read its skills through the office tools with nothing in the project', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      const { taskId } = await runTask(floorId, staffId);

      // Act
      await office.run('tasks.send', { taskId, text: 'fake: call skills_list', attachments: [] });
      const listed = await reply(taskId, 2);
      await office.run('tasks.send', {
        taskId,
        text: 'fake: call skills_read {"id":"test-first-change"}',
        attachments: [],
      });
      const read = await reply(taskId, 3);

      // Assert: the replies are the tools' answers, not the fake agent's echo of the prompt.
      expect({
        listed: listed.includes('test-first-change') && !listed.startsWith('turn '),
        read: read.includes('name: test-first-change') && !read.startsWith('turn '),
        project: officeFolders(await gitStatus(office.project)),
      }).toEqual({ listed: true, read: true, project: [] });
    }, 60_000);
  });
});
