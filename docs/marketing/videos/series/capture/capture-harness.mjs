// Shots of people on different harnesses and the model each tier runs on, for series-10. Run after reset-series3.sh harness, from $DEMO_DIR/scripts.
import { launch, token, base, snapshot } from './lib.mjs';
const D = process.env.DEMO_DIR; const S = `${D}/shots`;
const b = await launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, colorScheme: 'light' });
const p = await ctx.newPage();
const floor = (await snapshot()).floors[0];
await p.goto(`${base}/floors/${floor.id}?token=${token}`); await p.waitForTimeout(2000);
await p.getByText('Board', { exact: true }).first().click(); await p.waitForTimeout(1500);
await p.evaluate(() => { for (const e of document.querySelectorAll('*')) if (e.children.length === 0 && /^Visitors/.test(e.textContent.trim())) e.closest('div').style.visibility = 'hidden'; });
await p.screenshot({ path: `${S}/H-board.png` });
await p.goto(`${base}/library?tab=agentTypes&token=${token}`); await p.waitForTimeout(2500);
for (const [title, name] of [['Product Owner', 'po'], ['Software Engineer', 'se'], ['Automation QA', 'qa']]) {
  const card = p.locator('div').filter({ has: p.getByText(title, { exact: true }) }).filter({ hasText: 'Harness' }).last();
  await card.scrollIntoViewIfNeeded();
  // only the title and the Harness and run mode rows: hide the description, the track record and the buttons
  await card.evaluate((el) => { el.querySelectorAll('p').forEach((n) => { n.style.display = 'none'; }); for (const n of el.querySelectorAll('div,section,ul')) if (/^Track record/.test(n.textContent.trim()) && n.querySelectorAll('div').length < 4) n.style.display = 'none'; el.querySelectorAll('button').forEach((n) => { n.parentElement.style.display = 'none'; }); });
  await p.waitForTimeout(300);
  await card.screenshot({ path: `${S}/H-type-${name}.png` });
}
await p.goto(`${base}/harnesses?token=${token}`); await p.waitForTimeout(2500);
await p.screenshot({ path: `${S}/H-harnesses.png`, clip: { x: 240, y: 56, width: 1150, height: 540 } });
const tiers = { 'Claude Code': ['opus', 'sonnet', 'haiku'], 'Gemini CLI': ['gemini-pro', 'gemini-flash', 'flash-lite'], Codex: ['gpt-5', 'gpt-5-mini', 'gpt-5-nano'] };
for (const [name, [pro, std, lite]] of Object.entries(tiers)) {
  await p.getByRole('button', { name: 'Settings', exact: true }).nth(1 + Object.keys(tiers).indexOf(name)).click();   // the first is the app bar's
  await p.waitForTimeout(800);
  await p.getByLabel('Pro', { exact: true }).fill(pro); await p.getByLabel('Standard', { exact: true }).fill(std); await p.getByLabel('Lite', { exact: true }).fill(lite);
  await p.waitForTimeout(300);
  await p.locator('[role=dialog]').screenshot({ path: `${S}/H-tier-${name.split(' ')[0].toLowerCase()}.png` });
  await p.getByRole('button', { name: /^Save/ }).click(); await p.waitForTimeout(1000);
}
await b.close();
