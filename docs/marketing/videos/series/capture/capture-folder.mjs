// Full-viewport shots (1440x900 at 2x, light theme) of the "Fit-out" floor (a plain folder, no git) for series-03. Run after reset-series.sh.
import { launch, token, base, cmd, snapshot } from './lib.mjs';
const D = process.env.DEMO_DIR; const S = `${D}/shots`;
const b = await launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'light' });
const p = await ctx.newPage();
const hide = (which) => p.evaluate((which) => { for (const t of which) { for (const el of [...document.querySelectorAll('*')].filter((e) => e.children.length === 0 && e.textContent.trim().startsWith(t))) { let n = el; while (n.parentElement && n.parentElement.getBoundingClientRect().width <= (t === 'Visitors' ? 205 : 335) && n.parentElement.getBoundingClientRect().left < 300) n = n.parentElement; const r = n.getBoundingClientRect(); if (r.left < 300 && r.height < 400) n.style.visibility = 'hidden'; } } }, which);
const unhide = () => p.evaluate(() => document.querySelectorAll('*').forEach((e) => { if (e.style.visibility === 'hidden') e.style.visibility = ''; }));
const shot = (n) => p.screenshot({ path: `${S}/F-${n}.png` });
await p.goto(`${base}/?token=${token}`);
await p.getByRole('button', { name: 'New task' }).waitFor();
await p.getByText('Fit-out', { exact: true }).first().click();
await p.waitForTimeout(1500);
await hide(['Visitors', 'The wall']); await shot('idle'); await unhide();
const s = await snapshot();
const floorId = s.floors.find((f) => f.name === 'Fit-out').id;
const staff = (n) => s.staff.find((x) => x.floorId === floorId && x.name.startsWith(n));
await p.getByRole('button', { name: 'New task' }).click();
await p.getByPlaceholder(/Describe the task/).fill('Update the pricing section of the proposal');
await p.getByText('A specific person', { exact: true }).click();
await p.waitForTimeout(800);
console.log(await p.evaluate(() => [...document.querySelectorAll('[role=dialog] option, [role=dialog] [role=combobox]')].map(e=>e.textContent).join('|')));
await shot('newtask');
await p.getByRole('button', { name: /^Give (task|to)/ }).click();
await cmd('tasks.create', { floorId, prompt: 'Fix the dates in the contract', target: { kind: 'person', staffId: staff('Margaret').id } });
const seen = new Set();
for (let i = 0; i < 80; i++) { await p.waitForTimeout(500); const txt = await p.evaluate(() => document.body.innerText);
  if (!seen.has('working') && /Write proposal.md|Write contract.md/.test(txt)) { seen.add('working'); await hide(['Visitors']); await shot('working'); await unhide(); }
  if ((txt.match(/Open in Review/g) || []).length >= 2 || (/2 to review/.test(txt))) break; }
await p.waitForTimeout(1500);
await hide(['Visitors', 'The wall']); await shot('ready'); await unhide();
console.log(await p.evaluate(() => document.body.innerText.slice(0, 600)));
await p.goto(`${base}/review?token=${token}`);
await p.waitForTimeout(2500);
await shot('review-top');
console.log(await p.evaluate(() => document.body.innerText.slice(0, 1800)));
await b.close();
