import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock } from '@jsfsi-core/ts-crossplatform';
import { aFloor } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, SequentialIds } from '../../../../test/TestSystem';
import { CdpFields } from '../../../adapters/cdp-fields/CdpFields';
import { CdpSockets } from '../../../adapters/cdp-sockets/CdpSockets';
import { ChromeBrowserEngines } from '../../../adapters/chrome-browser-engines/ChromeBrowserEngines';
import { ChromeLocations } from '../../../adapters/chrome-locations/ChromeLocations';
import { ChromeProcess } from '../../../adapters/chrome-process/ChromeProcess';
import { ProfileHolders } from '../../../adapters/chrome-process/ProfileHolders';
import { NodeProcesses } from '../../../adapters/node-processes/NodeProcesses';
import { QuietRemover } from '../../../adapters/quiet-remover/QuietRemover';
import type { OfficeDataFolder } from '../../../app/office-data-folder/OfficeDataFolder';
import type { Floor } from '../../../domain/models/Floor';
import { FloorBrowsers } from '../../../domain/services/floor-browsers/FloorBrowsers';
import type { TaskTerminalAccess } from '../../../domain/services/task-terminal-access/TaskTerminalAccess';
import type { OfficeTool } from '../office-tool/OfficeTool';
import { PageScripts } from './PageScripts';
import { WebKeys } from './WebKeys';
import { WebTools } from './WebTools';

const models = new TestModels();

const chrome = new ChromeLocations().find();

const FORM = `<title>Form</title>
<label for="n">Name</label><input id="n">
<select id="s" aria-label="Size"><option>S</option><option>L</option></select>
<button onclick="document.getElementById('out').textContent = 'Hello ' + n.value + ' ' + s.value">Greet</button>
<p id="out"></p>`;

describe.skipIf(!chrome)('WebTools with this computer’s Chrome', () => {
  it('opens a page, outlines it, fills its form, clicks, waits, reads and pictures it', async () => {
    // Arrange
    const folder = mkdtempSync(join(tmpdir(), 'xpo-web-tools-'));
    const browsers = new FloorBrowsers(
      new InMemoryRepository<Floor>([aFloor()]),
      new ChromeBrowserEngines(
        new ChromeLocations(),
        new ChromeProcess(new ProfileHolders(new NodeProcesses())),
        new CdpSockets(),
        new QuietRemover(),
        new CdpFields(),
      ),
      new RecordingEvents(),
      new SequentialIds(),
      new FixedClock(),
      mock<OfficeDataFolder>({
        floorPath: (floorId: string, ...segments: string[]) =>
          join(folder, 'floors', floorId, ...segments),
      }),
      models.browser,
    );
    const tools = new Map(
      new WebTools(
        browsers,
        mock<TaskTerminalAccess>({
          seat: async () => ({ floorId: 'floor-1', name: 'Ada', cwd: folder }),
          approve: async () => true,
        }),
        new PageScripts(),
        new WebKeys(),
      )
        .tools()
        .map((tool): [string, OfficeTool] => [tool.name, tool]),
    );
    const call = async (name: string, input: unknown = {}) => {
      const reply = await tools.get(name)?.call({ taskId: 'task-1' }, input);
      return reply?.isError ? `ERROR ${reply.text}` : reply;
    };

    // Act
    const opened = await call('web_open', { url: `data:text/html,${encodeURIComponent(FORM)}` });
    const snapshot = await call('web_snapshot');
    const typed = await call('web_type', { ref: 1, text: 'Ada' });
    const chosen = await call('web_select', { ref: 2, values: ['L'] });
    const clicked = await call('web_click', { ref: 3 });
    const waited = await call('web_wait_for', { text: 'Hello Ada L', seconds: 5 });
    const read = await call('web_read');
    const picture = await call('web_screenshot');
    await browsers.shutdown();
    rmSync(folder, { recursive: true, force: true });

    // Assert
    expect({ opened, snapshot, typed, chosen, clicked, waited, read, picture }).toMatchObject({
      opened: { text: expect.stringContaining('Opened tab 1.') },
      snapshot: {
        text: expect.stringContaining(
          [
            '- textbox "Name" [ref=1]',
            '- combobox "Size" [ref=2] value="S" options: S | L',
            '- button "Greet" [ref=3]',
          ].join('\n'),
        ),
      },
      typed: { text: 'Typed into - textbox "Name" [ref=1].' },
      chosen: { text: 'Chosen in - combobox "Size" [ref=2] value="S" options: S | L: L.' },
      clicked: { text: expect.stringContaining('Clicked - button "Greet" [ref=3].') },
      waited: { text: '"Hello Ada L" is on the page.' },
      read: { text: expect.stringContaining('Hello Ada L') },
      picture: { image: expect.stringMatching(/^iVBOR/) },
    });
  }, 30000);
});
