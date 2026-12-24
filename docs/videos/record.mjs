// node docs/videos/record.mjs <video> <language>      (video: overview giveTask team review library harnesses; language: en pt)
// Films one docs video from the real console running on the throwaway demo office (see README.md: DEMO_DIR, start-office.sh).
// The words on screen are the captions of plans/<video>.<language>.json; the buttons are named by the console's own texts.
import { debugShot } from '../marketing/videos/recording/rec.mjs';
import { DocsTake } from './lib/DocsTake.mjs';

const D = process.env.DEMO_DIR;
const PERSON = 'Ada Lovelace';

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
    await t.say(0);
    await t.read();
    await t.say(1);
    await t.moveTo(600, 300, 30);
    await t.read();
    await t.say(2, 'top');
    await giveTask(t, t.captions.task);
    await t.say(3);
    await t.moveTo(900, 420, 20);
    await p.getByRole('button', { name: t.label('attention.allow'), exact: true }).first().waitFor({ timeout: 90000 });
    await t.read(1500);
    await t.say(4);
    await t.hold(1200);
    await clickAllow(t);
    await t.hold(600);
    await t.say(5);
    const open = p.getByText(t.label('attention.openReview')).first();
    await open.waitFor({ timeout: 90000 });
    await t.read();
    await t.click(open);
    await t.say(6);
    await t.read(1500);
    await p.mouse.wheel(0, 320);
    await t.hold(600);
    await t.say(7, 'top');
    await p.mouse.wheel(0, 1200);
    await t.moveTo(960, 560, 20);
    await t.read();
    await t.caption('');
    await openMore(t, 'nav.harnesses');
    await t.say(8);
    await t.read(1500);
    await t.say(9);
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
