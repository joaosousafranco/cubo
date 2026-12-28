import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';

const created = z.object({ id: z.string() });
const started = z.object({ task: z.object({ id: z.string() }) });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });

const WHO_YOU_ARE = '## Who you are';

describe('System prompts (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    await office.dispose();
  });

  /** The system prompt the fake agent received for a task, which it echoes in its first reply. */
  async function systemPromptOf(taskId: string): Promise<string> {
    let prompt = '';
    await vi.waitFor(
      async () => {
        const reply = (await office.transcript(taskId)).find((entry) => entry.kind === 'agent');
        const text = reply && 'text' in reply ? reply.text : '';
        prompt = /\| system ([\s\S]*) \| prompt /.exec(text)?.[1] ?? '';
        expect(prompt).not.toBe('');
      },
      { timeout: 4_500, interval: 10 },
    );
    return prompt;
  }

  describe('happy path', () => {
    it('gives two people of one type the same prompt up to who they are, and names each one after it', async () => {
      // Arrange
      await office.start();
      const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
      await office.run('settings.update', { officeHarnessId: harness.id });
      const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
      const { departments } = valueIn(
        await office.run('departments.add', { floorId: floor.id, name: 'Engineering' }),
        floorWithDepartment,
      );
      const hire = async (name: string) =>
        valueIn(
          await office.run('staff.hire', {
            floorId: floor.id,
            departmentId: departments[0].id,
            agentTypeId: 'software-engineer',
            name,
          }),
          created,
        ).id;
      const ada = await hire('Ada');
      const rui = await hire('Rui');
      const start = async (staffId: string) =>
        valueIn(
          await office.run('tasks.create', {
            floorId: floor.id,
            prompt: 'hello there',
            target: { kind: 'person', staffId },
            finishOnItsOwn: false,
          }),
          started,
        ).task.id;

      // Act
      const adaPrompt = await systemPromptOf(await start(ada));
      const ruiPrompt = await systemPromptOf(await start(rui));

      // Assert
      const split = (prompt: string) => {
        const at = prompt.indexOf(WHO_YOU_ARE);
        return { shared: prompt.slice(0, at), own: prompt.slice(at) };
      };
      expect({
        bothHaveIt: [adaPrompt, ruiPrompt].map((prompt) => prompt.includes(WHO_YOU_ARE)),
        samePrefix: split(adaPrompt).shared === split(ruiPrompt).shared,
        sharedNamesNobody: ['Ada', 'Rui'].some((name) => split(adaPrompt).shared.includes(name)),
        adaIs: split(adaPrompt).own.includes('You are Ada,'),
        ruiIs: split(ruiPrompt).own.includes('You are Rui,'),
        adaNotRui: split(adaPrompt).own.includes('Rui'),
      }).toEqual({
        bothHaveIt: [true, true],
        samePrefix: true,
        sharedNamesNobody: false,
        adaIs: true,
        ruiIs: true,
        adaNotRui: false,
      });
    });

    it('resumes a running task’s session with the new system prompt after its agent type was edited', async () => {
      // Arrange
      await office.start();
      // The first turn says its reply and runs on until the test ends it, so the message below is sent while it runs.
      const endOfTurn = join(office.project, 'end-of-turn');
      const harness = valueIn(
        await office.run(
          'harnesses.create',
          fakeHarness('Fake', { FAKE_ACP_HOLD_FILE: endOfTurn }),
        ),
        created,
      );
      await office.run('settings.update', { officeHarnessId: harness.id });
      const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
      const { departments } = valueIn(
        await office.run('departments.add', { floorId: floor.id, name: 'Engineering' }),
        floorWithDepartment,
      );
      const ada = valueIn(
        await office.run('staff.hire', {
          floorId: floor.id,
          departmentId: departments[0].id,
          agentTypeId: 'software-engineer',
          name: 'Ada',
        }),
        created,
      ).id;
      const taskId = valueIn(
        await office.run('tasks.create', {
          floorId: floor.id,
          prompt: 'hello there',
          target: { kind: 'person', staffId: ada },
          finishOnItsOwn: false,
        }),
        started,
      ).task.id;
      const before = await systemPromptOf(taskId);
      const replies = async () =>
        (await office.transcript(taskId)).flatMap((entry) =>
          entry.kind === 'agent' && 'text' in entry ? [entry.text] : [],
        );
      await vi.waitFor(async () => expect(await replies()).toHaveLength(1), {
        timeout: 4_500,
        interval: 10,
      });

      // Act
      await office.run('agentTypes.update', {
        agentTypeId: 'software-engineer',
        title: 'Software Engineer',
        instructions: 'Always answer in haiku.',
        defaultRunMode: 'manual',
      });
      await office.run('tasks.send', { taskId, text: 'and now?', attachments: [] });
      await writeFile(endOfTurn, '');
      await vi.waitFor(async () => expect(await replies()).toHaveLength(2), {
        timeout: 4_500,
        interval: 10,
      });

      // Assert
      const [, second] = await replies();
      expect({
        beforeHadIt: before.includes('Always answer in haiku.'),
        afterHasIt: second?.includes('Always answer in haiku.'),
      }).toEqual({ beforeHadIt: false, afterHasIt: true });
    });

    it('opens a task’s session with its agent type as edited while the session was opening', async () => {
      // Arrange
      await office.start();
      // The agent holds the session it was asked for until the test lets it open.
      const opening = join(office.project, 'open-the-session');
      const harness = valueIn(
        await office.run(
          'harnesses.create',
          fakeHarness('Fake', { FAKE_ACP_NEW_HOLD_FILE: opening }),
        ),
        created,
      );
      await office.run('settings.update', { officeHarnessId: harness.id });
      const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
      const { departments } = valueIn(
        await office.run('departments.add', { floorId: floor.id, name: 'Engineering' }),
        floorWithDepartment,
      );
      const ada = valueIn(
        await office.run('staff.hire', {
          floorId: floor.id,
          departmentId: departments[0].id,
          agentTypeId: 'software-engineer',
          name: 'Ada',
        }),
        created,
      ).id;
      const taskId = valueIn(
        await office.run('tasks.create', {
          floorId: floor.id,
          prompt: 'hello there',
          target: { kind: 'person', staffId: ada },
          finishOnItsOwn: false,
        }),
        started,
      ).task.id;
      await vi.waitFor(() => expect(existsSync(`${opening}.asked`)).toBe(true), {
        timeout: 4_500,
        interval: 10,
      });

      // Act
      await office.run('agentTypes.update', {
        agentTypeId: 'software-engineer',
        title: 'Software Engineer',
        instructions: 'Always answer in haiku.',
        defaultRunMode: 'manual',
      });
      await writeFile(opening, '');
      const prompt = await systemPromptOf(taskId);

      // Assert
      expect(prompt).toContain('Always answer in haiku.');
    });
  });
});
