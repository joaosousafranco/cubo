import { FakeCdpSocket } from '../../../test/FakeCdpSocket';
import type { BrowserFrame } from '../../domain/models/Browser';
import { CdpConnection } from '../cdp-connection/CdpConnection';
import { CdpFields } from '../cdp-fields/CdpFields';
import { PageScreen } from './PageScreen';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(pages: { targetId: string; type: string; url?: string }[], failOn?: string) {
  let sessions = 0;
  const socket = new FakeCdpSocket((call) => {
    if (call.method === failOn) return { error: 'Target closed' };
    if (call.method === 'Target.getTargets') return { targetInfos: pages };
    if (call.method === 'Target.attachToTarget') {
      sessions += 1;
      return { sessionId: `s-${sessions}` };
    }
    return {};
  });
  const frames: BrowserFrame[] = [];
  const screen = new PageScreen(new CdpConnection(socket), new CdpFields(), 640, 480, 1, (frame) =>
    frames.push(frame),
  );
  return { socket, frames, screen };
}

const calls = (socket: FakeCdpSocket) =>
  socket.sent.map(
    (call) =>
      `${call.method}${call.sessionId ? `@${call.sessionId}` : ''} ${JSON.stringify(call.params)}`,
  );

const frame = (socket: FakeCdpSocket, sessionId: string, data = 'anBn') =>
  socket.emit(
    'Page.screencastFrame',
    { data, sessionId: 7, metadata: { deviceWidth: 1280, deviceHeight: 800 } },
    sessionId,
  );

describe('PageScreen', () => {
  it('watches the newest page and passes on its pictures, acknowledged', async () => {
    // Arrange
    const { socket, frames, screen } = setup([
      { targetId: 'old', type: 'page' },
      { targetId: 'new', type: 'page' },
      { targetId: 'w', type: 'service_worker' },
    ]);

    // Act
    const [, failure] = await screen.start();
    frame(socket, 's-1');
    frame(socket, 'other');
    await settle();

    // Assert
    expect({ failure, frames, calls: calls(socket) }).toEqual({
      failure: undefined,
      frames: [{ data: 'anBn', width: 1280, height: 800 }],
      calls: [
        'Target.setDiscoverTargets {"discover":true}',
        'Target.getTargets {}',
        'Target.attachToTarget {"targetId":"new","flatten":true}',
        'Page.startScreencast@s-1 {"format":"jpeg","quality":80,"maxWidth":640,"maxHeight":480}',
        'Page.screencastFrameAck@s-1 {"sessionId":7}',
      ],
    });
  });

  it('follows a page that opens later, and goes back to another when it closes', async () => {
    // Arrange
    const { socket, screen } = setup([{ targetId: 'first', type: 'page' }]);
    await screen.start();

    // Act
    socket.emit('Target.targetCreated', { targetInfo: { targetId: 'w', type: 'worker' } });
    socket.emit('Target.targetCreated', { targetInfo: { targetId: 'popup', type: 'page' } });
    await settle();
    socket.emit('Target.targetDestroyed', { targetId: 'unrelated' });
    socket.emit('Target.targetDestroyed', { targetId: 'popup' });
    await settle();

    // Assert
    expect(calls(socket).slice(4)).toEqual([
      'Target.detachFromTarget {"sessionId":"s-1"}',
      'Target.attachToTarget {"targetId":"popup","flatten":true}',
      'Page.startScreencast@s-2 {"format":"jpeg","quality":80,"maxWidth":640,"maxHeight":480}',
      'Target.getTargets {}',
      'Target.attachToTarget {"targetId":"first","flatten":true}',
      'Page.startScreencast@s-3 {"format":"jpeg","quality":80,"maxWidth":640,"maxHeight":480}',
    ]);
  });

  it('tells the address of the page it shows, as it changes', async () => {
    // Arrange
    const { socket, screen, frames } = setup([
      { targetId: 'p', type: 'page', url: 'http://localhost:3000/' },
    ]);
    await screen.start();

    // Act
    frame(socket, 's-1', 'first');
    socket.emit('Target.targetInfoChanged', {
      targetInfo: { targetId: 'other', url: 'http://elsewhere/' },
    });
    socket.emit('Target.targetInfoChanged', {
      targetInfo: { targetId: 'p', url: 'http://localhost:3000/cart' },
    });
    frame(socket, 's-1', 'second');

    // Assert
    expect(frames.map(({ data, url }) => [data, url])).toEqual([
      ['first', 'http://localhost:3000/'],
      ['second', 'http://localhost:3000/cart'],
    ]);
  });

  it('keeps only the page asked for last when two open at once', async () => {
    // Arrange
    const { socket, screen, frames } = setup([]);
    await screen.start();

    // Act
    socket.emit('Target.targetCreated', { targetInfo: { targetId: 'a', type: 'page' } });
    socket.emit('Target.targetCreated', { targetInfo: { targetId: 'b', type: 'page' } });
    await settle();
    frame(socket, 's-1', 'from-a');
    frame(socket, 's-2', 'from-b');

    // Assert
    expect(frames.map((shown) => shown.data)).toEqual(['from-b']);
  });

  it('waits for a page when there is none, and stops by closing its connection', async () => {
    // Arrange
    const { socket, screen } = setup([]);

    // Act
    await screen.start();
    screen.stop();

    // Assert
    expect([calls(socket), socket.closed]).toEqual([
      ['Target.setDiscoverTargets {"discover":true}', 'Target.getTargets {}'],
      true,
    ]);
  });

  it('says why it could not start, and gives up on a page it cannot attach to', async () => {
    // Arrange
    const discovering = setup([], 'Target.setDiscoverTargets');
    const listing = setup([], 'Target.getTargets');
    const attaching = setup([{ targetId: 'p', type: 'page' }], 'Target.attachToTarget');

    // Act
    const failures = [
      (await discovering.screen.start())[1],
      (await listing.screen.start())[1],
      (await attaching.screen.start())[1],
    ];

    // Assert
    expect([
      failures.map((failure) => failure?.message),
      attaching.socket.methods().at(-1),
    ]).toEqual([['Target closed', 'Target closed', undefined], 'Target.attachToTarget']);
  });
});
