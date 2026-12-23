// Full-viewport shots (1440x900 at 2x, light theme) of a lead handing a build over and a code reviewer and a QA being hired, for series-06.
// Run after reset-series2.sh team.
import { launch, token, base } from './lib.mjs';
const D = process.env.DEMO_DIR; const S = `${D}/shots`;
const b = await launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: 'light' });
const p = await ctx.newPage();
const hide = (which) => p.evaluate((which) => { for (const t of which) { for (const el of [...document.querySelectorAll('*')].filter((e) => e.children.length === 0 && e.textContent.trim().startsWith(t))) { let n = el; while (n.parentElement && n.parentElement.getBoundingClientRect().width <= (t === 'Visitors' ? 205 : 335) && n.parentElement.getBoundingClientRect().left < 300) n = n.parentElement; const r = n.getBoundingClientRect(); if (r.left < 300 && r.height < 400) n.style.visibility = 'hidden'; } } }, which);
const unhide = () => p.evaluate(() => document.querySelectorAll('*').forEach((e) => { if (e.style.visibility === 'hidden') e.style.visibility = ''; }));
const shot = (n) => p.screenshot({ path: `${S}/T-${n}.png` });
await p.goto(`${base}/?token=${token}`);
await p.getByRole('button', { name: 'New task' }).waitFor();
await p.waitForTimeout(2500);
await hide(['Visitors', 'The wall']); await shot('idle'); await unhide();
await p.getByRole('button', { name: 'New task' }).click();
await p.getByPlaceholder(/Describe the task/).fill('Let customers apply a discount code at checkout');
await p.getByText('A specific person', { exact: true }).click();
await p.waitForTimeout(400);
await p.locator('[role=dialog] select').nth(1).selectOption({ index: await p.evaluate(() => [...document.querySelectorAll('[role=dialog] select')[1].options].findIndex((o) => o.text.includes('Ada Lovelace'))) });
await p.locator('[role=dialog] select[aria-label="Run mode"]').selectOption({ label: 'Balanced' });
await p.waitForTimeout(600);
await shot('newtask');
await p.getByRole('button', { name: /^Give (task|to)/ }).click();
const seen = new Set(); let n = 0;
for (let i = 0; i < 200; i++) { await p.waitForTimeout(400); const txt = await p.evaluate(() => document.body.innerText);
  const mark = async (k, cond, hides = ['Visitors']) => { if (!seen.has(k) && cond) { seen.add(k); await hide(hides); await shot(k); await unhide(); } };
  await mark('a-hands', /Code Reviewer|Automation QA|Software Engineer/.test(txt) && /hands|gave/.test(txt));
  await mark('wall-a', /hands .Review the discount/.test(txt) || /hands .Test the discount/.test(txt));
  await mark('hired', /just hired/.test(txt));
  await mark('hired-clean', /just hired/.test(txt), ['Visitors', 'The wall']);
  if (i % 10 === 0) { await hide(['Visitors']); await shot('tick' + String(n++).padStart(2, '0')); await unhide(); console.log(i, txt.replace(/\n+/g, ' | ').slice(0, 260)); }
  if (/Open in Review/.test(txt)) { console.log('ready', i); break; } }
await p.waitForTimeout(1500);
await hide(['Visitors', 'The wall']); await shot('ready'); await unhide();
await p.goto(`${base}/review?token=${token}`);
await p.waitForTimeout(2500);
await shot('review-top');
await p.getByText('Open task room').first().click();
await p.waitForTimeout(2500);
await shot('flow');
await b.close();
