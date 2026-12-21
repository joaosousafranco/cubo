import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { BrowserFrame } from '../../domain/models/Browser';
import { CdpFields } from '../cdp-fields/CdpFields';
import { CdpSockets } from '../cdp-sockets/CdpSockets';
import { ChromeLocations } from '../chrome-locations/ChromeLocations';
import { ChromeProcess } from '../chrome-process/ChromeProcess';
import { ProfileHolders } from '../chrome-process/ProfileHolders';
import { NodeProcesses } from '../node-processes/NodeProcesses';
import { QuietRemover } from '../quiet-remover/QuietRemover';
import { ChromeBrowserEngines } from './ChromeBrowserEngines';

const chrome = new ChromeLocations().find();

describe.skipIf(!chrome)('ChromeBrowserEngines with this computer’s Chrome', () => {
  it('opens a page, reads it, types into it, and draws it', async () => {
    // Arrange
    const folder = mkdtempSync(join(tmpdir(), 'xpo-real-chrome-'));
    const engines = new ChromeBrowserEngines(
      new ChromeLocations(),
      new ChromeProcess(new ProfileHolders(new NodeProcesses())),
      new CdpSockets(),
      new QuietRemover(),
      new CdpFields(),
    );
    const changes: string[] = [];
    const [engine, failure] = await engines.launch(join(folder, 'profile'), {
      changed: (_page, info) => changes.push(info.title),
      opened: () => undefined,
      closed: () => undefined,
      ended: () => undefined,
    });
    if (!engine) throw new Error(String(failure?.message));
    const html = '<title>XP test</title><input id="name" autofocus><p id="out"></p>';
    const [page] = await engine.newPage(`data:text/html,${encodeURIComponent(html)}`);
    if (!page) throw new Error('no page');
    const frames: BrowserFrame[] = [];
    const framed = new Promise<void>(
      (resolve) =>
        void page.watch(640, 480, 1, (frame) => {
          frames.push(frame);
          resolve();
        }),
    );

    // Act
    await framed;
    await page.evaluate('document.getElementById("name").focus()');
    await page.input({ kind: 'text', text: 'Ada' });
    const typed = await page.evaluate('document.getElementById("name").value');
    const title = await page.evaluate('document.title');
    const [shot] = await page.screenshot();
    await page.unwatch();
    await engine.close();
    rmSync(folder, { recursive: true, force: true });

    // Assert
    expect({
      typed,
      title,
      shot: (shot ?? '').length > 100,
      frame: [frames[0]?.width, frames[0]?.height, (frames[0]?.data ?? '').length > 100],
    }).toEqual({
      typed: ['Ada', undefined],
      title: ['XP test', undefined],
      shot: true,
      frame: [640, 480, true],
    });
  });
});
