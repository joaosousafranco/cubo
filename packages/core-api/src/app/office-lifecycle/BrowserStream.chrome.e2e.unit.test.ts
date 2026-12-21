import { FRAME_HEADER_BYTES } from '@cubo/contract/contract/BrowserStream';
import type { WebSocket } from 'ws';
import { z } from 'zod';

import { OfficeTesting, valueIn } from '../../../test/OfficeTesting';
import { ChromeLocations } from '../../adapters/chrome-locations/ChromeLocations';
import { FloorBrowsers } from '../../domain/services/floor-browsers/FloorBrowsers';

const created = z.object({ id: z.string() });
const PAGE = `data:text/html,${encodeURIComponent(
  '<title>idle</title><body style="margin:0"><button style="width:200px;height:100px" onclick="document.title=\'clicked\'">go</button></body>',
)}`;

type Received = { readonly binary: Buffer[]; readonly text: object[] };

function collect(socket: WebSocket): Received {
  const received: Received = { binary: [], text: [] };
  socket.on('message', (data: Buffer, isBinary: boolean) => {
    if (isBinary) received.binary.push(data);
    else received.text.push(JSON.parse(data.toString()));
  });
  return received;
}

async function until(what: string, ready: () => boolean): Promise<void> {
  const deadline = Date.now() + 15000;
  while (!ready()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}.`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

describe.skipIf(!new ChromeLocations().find())(
  'Browser stream with this computer’s Chrome (end to end on the real office)',
  () => {
    let office: OfficeTesting;

    beforeEach(async () => {
      office = await OfficeTesting.create();
      await office.start({ listen: true });
    });

    afterEach(async () => {
      await office.get(FloorBrowsers).shutdown();
      await office.dispose();
    });

    it('streams a real page as binary pictures paced by "shown", and takes a click back', async () => {
      // Arrange
      const floor = valueIn(await office.run('floors.open', { path: office.project }), created);
      const browsers = office.get(FloorBrowsers);
      const [tab, failure] = await browsers.start(floor.id, { kind: 'you' }, PAGE);
      if (!tab) throw new Error(String(failure?.message));
      const socket = await office.socket(`/api/browser?tabId=${tab.id}`);
      const received = collect(socket);

      // Act
      socket.send(JSON.stringify({ kind: 'size', width: 400, height: 300, scale: 1 }));
      await until('the first picture', () => received.binary.length >= 1);
      const first = received.binary[0] ?? Buffer.alloc(0);
      const afterFirst = received.binary.length;
      await new Promise((resolve) => setTimeout(resolve, 400));
      const whileUnacknowledged = received.binary.length - afterFirst;
      socket.send(JSON.stringify({ kind: 'shown' }));
      socket.send(
        JSON.stringify({
          kind: 'mouse',
          type: 'mousePressed',
          x: 50,
          y: 50,
          button: 'left',
          clickCount: 1,
          modifiers: 0,
        }),
      );
      socket.send(
        JSON.stringify({
          kind: 'mouse',
          type: 'mouseReleased',
          x: 50,
          y: 50,
          button: 'left',
          clickCount: 1,
          modifiers: 0,
        }),
      );
      let title: unknown;
      await until('the click to reach the page', () => {
        void browsers.evaluate(tab.id, 'document.title').then(([value]) => {
          title = value;
        });
        return title === 'clicked';
      });
      socket.close();

      // Assert
      expect({
        width: first.readUInt32BE(0),
        height: first.readUInt32BE(4),
        jpeg: [first[FRAME_HEADER_BYTES], first[FRAME_HEADER_BYTES + 1]],
        textMessages: received.text,
        pacedBeforeShown: whileUnacknowledged <= 1,
        title,
      }).toEqual({
        width: 400,
        height: 300,
        jpeg: [0xff, 0xd8],
        // A floor tab's address comes through the office events, so the socket tells nothing besides pictures.
        textMessages: [],
        pacedBeforeShown: true,
        title: 'clicked',
      });
    });
  },
);
