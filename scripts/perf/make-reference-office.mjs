#!/usr/bin/env node
// biome-ignore-all lint/suspicious/noConsole: a command-line script prints its report.
// Writes scripts/perf/fixtures/reference-office: a synthetic office data folder the performance scripts measure.
// It holds 3 floors, 30 tasks (20 closed, with transcripts of 50 to 2,000 entries), 40 notices and the built-in skills.
// Everything in it is made up here: no real data. Run it again only when the office's data format changes, and commit
// the result. The closed tasks' transcripts are not part of it: scripts/perf/fixtures/closed-transcripts.json names
// them, and copyReferenceOffice() writes them (lib/transcripts.mjs). Usage: npm run build && node
// scripts/perf/make-reference-office.mjs
import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  bootOffice,
  CLOSED_TRANSCRIPTS,
  makeProject,
  PROJECT_NAMES,
  placeholdersFor,
  REFERENCE_OFFICE,
  ROOT,
  swapInJsonFiles,
  waitFor,
} from './lib/office.mjs';
import { FAKE_HARNESS_ID } from '../lib/fake-office-home.mjs';
import { sentence, transcriptPath } from './lib/transcripts.mjs';

const TASKS_PER_FLOOR = 10;
const CLOSED = 20;
const NOTICES = 40;
const SMALLEST = 50;
const LARGEST = 2_000;
/** Data the office makes again on its own, or that only this run needs: never part of the fixture. */
const LEFT_OUT = new Set(['token', 'checkpoints']);

const { noticeSchema } = await import(
  pathToFileURL(join(ROOT, 'packages/contract/dist/contract/Notices.js')).href
);

const PEOPLE = ['Ada', 'Grace', 'Alan', 'Edsger', 'Barbara', 'Donald'];
function noticeFor(index, task, start) {
  const base = {
    id: randomUUID(),
    at: new Date(start + index * 60_000).toISOString(),
    read: index % 3 !== 0,
  };
  const kinds = [
    {
      kind: 'taskOutcome',
      taskId: task.id,
      title: task.title,
      outcome: 'assigned',
      agentTypeId: task.agentTypeId,
    },
    {
      kind: 'told',
      taskId: task.id,
      title: task.title,
      action: 'Run the tests',
      actionKind: 'run',
      count: 1 + (index % 4),
    },
    { kind: 'needsYou', taskId: task.id, title: task.title, question: sentence(index, 10) },
  ];
  return noticeSchema.parse({ ...base, ...kinds[index % kinds.length] });
}

async function removeLeftOut(folder) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (LEFT_OUT.has(entry.name)) await rm(path, { recursive: true, force: true });
    else if (entry.isDirectory()) await removeLeftOut(path);
  }
}

const root = await mkdtemp(join(tmpdir(), 'cubo-reference-'));
const dataDir = join(root, 'data');
const tasks = [];
try {
  const projects = Object.fromEntries(
    PROJECT_NAMES.map((name) => [name, join(root, 'projects', name)]),
  );
  for (const path of Object.values(projects)) await makeProject(path);

  let office;
  try {
    office = await bootOffice(dataDir);
    // bootOffice seeded the fake agent as the office harness; the people run on it.
    const harness = { id: FAKE_HARNESS_ID };
    const agentType = await office.run('agentTypes.create', {
      title: 'Developer',
      harnessId: harness.id,
      defaultRunMode: 'manual',
    });
    let personIndex = 0;
    for (const [name, path] of Object.entries(projects)) {
      const floor = await office.run('floors.open', { path, name });
      const withDepartment = await office.run('departments.add', {
        floorId: floor.id,
        name: 'Engineering',
      });
      const departmentId = withDepartment.departments[0].id;
      const people = [];
      for (let hire = 0; hire < 2; hire++) {
        people.push(
          await office.run('staff.hire', {
            floorId: floor.id,
            departmentId,
            agentTypeId: agentType.id,
            name: PEOPLE[personIndex++ % PEOPLE.length],
          }),
        );
      }
      for (let index = 0; index < TASKS_PER_FLOOR; index++) {
        const { task } = await office.run('tasks.create', {
          floorId: floor.id,
          prompt: `Task ${index + 1} on ${name}: ${sentence(index, 12)}`,
          target: { kind: 'person', staffId: people[index % people.length].id },
          finishOnItsOwn: false,
        });
        tasks.push({ id: task.id, floorId: floor.id, closed: false, agentTypeId: agentType.id });
        await waitFor(
          async () => {
            const snapshot = await (await office.get('/api/snapshot')).json();
            const view = snapshot.tasks.find((each) => each.id === task.id);
            if (view?.status !== 'idle' || view.turns < 1) return undefined;
            tasks.at(-1).title = view.title;
            return view;
          },
          { what: `task ${task.id} to finish its first turn` },
        );
      }
    }
    // The first 20, spread over the floors (7, 7 and 6): each floor keeps some open work.
    const toClose = tasks.filter((_, index) => index % TASKS_PER_FLOOR < 7).slice(0, CLOSED);
    for (const task of toClose) {
      task.closed = true;
      await office.run('tasks.close', { taskId: task.id });
    }
  } finally {
    await office?.stop();
  }

  // The closed tasks' transcripts, made up: 50 to 2,000 entries, spread evenly. Named here, written at copy time.
  const closed = tasks.filter((each) => each.closed);
  const start = Date.parse('2026-11-02T09:00:00.000Z');
  const manifest = closed.map((task, index) => ({
    floorId: task.floorId,
    taskId: task.id,
    entries: Math.round(SMALLEST + (index * (LARGEST - SMALLEST)) / (closed.length - 1)),
    start: new Date(start + index * 86_400_000).toISOString(),
  }));
  for (const task of closed)
    await rm(transcriptPath(dataDir, task.floorId, task.id), { force: true });

  // 40 notices: the ones the run made, then made-up ones about its tasks.
  const noticesPath = join(dataDir, 'global', 'notices.json');
  const made = JSON.parse(await readFile(noticesPath, 'utf8').catch(() => '[]'));
  const notices = [...made];
  for (let index = 0; notices.length < NOTICES; index++)
    notices.push(noticeFor(index, tasks[index % tasks.length], start));
  await writeFile(noticesPath, JSON.stringify(notices.slice(0, NOTICES), null, 2));

  await removeLeftOut(dataDir);
  await swapInJsonFiles(dataDir, placeholdersFor(projects));
  await rm(REFERENCE_OFFICE, { recursive: true, force: true });
  await cp(dataDir, REFERENCE_OFFICE, { recursive: true });
  await writeFile(CLOSED_TRANSCRIPTS, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(
    `Wrote ${REFERENCE_OFFICE}: ${PROJECT_NAMES.length} floors, ${tasks.length} tasks (${closed.length} closed), ${NOTICES} notices.`,
  );
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
