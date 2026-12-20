import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';
import { GitCommand } from '../../adapters/git-command/GitCommand';
import { FloorsRepository } from '../../repositories/floors-repository/FloorsRepository';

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

    it('lets an agent list and read its skills through the office tools with nothing in the project', async () => {
      // Arrange
      const { floorId, staffId } = await gitFloor();
      const { taskId } = await runTask(floorId, staffId);

      // Act
      await office.run('tasks.send', { taskId, text: 'call skills_list', attachments: [] });
      const listed = await reply(taskId, 2);
      await office.run('tasks.send', {
        taskId,
        text: 'call skills_read {"id":"test-first-change"}',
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
