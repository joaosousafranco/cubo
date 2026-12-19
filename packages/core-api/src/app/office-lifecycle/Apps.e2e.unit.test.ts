import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';

const created = z.object({ id: z.string() });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });
const ran = z.object({ ok: z.boolean(), output: z.string(), note: z.string().optional() });

describe('Apps (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    await office.dispose();
  });

  it('runs a page’s command with its input as CUBO_INPUT, and starts one lead task with what it printed', async () => {
    // Arrange
    await office.start();
    const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
    await office.run('settings.update', { officeHarnessId: harness.id });
    const lead = valueIn(
      await office.run('agentTypes.create', {
        title: 'Lead',
        harnessId: harness.id,
        defaultRunMode: 'yolo',
      }),
      created,
    );
    const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
    const withDepartment = valueIn(
      await office.run('departments.add', { floorId: floor.id, name: 'Product' }),
      floorWithDepartment,
    );
    await office.run('staff.hire', {
      floorId: floor.id,
      departmentId: withDepartment.departments[0].id,
      agentTypeId: lead.id,
      name: 'Margaret',
    });
    const folder = join(office.project, '.cubo', 'apps', 'cards');
    await mkdir(folder, { recursive: true });
    await writeFile(
      join(folder, 'start.mjs'),
      "process.stdout.write(`Lead card ${process.env.CUBO_INPUT}\\nWhen it is done run: done ${process.env.CUBO_INPUT}`);\n",
    );
    await writeFile(
      join(folder, 'APP.md'),
      [
        '---',
        'name: cards',
        'title: Cards',
        'description: Cards to build.',
        `lead: ${lead.id}`,
        '---',
        'Lead the card.',
        '## Start',
        `Run: "${process.execPath}" .cubo/apps/cards/start.mjs`,
        'Lead: yes',
      ].join('\n'),
    );
    const app = valueIn(
      await office.run('apps.install', {
        floorId: floor.id,
        folder,
        grants: { page: false, lead: true, tools: false, automations: false, commands: ['start'] },
      }),
      created,
    );
    const input = 'card-7; touch pwned';

    // Act
    const run = valueIn(
      await office.run('apps.run', { appId: app.id, command: 'start', floorId: floor.id, input }),
      ran,
    );
    const tooLong = await office.run('apps.run', {
      appId: app.id,
      command: 'start',
      floorId: floor.id,
      input: 'x'.repeat(201),
    });

    // Assert
    const tasks = office.tasks().filter((task) => task.startedByApp === app.id);
    expect({
      run,
      tasks: tasks.length,
      agentTypeId: tasks[0]?.agentTypeId,
      prompt: tasks[0]?.prompt,
      pwned: existsSync(join(office.project, 'pwned')),
      tooLong: tooLong.ok,
    }).toEqual({
      run: {
        ok: true,
        output: `Lead card ${input}\nWhen it is done run: done ${input}`,
        note: `Started its lead: task ${tasks[0]?.id}.`,
      },
      tasks: 1,
      agentTypeId: lead.id,
      prompt: expect.stringContaining(
        `The user asks:\nLead card ${input}\nWhen it is done run: done ${input}`,
      ),
      pwned: false,
      tooLong: false,
    });
  }, 30_000);
});
