// node docs/videos/record.mjs <video> <language>      (video: overview giveTask team review library harnesses; language: en pt)
// Films one docs video from the real console running on the throwaway demo office (see README.md: DEMO_DIR, start-office.sh).
// The words on screen are the captions of plans/<video>.<language>.json; the buttons are named by the console's own texts.
import { debugShot } from '../marketing/videos/recording/rec.mjs';
import { DocsTake } from './lib/DocsTake.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';

const D = process.env.DEMO_DIR;
const PERSON = 'Ada Lovelace';

/** Waits for `predicate` (sync or async) to hold; fails with a clear message after `ms`, so make.sh never hangs. */
const WAIT_LIMIT_MS = 120000;
async function until(t, predicate, what, ms = WAIT_LIMIT_MS) {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Gave up after ${ms / 1000} s waiting for ${what}`);
    await t.hold(250);
  }
}

/** A tab of the library: the first text of that name on the page, which is the tab strip's. */
const tab = (t, key) => t.page.getByText(t.label(key), { exact: true }).first();

/** Opens a page of the bar's More menu, or its link when the bar has room for it. */
async function openMore(t, key) {
  const p = t.page;
  await t.click(p.getByRole('button', { name: t.label('nav.more') }).first());
  await t.click(p.getByRole('menuitem', { name: t.label(key) }));
}

/** New task, typed, sent to a person; the wait for the office to find them is played faster. */
async function giveTask(t, text, { captions } = {}) {
  const p = t.page;
  await t.click(p.getByRole('button', { name: t.label('floor.newTask') }).first());
  await t.hold(400);
  await captions?.typing?.();
  await t.type(p.getByRole('textbox').first(), text, 22);
  await t.hold(400);
  await captions?.sendTo?.();
  await t.click(p.getByText(t.label('dialogs.newTask.toType'), { exact: true }));
  await t.hold(900);
  await t.click(p.getByText(t.label('dialogs.newTask.toPerson'), { exact: true }));
  await t.hold(900);
  await captions?.give?.();
  await t.click(p.getByRole('button', { name: t.label('check.submitAssign', { name: PERSON }) }));
  await t.untilVoiceDone(); // the line being spoken ends before the wait is played faster
  t.ffStart();
  await t.untilWorking();
  t.ffEnd(4);
}

const clickAllow = (t) => t.click(t.page.getByRole('button', { name: t.label('attention.allow'), exact: true }).first());

/** A tab of the attention center (its title may carry a count). */
const attentionTab = (t, key) => {
  const name = new RegExp(`^${t.label(key)}`);
  return t.page.getByRole('tab', { name }).or(t.page.getByRole('radio', { name })).or(t.page.getByRole('button', { name })).first();
};

/** The bell, which opens the attention center. */
const bell = (t) => t.page.getByRole('button', { name: new RegExp(`^${t.label('attention.title')}`) });

const scenes = {
  async overview(t) {
    const p = t.page;
    const folder = `${D}/demo/${t.captions.folder}`;
    const snapshot = async () => (await import('../marketing/videos/recording/lib.mjs')).snapshot();
    // 1. A folder becomes a floor.
    await t.say(0, 'top');
    await t.read();
    await t.click(p.getByRole('button', { name: t.label('empty.action') }));
    await t.hold(1200);
    await t.click(p.getByRole('button', { name: t.captions.folder, exact: true }));
    await t.hold(1200);
    await t.click(p.getByRole('button', { name: t.label('dialogs.addFloor.open'), exact: true }));
    // 2. The interview: what the office found, and its questions.
    await p.getByText(t.label('interview.found'), { exact: true }).waitFor({ timeout: 60000 });
    await t.say(1, 'top');
    await t.read(600);
    const answers = p.locator('textarea, input[type="text"]');
    await t.type(answers.nth(0), t.captions.answer1, 30);
    await t.type(answers.nth(1), t.captions.answer2, 30);
    await t.hold(400);
    await t.click(p.getByRole('button', { name: t.label('interview.propose') }));
    // 3. The proposal: people, departments and a loop.
    await p.getByText(t.label('interview.team'), { exact: true }).waitFor({ timeout: 60000 });
    await t.say(2, 'top');
    await t.hold(1500);
    await p.mouse.move(640, 400);
    await p.mouse.wheel(0, 380);
    await t.read(1200);
    // 4. Set up the floor.
    await t.say(3);
    await t.click(p.getByRole('button', { name: t.label('interview.setUp') }));
    await t.hold(2500);
    await t.read(1500);
    // 5. One task, let the office decide.
    await t.say(4, 'top');
    await t.click(p.getByRole('button', { name: t.label('floor.newTask') }).first());
    await t.hold(500);
    await t.type(p.getByRole('textbox').first(), t.captions.task, 22);
    await t.hold(400);
    await t.click(p.getByText(t.label('dialogs.newTask.toAuto'), { exact: true }));
    await t.hold(900);
    await t.read();
    await t.click(p.getByRole('button', { name: t.label('dialogs.newTask.submit'), exact: true }));
    // 6. The lead delegates; nobody of the type is free, so someone is hired.
    await t.say(5);
    await until(t, async () => (await snapshot()).staff.find((person) => person.autoHired && person.agentTypeId === 'documentation-producer'), 'the hired person');
    await t.read(600);
    await t.click(p.getByText(t.label('floor.board'), { exact: true }).first()); // the Office board shows "just hired" and the lead working
    await t.hold(3500);
    // 7. The work reaches review.
    await t.say(6);
    await t.click(p.getByRole('link', { name: t.label('nav.review') }).first());
    await t.read(600);
    await t.hold(3000);
    // 8. The automations: the loop the interview set up.
    await t.click(p.getByRole('link', { name: t.label('nav.tasks') }).first());
    await t.click(p.getByText(t.label('automations.tab'), { exact: true }).first());
    await t.say(7, 'top');
    await t.read(1500);
    // 9. Another one, on a trigger.
    await t.click(p.getByRole('button', { name: t.label('automations.add') }));
    await t.say(8, 'top');
    await t.type(p.getByLabel(t.label('automations.instruction')), t.captions.instruction, 20);
    await p.getByLabel(t.label('automations.trigger')).selectOption({ label: t.label('automations.triggers.files') });
    await t.hold(600);
    await t.type(p.getByLabel(t.label('automations.paths')), t.captions.paths, 40);
    await p.getByLabel(t.label('automations.every')).fill('');
    await t.type(p.getByLabel(t.label('automations.every')), '1', 40);   // looks every minute; the form starts at an hour
    await t.hold(900);
    await t.read();
    await t.click(p.getByRole('button', { name: t.label('automations.create'), exact: true }));
    // 10. A file is dropped in the folder; the office starts a task by itself.
    await t.hold(3000);
    // the first round, which runs when it is created, ends before the file arrives
    await until(t, async () => !(await snapshot()).tasks.some((task) => task.status === 'working'), 'no task to be working');
    await t.say(9, 'top');
    await t.read(); // the line ends before the real wait, which is then played faster under the caption saying so
    // The real wait is played faster: the trigger's first look (the files as they are), then the file arrives, then the
    // next look finds it and starts a round. Nothing about the clock or the trigger is faked.
    const filesTask = async () => (await snapshot()).tasks.find((task) => task.repeat?.trigger?.kind === 'files');
    t.ffStart();
    await until(t, async () => ((await filesTask())?.repeat?.rounds?.length ?? 0) >= 1, 'the files trigger to look at the folder');
    mkdirSync(`${folder}/messages`, { recursive: true });
    writeFileSync(`${folder}/${t.captions.message}`, t.captions.messageText);
    await until(t, async () => ((await filesTask())?.repeat?.runs ?? 0) >= 1, 'the files trigger to start a round');
    t.ffEnd(24);
    await t.hold(4000);
    // 11. Close.
    await t.caption('');
    await t.say(10);
    await t.read();
  },

  async giveTask(t) {
    const p = t.page;
    await t.say(0);
    await t.read(1500);
    await t.say(1, 'top');
    await giveTask(t, t.captions.task, {
      captions: {
        typing: async () => { await t.say(2, 'top'); },
        sendTo: async () => { await t.say(3, 'top'); await t.hold(1600); },
        give: async () => { await t.say(4, 'top'); await t.moveTo(940, 120, 20); await t.hold(1800); },
      },
    });
    await t.say(5);
    await t.read(1500);
    await t.click(p.getByRole('link', { name: t.label('nav.tasks') }).first());
    await t.say(6);
    await t.read(1500);
    await t.click(p.getByText(t.captions.title).first());
    await t.say(7, 'top');
    await t.read(1500);
    await t.click(p.getByText(t.label('drawer.conversation'), { exact: true }).first());
    await t.say(8, 'top');
    await p.mouse.wheel(0, 500);
    await t.read(1500);
    await t.say(9);
    await t.read(1500);
  },

  async team(t) {
    const p = t.page;
    await t.say(0);
    await t.read();
    await t.say(1);
    await t.hold(2500);
    await t.say(2, 'top');
    await t.hold(2800);
    await t.click(p.getByRole('button', { name: t.label('floor.hire'), exact: true }).last());
    await t.hold(1000);
    await t.say(3, 'top');
    await t.hold(1500);
    const types = p.getByRole('combobox', { name: t.label('dialogs.hire.agentType') });
    await t.click(types);
    await types.selectOption({ label: t.captions.hireType });
    await t.hold(2800);
    await t.click(p.getByRole('button', { name: t.label('dialogs.hire.confirm'), exact: true }));
    await t.hold(1200);
    await t.say(4);
    await t.read(1200);
    await p.keyboard.press('Escape');
    await t.hold(600);
    await t.click(p.getByText(t.label('floor.office'), { exact: true }).first());
    await t.say(5, 'top');
    await giveTask(t, t.captions.task);
    await t.say(6);
    await t.moveTo(900, 420, 20);
    await p.getByRole('button', { name: t.label('attention.allow'), exact: true }).first().waitFor({ timeout: 90000 });
    await t.read(2500);
    await t.click(p.getByText(t.label('floor.board'), { exact: true }).first());
    await t.say(7);
    await t.hold(1500);
    await t.click(p.getByText(t.captions.engineer).first());
    await t.say(8);
    await t.read(2000);
    await t.say(9);
    await t.read();
  },

  async review(t) {
    const p = t.page;
    await t.say(0);
    await t.read();
    await t.say(1);
    await t.click(bell(t));
    await t.read();
    await t.say(2);
    await t.read(1500);
    await t.say(3);
    await t.hold(800);
    await clickAllow(t);
    await t.hold(1500);
    await t.say(4);
    await t.click(attentionTab(t, 'attention.updates'));
    await t.read();
    await t.click(attentionTab(t, 'attention.decide'));
    await t.say(5);
    await t.hold(1200);
    const open = p.getByText(t.label('attention.openReview')).last(); // the discount-code packet is listed after the shipping banner
    await open.waitFor({ timeout: 90000 });
    await t.click(open);
    await t.say(6);
    await t.read(1500);
    await p.mouse.wheel(0, 320);
    await t.hold(500);
    await t.click(p.getByText(t.captions.file, { exact: true }));
    await t.say(7, 'top');
    await t.hold(900);
    await p.mouse.wheel(0, 330);
    await t.read(1500);
    await p.mouse.wheel(0, 1200);
    await t.say(8, 'top');
    await t.moveTo(960, 560, 20);
    await t.read();
    await t.say(9, 'top');
    await t.read();
  },

  async library(t) {
    const p = t.page;
    await t.say(0);
    await t.click(p.getByRole('link', { name: t.label('nav.library') }).first());
    await t.read();
    await t.say(1);
    await p.mouse.move(700, 400);
    await p.mouse.wheel(0, 260);
    await t.read();
    await p.mouse.wheel(0, -400);
    await t.say(2);
    await t.moveTo(1140, 121, 25);
    await t.read();
    await t.click(tab(t, 'library.tabRules'));
    await t.say(3);
    await t.read();
    await t.click(p.getByRole('button', { name: t.label('rules.addInstruction') }));
    await t.say(4);
    await t.type(p.getByPlaceholder(t.label('rules.title'), { exact: true }), t.captions.ruleTitle, 30);
    await t.type(p.getByRole('textbox').last(), t.captions.rule, 24);
    await t.hold(800);
    await t.click(p.getByRole('button', { name: t.label('rules.save') }));
    await t.read();
    await t.click(tab(t, 'library.tabConnections'));
    await t.say(5);
    await t.read();
    await t.click(tab(t, 'library.tabApps'));
    await t.say(6);
    await t.read();
    await t.click(p.getByRole('link', { name: t.label('nav.floor') }).first());
    await t.say(7);
    await t.hold(1500);
    await t.moveTo(1000, 560, 30);
    await t.read(2000);
    await t.say(8);
    await t.read();
  },

  async harnesses(t) {
    const p = t.page;
    await t.say(0);
    await t.read();
    await openMore(t, 'nav.harnesses');
    await t.say(1);
    await t.read();
    await t.say(2);
    await t.click(p.getByRole('button', { name: t.label('harnesses.create') }));
    await t.read(1000);
    await t.say(3);
    await t.type(p.getByLabel(t.label('harnesses.name'), { exact: true }).first(), t.captions.harnessName, 40);
    await t.type(p.getByLabel(t.label('harnesses.command'), { exact: true }).first(), t.captions.harnessCommand, 30);
    await t.read();
    await t.click(p.getByRole('button', { name: t.label('dialogs.cancel') }).first());
    await t.say(4);
    await t.click(p.getByRole('button', { name: t.label('harnesses.probe') }).nth(5));
    await t.read(2500);
    await t.say(5);
    await p.mouse.wheel(0, 500);
    await t.read();
    await openMore(t, 'nav.usage');
    await t.say(6);
    await t.read(1500);
    await t.say(7);
    await t.read();
  },
};

const [id, language] = process.argv.slice(2);
if (!scenes[id] || !['en', 'pt'].includes(language)) {
  console.error('usage: node docs/videos/record.mjs <video> <en|pt>');
  process.exit(1);
}
try {
  const t = await DocsTake.create(id, language);
  await t.open();
  await scenes[id](t);
  console.log(await t.finish());
} catch (error) {
  await debugShot(`${D}/fail.png`);
  console.error(String(error).slice(0, 600));
  process.exit(1);
}
