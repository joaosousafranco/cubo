import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { fakeHarness, OfficeTesting, valueIn } from '../../../test/OfficeTesting';

const created = z.object({ id: z.string() });
const started = z.object({ taskId: z.string() });

const APP_MD = `---
name: notes
title: Notes
description: Keeps the team's notes.
page: page.html
---
Keep the notes short.

## Count
Run: echo 3
State: yes
`;

const GRANTS = { page: true, lead: false, tools: false, automations: false, commands: [] };

describe('App changes (end to end with a real ACP agent process)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
    await office.start();
    const harness = valueIn(await office.run('harnesses.create', fakeHarness('Fake')), created);
    await office.run('settings.update', { officeHarnessId: harness.id });
    await office.run('agentTypes.create', {
      title: 'Aardvark',
      description: 'Makes apps',
      harnessId: harness.id,
      defaultRunMode: 'yolo',
    });
  });

  afterEach(async () => {
    await office.dispose();
  });

  it('changes an app with an agent: a task on the app’s floor that edits its folder', async () => {
    // Arrange
    const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
    const folder = join(office.project, '.cubo', 'apps', 'notes');
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, 'APP.md'), APP_MD);
    await writeFile(join(folder, 'page.html'), '<h1>Notes</h1>');
    const app = valueIn(
      await office.run('apps.install', { floorId: floor.id, folder, grants: GRANTS }),
      created,
    );

    // Act
    const { taskId } = valueIn(
      await office.run('apps.change', { appId: app.id, request: 'Count the notes twice' }),
      started,
    );
    const task = office.task(taskId);

    // Assert
    expect({
      floorId: task?.floorId,
      request: task?.prompt.includes('Count the notes twice'),
      folder: task?.prompt.includes(`\`${folder}\``),
    }).toEqual({ floorId: floor.id, request: true, folder: true });
  }, 30_000);

  it('refuses to change an app that is not installed', async () => {
    // Act
    const result = await office.run('apps.change', { appId: 'no-such-app', request: 'Shorter' });

    // Assert
    expect(result).toEqual({
      ok: false,
      failure: expect.objectContaining({ name: 'AppNotFoundFailure' }),
    });
  });
});
