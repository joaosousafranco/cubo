// Full-viewport shots (1440x900 at 2x, light theme) of an agent deciding to repeat a job, for series-09. Run after reset-series3.sh repeat, from $DEMO_DIR/scripts.
import { launch, token, base, snapshot } from './lib.mjs';
const D = process.env.DEMO_DIR; const S = `${D}/shots`;
const b = await launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'light' });
const p = await ctx.newPage();
const hide = (which) => p.evaluate((which) => { for (const t of which) { for (const el of [...document.querySelectorAll('*')].filter((e) => e.children.length === 0 && e.textContent.trim().startsWith(t))) { let n = el; while (n.parentElement && n.parentElement.children.length === 1) n = n.parentElement; n.style.visibility = 'hidden'; } } }, which);
const unhide = () => p.evaluate(() => document.querySelectorAll('*').forEach((e) => { if (e.style.visibility === 'hidden') e.style.visibility = ''; }));
const shot = (n) => p.screenshot({ path: `${S}/P-${n}.png` });
const floor = (await snapshot()).floors.find((f) => f.name === 'Launch');
await p.goto(`${base}/floors/${floor.id}?token=${token}`);
await p.getByRole('button', { name: 'New task' }).waitFor();
await p.waitForTimeout(2000);
await hide(['Visitors', 'The wall']); await shot('idle'); await unhide();
await p.getByRole('button', { name: 'New task' }).click();
await p.getByPlaceholder(/Describe the task/).fill('Check the comments on the launch post every two hours and reply');
await p.getByText('A specific person', { exact: true }).click();
await p.waitForTimeout(500);
await p.locator('[role=dialog] select').nth(1).selectOption({ index: await p.evaluate(() => [...document.querySelectorAll('[role=dialog] select')[1].options].findIndex((o) => o.text.includes('Dale Carnegie'))) });
await p.waitForTimeout(600);
await shot('newtask');
await p.getByRole('button', { name: /^Give (task|to)/ }).click();
const seen = new Set();
for (let i = 0; i < 120; i++) {
  await p.waitForTimeout(500); const txt = await p.evaluate(() => document.body.innerText);
  if (!seen.has('approval') && /Run a check before each scheduled run/.test(txt)) { seen.add('approval'); await p.waitForTimeout(600); await hide(['Visitors']); await shot('approval'); await unhide(); console.log('approval'); await p.getByRole('button', { name: 'Allow', exact: true }).first().click(); }
  if (/every 2 h|every 2 hours|Repeats every|next round in/i.test(txt)) { console.log('repeat visible', i); break; }
}
await p.waitForTimeout(1500);
await hide(['Visitors']); await shot('floor'); await unhide();
await p.getByText('Board', { exact: true }).first().click(); await p.waitForTimeout(1500);
await hide(['Visitors']); await shot('board'); await unhide();
const task = (await snapshot()).tasks.at(-1);
await p.goto(`${base}/floors/${floor.id}/tasks/${task.id}?token=${token}`); await p.waitForTimeout(2500);
await shot('bar');
await p.getByRole('button', { name: 'Run now' }).click();
await p.waitForTimeout(9000);
await shot('bar-round');
await p.getByText('Conversation', { exact: true }).first().click(); await p.waitForTimeout(1500);
await shot('round');
await b.close();
