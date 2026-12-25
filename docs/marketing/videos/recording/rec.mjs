// Recording helpers: a browser context that records video, a caption bar and a visible cursor drawn in the page.
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { token, base, launch } from './lib.mjs';
const D = process.env.DEMO_DIR;
if (!D) throw new Error('Set DEMO_DIR to the private folder reset.sh printed (see ../README.md).');

export const W = 1280;
export const H = 720;

const OVERLAY = `
(() => {
  const mount = () => {
    if (document.getElementById('__cap')) return;
    const style = document.createElement('style');
    style.textContent = \`
      #__cap{position:fixed;left:50%;bottom:26px;transform:translate(-50%,14px);z-index:2147483646;opacity:0;
        transition:opacity .35s ease,transform .35s ease;pointer-events:none;
        background:rgba(24,24,40,.92);color:#fff;font:600 24px/1.25 Inter,system-ui,sans-serif;letter-spacing:-.01em;
        padding:11px 22px;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.28);max-width:1200px;text-align:center}
      #__cap.top{bottom:auto;top:12px;transform:translate(-50%,-14px)}
      #__cap.on{opacity:1;transform:translate(-50%,0)}
      #__cur{position:fixed;left:0;top:0;width:24px;height:24px;z-index:2147483647;pointer-events:none;
        transform:translate(-100px,-100px);filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))}
      #__rip{position:fixed;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;border:3px solid #4f46e5;
        z-index:2147483645;pointer-events:none;opacity:0;transform:scale(.3)}
      #__rip.go{animation:__rip .5s ease-out}
      @keyframes __rip{0%{opacity:.9;transform:scale(.3)}100%{opacity:0;transform:scale(1.5)}}
    \`;
    document.head.appendChild(style);
    const cap = document.createElement('div'); cap.id = '__cap'; document.body.appendChild(cap);
    const cur = document.createElement('div'); cur.id = '__cur';
    cur.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M4 2l15 9-6.5 1.6L9.8 19z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.body.appendChild(cur);
    const rip = document.createElement('div'); rip.id = '__rip'; document.body.appendChild(rip);
    document.addEventListener('mousemove', (e) => { cur.style.transform = 'translate(' + e.clientX + 'px,' + e.clientY + 'px)'; }, true);
    document.addEventListener('mousedown', (e) => { rip.style.left = e.clientX + 'px'; rip.style.top = e.clientY + 'px'; rip.classList.remove('go'); void rip.offsetWidth; rip.classList.add('go'); }, true);
    window.__caption = (text, pos) => { const el = document.getElementById('__cap'); if (!text) { el.classList.remove('on'); return; } el.classList.toggle('top', pos === 'top'); el.textContent = text; el.classList.add('on'); };
  };
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();
`;

let lastTake;
export const setLast = () => lastTake;
export async function debugShot(path) { await lastTake?.page.screenshot({ path }); }
export class Take {
  constructor(name, { theme = 'light', record = true, ready = 'New task' } = {}) {
    this.ready = ready;
    this.name = name;
    this.theme = theme;
    this.record = record;
    lastTake = this;
    this.dir = `${D}/takes/${name}`;
  }

  async open(path = '/') {
    mkdirSync(this.dir, { recursive: true });
    this.browser = await launch();
    this.ctx = await this.browser.newContext({
      viewport: { width: W, height: H },
      colorScheme: this.theme,
      ...(this.record ? { recordVideo: { dir: this.dir, size: { width: W, height: H } } } : {}),
    });
    this.page = await this.ctx.newPage();
    // The recorded video starts when the page exists, so the clock starts here: started before newPage() it ran ahead of
    // the picture by what newPage() takes (measured at 0.1 to 0.17 s).
    this.t0 = Date.now();
    this.ff = [];
    await this.page.addInitScript(OVERLAY);
    await this.page.goto(`${base}/?token=${token}`);
    if (path !== '/') await this.page.goto(`${base}${path}`);
    await this.page.getByRole('button', { name: this.ready }).waitFor({ timeout: 20000 });
    await this.page.waitForTimeout(600);
    await this.page.mouse.move(W - 260, H - 200);
    return this.page;
  }

  /** Seconds since the recording started (the clock starts with the page, as the video does; frame timing still wanders by about 0.05 s). */
  now() { return (Date.now() - this.t0) / 1000; }
  /** Marks the start of a stretch that the edit plays faster. */
  ffStart() { this.ffAt = this.now(); }
  ffEnd(speed = 3) { this.ff.push({ from: this.ffAt, to: this.now(), speed }); }
  /** Waits until a task of the floor is working (the office has found its person), by the API. */
  async untilWorking() {
    const { snapshot } = await import('./lib.mjs');
    for (;;) { const s = await snapshot(); if (s.tasks.some((x) => x.status === 'working')) return; await this.hold(250); }
  }

  async caption(text, pos = 'bottom') { await this.page.evaluate(([t, p]) => window.__caption?.(t, p), [text, pos]); }
  async hold(ms) { await this.page.waitForTimeout(ms); }

  async moveTo(x, y, steps = 28) { await this.page.mouse.move(x, y, { steps }); await this.hold(40); }

  async center(locator) {
    await locator.waitFor({ state: 'visible', timeout: 60000 });
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  async click(locator, { steps = 30 } = {}) {
    const { x, y } = await this.center(locator);
    await this.moveTo(x, y, steps);
    await this.hold(140);
    await this.page.mouse.click(x, y);
  }

  async type(locator, text, delay = 38) {
    await this.click(locator, { steps: 22 });
    await this.page.keyboard.type(text, { delay });
  }

  /** Closes the browser, and moves the recorded video to `${D}/takes/<name>.webm`. */
  async finish() {
    const video = this.page.video();
    await this.ctx.close();
    await this.browser.close();
    const out = `${D}/takes/${this.name}.webm`;
    writeFileSync(`${D}/takes/${this.name}.json`, JSON.stringify({ ff: this.ff, end: this.now() }));
    if (video) renameSync(await video.path(), out);
    return out;
  }
}
