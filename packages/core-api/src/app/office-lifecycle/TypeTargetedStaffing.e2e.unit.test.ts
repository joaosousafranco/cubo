import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';
import { GitCommand } from '../../adapters/git-command/GitCommand';

const created = z.object({ id: z.string() });
const started = z.object({ task: z.object({ id: z.string() }) });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });
const WAIT = { timeout: 20_000, interval: 50 };

async function git(folder: string, ...args: string[]): Promise<string> {
  const [output, failure] = await new GitCommand().run(folder, args);
  if (failure) throw new Error(failure.message);
  return output;
}

describe('A task for a type (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    await office.dispose();
  });

  /** A git floor with the built-in types on the fake agent and two code reviewers free; no software engineer yet. */
  async function floorOfReviewers() {
    await git(office.project, 'init', '-q', '-b', 'main');
    await git(office.project, 'config', 'user.email', 'office@example.com');
    await git(office.project, 'config', 'user.name', 'Office');
    await git(office.project, 'config', 'commit.gpgsign', 'false');
    await writeFile(join(office.project, 'README.md'), '# Orders\n');
    await git(office.project, 'add', '.');
    await git(office.project, 'commit', '-q', '-m', 'First');
    await office.start();
    const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
    await office.run('settings.update', { officeHarnessId: harness.id });
    const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
    const { departments } = valueIn(
      await office.run('departments.add', { floorId: floor.id, name: 'Review' }),
      floorWithDepartment,
    );
    const hire = async (name: string) =>
      valueIn(
        await office.run('staff.hire', {
          floorId: floor.id,
          departmentId: departments[0].id,
          agentTypeId: 'code-reviewer',
          name,
        }),
        created,
      ).id;
    return { floorId: floor.id, reviewers: [await hire('Rita'), await hire('Rui')] };
  }

  async function create(floorId: string, prompt: string, extra: Record<string, unknown> = {}) {
    return valueIn(
      await office.run('tasks.create', {
        floorId,
        prompt,
        target: { kind: 'agentType', agentTypeId: 'software-engineer' },
        finishOnItsOwn: false,
        ...extra,
      }),
      started,
    ).task.id;
  }

  /** Every person a task was held by, in order, sampled until `stop` is called. */
  function watchHolders(taskId: string) {
    const holders: string[] = [];
    const sample = () => {
      const staffId = office.task(taskId)?.staffId;
      if (staffId && holders.at(-1) !== staffId) holders.push(staffId);
    };
    sample();
    const timer = setInterval(sample, 10);
    return {
      stop: () => {
        clearInterval(timer);
        sample();
        return holders;
      },
    };
  }

  async function typesOf(staffIds: readonly string[]) {
    const { staff } = await office.snapshot();
    return staffIds.map((id) => staff.find((member) => member.id === id)?.agentTypeId);
  }

  describe('happy path', () => {
    it('hires a person of the type when none works here, though people of another type are free', async () => {
      // Arrange
      const { floorId, reviewers } = await floorOfReviewers();

      // Act
      const taskId = await create(floorId, 'Build the parser again, please');
      const watching = watchHolders(taskId);
      await vi.waitFor(() => expect(office.task(taskId)?.status).toBe('idle'), WAIT);
      const holders = watching.stop();

      // Assert
      expect({
        holders: await typesOf(holders),
        reviewerTookIt: holders.some((id) => reviewers.includes(id)),
        taskType: office.task(taskId)?.agentTypeId,
      }).toEqual({
        holders: ['software-engineer'],
        reviewerTookIt: false,
        taskType: 'software-engineer',
      });
    }, 40_000);

    it('waits at the working limit with reviewers free, then goes to a person of its type alone', async () => {
      // Arrange: room for one person at a time, taken by a reviewer's long turn; the other reviewer is free.
      const { floorId, reviewers } = await floorOfReviewers();
      await office.run('settings.update', { maxWorking: 1 });
      const busy = valueIn(
        await office.run('tasks.create', {
          floorId,
          prompt: 'fake: slow',
          target: { kind: 'person', staffId: reviewers[0] },
          finishOnItsOwn: false,
        }),
        started,
      ).task.id;
      await vi.waitFor(() => expect(office.task(busy)?.status).toBe('working'), WAIT);

      // Act
      const taskId = await create(floorId, 'Build the parser again, please');
      const watching = watchHolders(taskId);
      const whileWaiting = {
        status: office.task(taskId)?.status,
        staffId: office.task(taskId)?.staffId,
      };
      await office.run('tasks.stop', { taskId: busy });
      await vi.waitFor(() => expect(office.task(taskId)?.status).toBe('idle'), WAIT);
      const holders = watching.stop();

      // Assert
      expect({
        whileWaiting,
        holders: await typesOf(holders),
        reviewerTookIt: holders.some((id) => reviewers.includes(id)),
      }).toEqual({
        whileWaiting: { status: 'queued', staffId: undefined },
        holders: ['software-engineer'],
        reviewerTookIt: false,
      });
    }, 40_000);

    it('follows the playbook the office chose when the New task dialog leaves it to the office, whatever type was picked', async () => {
      // Arrange: the dialog sends `playbookId: 'auto'` unless the user picks a playbook or "None". The fake agent's echo
      // of the office's question names "Feature", so the office picks the Feature playbook, which starts with a tech lead
      // and ends with a code reviewer — the hand-offs QA saw as the person changing during the run.
      const { floorId } = await floorOfReviewers();

      // Act
      const taskId = await create(floorId, 'Build the parser again, please', {
        playbookId: 'auto',
      });
      const task = office.task(taskId);

      // Assert
      expect({
        taskType: task?.agentTypeId,
        playbook: task?.playbook?.playbookId,
        steps: task?.playbook?.steps.map((step) => step.who),
        holder: await typesOf(task?.staffId ? [task.staffId] : []),
      }).toEqual({
        taskType: 'tech-lead',
        playbook: 'feature',
        steps: [
          { kind: 'agentType', agentTypeId: 'tech-lead' },
          { kind: 'agentType', agentTypeId: 'software-engineer' },
          { kind: 'agentType', agentTypeId: 'automation-qa' },
          { kind: 'agentType', agentTypeId: 'functional-qa' },
          { kind: 'agentType', agentTypeId: 'code-reviewer' },
        ],
        holder: ['tech-lead'],
      });
      await office.run('tasks.stop', { taskId });
    }, 40_000);
  });
});
