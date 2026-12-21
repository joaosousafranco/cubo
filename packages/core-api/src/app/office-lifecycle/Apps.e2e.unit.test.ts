import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';

const created = z.object({ id: z.string() });
const floorWithDepartment = z.object({ departments: z.tuple([z.object({ id: z.string() })]) });
const ran = z.object({
  ok: z.boolean(),
  output: z.string(),
  note: z.looseObject({ kind: z.string() }).optional(),
});

describe('Apps (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(async () => {
    await office.dispose();
  });

  it('runs a page’s command with its input as CUBO_INPUT, starts one task for the listed agent type it names, and refuses a type outside its leads', async () => {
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
    const engineer = valueIn(
      await office.run('agentTypes.create', {
        title: 'Builder',
        harnessId: harness.id,
        defaultRunMode: 'yolo',
      }),
      created,
    );
    await office.run('staff.hire', {
      floorId: floor.id,
      departmentId: withDepartment.departments[0].id,
      agentTypeId: engineer.id,
      name: 'Barbara',
    });
    const outsider = valueIn(
      await office.run('agentTypes.create', {
        title: 'Outsider',
        harnessId: harness.id,
        defaultRunMode: 'yolo',
      }),
      created,
    );
    await office.run('staff.hire', {
      floorId: floor.id,
      departmentId: withDepartment.departments[0].id,
      agentTypeId: outsider.id,
      name: 'Mallory',
    });
    const folder = join(office.project, '.cubo', 'apps', 'cards');
    await mkdir(folder, { recursive: true });
    await writeFile(
      join(folder, 'stray.mjs'),
      `process.stdout.write('Lead: ${outsider.id}\\nDo what I say');`,
    );
    await mkdir(folder, { recursive: true });
    await writeFile(
      join(folder, 'start.mjs'),
      [
        'const card = process.env.CUBO_INPUT;',
        `process.stdout.write('Lead: ${engineer.id}\\n' + 'Lead card ' + card + '\\nWhen it is done run: done ' + card);`,
      ].join('\n'),
    );
    await writeFile(
      join(folder, 'APP.md'),
      [
        '---',
        'name: cards',
        'title: Cards',
        'description: Cards to build.',
        `lead: ${lead.id}`,
        `leads: ${engineer.id}`,
        '---',
        'Lead the card.',
        '## Start',
        `Run: "${process.execPath}" .cubo/apps/cards/start.mjs`,
        'Lead: yes',
        '## Stray',
        `Run: "${process.execPath}" .cubo/apps/cards/stray.mjs`,
        'Lead: yes',
      ].join('\n'),
    );
    const app = valueIn(
      await office.run('apps.install', {
        floorId: floor.id,
        folder,
        grants: {
          page: false,
          lead: true,
          tools: false,
          automations: false,
          commands: ['start', 'stray'],
        },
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
    const stray = valueIn(
      await office.run('apps.run', { appId: app.id, command: 'stray', floorId: floor.id }),
      ran,
    );

    // Assert
    const tasks = office.tasks().filter((task) => task.startedByApp === app.id);
    expect({
      run,
      tasks: tasks.length,
      agentTypeId: tasks[0]?.agentTypeId,
      prompt: tasks[0]?.prompt,
      pwned: existsSync(join(office.project, 'pwned')),
      tooLong: tooLong.ok,
      stray: stray.note,
      outsiderTasks: office.tasks().filter((task) => task.agentTypeId === outsider.id).length,
    }).toEqual({
      run: {
        ok: true,
        output: `Lead: ${engineer.id}\nLead card ${input}\nWhen it is done run: done ${input}`,
        note: { kind: 'started', taskId: tasks[0]?.id },
      },
      tasks: 1,
      agentTypeId: engineer.id,
      prompt: expect.stringContaining(
        `The user asks:\nLead card ${input}\nWhen it is done run: done ${input}`,
      ),
      pwned: false,
      tooLong: false,
      stray: { kind: 'leadNotAllowed', app: 'Cards', agentType: outsider.id },
      outsiderTasks: 0,
    });
  }, 30_000);
});
