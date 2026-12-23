// The three scenes. Each starts from a state prepared by `zsh reset.sh` (+ prep.mjs for clips B and C).
import { Take } from './rec.mjs';

const TASK = 'Let customers apply a discount code at checkout';

/** Opens New task, types the task, picks Ada Lovelace, balanced run mode, and gives it. */
async function giveTask(t, { text = TASK, personLabel = /Ada Lovelace/ } = {}) {
  const p = t.page;
  await t.click(p.getByRole('button', { name: 'New task' }));
  await t.hold(300);
  await t.type(p.getByPlaceholder(/Describe the task/), text, 20);
  await t.hold(300);
  await t.click(p.getByText('A specific person', { exact: true }));
  await t.hold(300);
  await t.click(p.getByRole('button', { name: /^Give (task|to)/ }));
  t.ffStart();
  await t.untilWorking();
  t.ffEnd(4);
}

/** The 30-second tour: team, task, delegation, approval, review desk. */
export async function demo() {
  const t = new Take('demo-30s');
  const p = await t.open();
  await t.caption('A team of agents with roles, working on your computer');
  await t.hold(2400);
  await t.caption('Give the team a task', 'top');
  await giveTask(t);
  await t.caption('The product owner hands work to colleagues');
  await t.moveTo(900, 420, 20);
  // The product owner works, then hands the build and the review out; wait for the engineer's approval to show up.
  await p.getByRole('button', { name: 'Allow', exact: true }).waitFor({ timeout: 60000 });
  await t.hold(500);
  await t.caption('Only what needs you reaches you');
  await t.hold(1100);
  await t.click(p.getByRole('button', { name: 'Allow', exact: true }));
  await t.hold(600);
  await t.caption('Finished work waits at the review desk');
  const open = p.getByText('Open in Review').first();
  await open.waitFor({ timeout: 60000 });
  await t.hold(900);
  await t.click(open);
  await t.hold(1800);
  await p.mouse.wheel(0, 300);
  await t.hold(900);
  await t.caption('Merge it, open a pull request, or keep the branch', 'top');
  await t.moveTo(1000, 640, 20);
  await t.hold(1500);
  await t.caption('');
  await t.hold(500);
  await t.click(p.getByRole('button', { name: 'More' }).first());
  await t.click(p.getByRole('menuitem', { name: 'Harnesses' }).or(p.getByRole('link', { name: 'Harnesses' })).first());
  await t.caption('Any ACP harness: Claude Code, Gemini CLI, Codex, OpenCode, Goose or your own');
  await t.hold(3200);
  await t.caption('Local · Free · Apache-2.0');
  await t.hold(2200);
  return t.finish();
}

/** Clip A: give a team a task. */
export async function clipTeam() {
  const t = new Take('clip-team-task');
  const p = await t.open();
  await t.caption('Five roles on one floor');
  await t.hold(2600);
  await t.caption('Give the team a task', 'top');
  await giveTask(t);
  await t.caption('The product owner hands work to colleagues');
  await t.moveTo(900, 420, 20);
  await p.getByText(/hands .* to Grace Hopper/).and(p.locator(':visible')).first().waitFor({ timeout: 60000 });
  await t.hold(6500);
  return t.finish();
}

/** Clip B: the review desk (the work is already finished when the clip starts). */
export async function clipReview() {
  const t = new Take('clip-review-desk');
  const p = await t.open();
  await t.caption('Finished work comes to you');
  await t.hold(2000);
  await t.click(p.getByText('Open in Review').first());
  await t.caption('A summary, and the checks the floor ran');
  await t.hold(2600);
  await p.mouse.wheel(0, 320);
  await t.hold(500);
  await t.click(p.getByText('src/checkout/applyDiscount.ts', { exact: true }));
  await t.caption('The diff, with line comments', 'top');
  await t.hold(900);
  await p.mouse.wheel(0, 330);
  await t.hold(2400);
  await p.mouse.wheel(0, 1200);
  await t.caption('Merge it, open a pull request, or keep the branch', 'top');
  await t.moveTo(960, 560, 20);
  await t.hold(2800);
  return t.finish();
}

/** Clip C: the attention center (one approval and one piece of work to review wait). */
export async function clipAttention() {
  const t = new Take('clip-attention-center');
  const p = await t.open();
  await t.caption('Agents work on their own until something needs you');
  await t.hold(2800);
  await t.caption('One bell, across every floor');
  await t.click(p.getByRole('button', { name: /^Attention/ }));
  await t.hold(2600);
  await t.caption('Decide: approvals, questions and work to review');
  await t.hold(3200);
  await t.click(p.getByText(/^Updates/).first());
  await t.caption('Updates and Health are for reading later');
  await t.hold(2800);
  await t.click(p.getByText(/^Decide/).first());
  await t.caption('Answer in one click');
  await t.hold(1200);
  await t.click(p.getByRole('button', { name: 'Allow', exact: true }).first());
  await t.hold(2600);
  return t.finish();
}

import { debugShot } from './rec.mjs';
const D = process.env.DEMO_DIR;
if (!D) throw new Error('Set DEMO_DIR to the private folder reset.sh printed (see ../README.md).');
const which = process.argv[2];
const scenes = { demo, clipTeam, clipReview, clipAttention };
if (which) { try { console.log(await scenes[which]()); } catch (e) { await debugShot(`${D}/fail.png`); console.error(String(e).slice(0, 400)); process.exit(1); } }
