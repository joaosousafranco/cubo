// Full-viewport shots (1440x900 at 2x, light theme) of a QA testing the shop page in its own browser, for series-12. Run after reset-series3.sh browser, from $DEMO_DIR/scripts.
import { launch, token, base, snapshot } from './lib.mjs';
const D = process.env.DEMO_DIR; const S = `${D}/shots`;
const b = await launch();
const ctx = await b.newContext({ viewport: { width: 1700, height: 900 }, deviceScaleFactor: 2, colorScheme: 'light' });
const p = await ctx.newPage();
const MODE = process.argv[2] ?? 'pane';   // pane: the side pane with the agent's tab; tab: the task's own Browser tab
const shot = (n) => p.screenshot({ path: `${S}/B-${MODE}-${n}.png` });
const floor = (await snapshot()).floors[0];
await p.goto(`${base}/floors/${floor.id}?token=${token}`);
await p.getByRole('button', { name: 'New task' }).waitFor();
await p.waitForTimeout(2000);
await p.getByRole('button', { name: 'New task' }).click();
await p.getByPlaceholder(/Describe the task/).fill('Test the cart page in the browser: add two products and apply the code HARBOR10');
await p.getByText('A specific person', { exact: true }).click();
await p.waitForTimeout(500);
await p.locator('[role=dialog] select').nth(1).selectOption({ index: await p.evaluate(() => [...document.querySelectorAll('[role=dialog] select')[1].options].findIndex((o) => o.text.includes('Alan Turing'))) });
await p.waitForTimeout(600);
if (MODE === 'pane') await shot('newtask');
await p.getByRole('button', { name: /^Give (task|to)/ }).click();
await p.waitForTimeout(3000);
const task = (await snapshot()).tasks.at(-1);
await p.goto(`${base}/floors/${floor.id}/tasks/${task.id}?token=${token}`);
await p.waitForTimeout(1500);
console.log(await p.evaluate(() => [...document.querySelectorAll('button,[role=tab]')].map((b) => b.innerText || b.getAttribute('aria-label')).filter(Boolean).join(' | ')));
if (MODE === 'pane') await p.getByRole('button', { name: /Open the floor browser|floor browser/ }).first().click(); else await p.getByText('Browser', { exact: true }).first().click();
for (let i = 0; i < 30; i++) { await p.waitForTimeout(500); await shot(String(i).padStart(2, '0')); }
console.log(JSON.stringify((await snapshot()).browserTabs).slice(0, 600));
await b.close();
