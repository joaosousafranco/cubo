import { FakeCdpSocket } from '../../../test/FakeCdpSocket';
import { BrowserFailure } from '../../domain/models/BrowserFailure';
import { CdpConnection, type CdpEvent } from './CdpConnection';

describe('CdpConnection', () => {
  it('numbers each call and hands back its answer, on the page session when there is one', async () => {
    // Arrange
    const socket = new FakeCdpSocket((call) =>
      call.method === 'A' ? { value: 1 } : { other: true },
    );
    const cdp = new CdpConnection(socket);

    // Act
    const answers = await Promise.all([cdp.send('A'), cdp.send('B', { x: 1 }, 'session-1')]);

    // Assert
    expect({ answers, sent: socket.sent }).toEqual({
      answers: [
        [{ value: 1 }, undefined],
        [{ other: true }, undefined],
      ],
      sent: [
        { id: 1, method: 'A', params: {} },
        { id: 2, method: 'B', params: { x: 1 }, sessionId: 'session-1' },
      ],
    });
  });

  it('passes on what the browser refused, and takes an answer without a result as empty', async () => {
    // Arrange
    const socket = new FakeCdpSocket(() => undefined);
    const cdp = new CdpConnection(socket);
    const refused = cdp.send('A');
    const empty = cdp.send('B');

    // Act
    socket.raw(JSON.stringify({ id: 1, error: { message: 'No such target' } }));
    socket.raw(JSON.stringify({ id: 2 }));
    socket.raw(JSON.stringify({ id: 99, result: {} }));

    // Assert
    expect([await refused, await empty]).toEqual([
      [undefined, new BrowserFailure('No such target')],
      [{}, undefined],
    ]);
  });

  it('hands events to its listeners and ignores what is not a message', () => {
    // Arrange
    const socket = new FakeCdpSocket();
    const cdp = new CdpConnection(socket);
    const heard: CdpEvent[] = [];
    const stop = cdp.on((event) => heard.push(event));

    // Act
    socket.emit('Target.targetCreated', { targetInfo: {} });
    socket.emit('Page.screencastFrame', { data: 'x' }, 'session-1');
    socket.raw('{"method":"Page.loadEventFired","params":[]}');
    socket.raw('not json');
    socket.raw('[1]');
    socket.raw('{"nothing":true}');
    stop();
    socket.emit('Late');

    // Assert
    expect(heard).toEqual([
      { method: 'Target.targetCreated', params: { targetInfo: {} } },
      { method: 'Page.screencastFrame', params: { data: 'x' }, sessionId: 'session-1' },
      { method: 'Page.loadEventFired', params: {} },
    ]);
  });

  it('fails what is waiting when the browser goes, and refuses calls after', async () => {
    // Arrange
    const socket = new FakeCdpSocket(() => undefined);
    const cdp = new CdpConnection(socket);
    let ended = 0;
    cdp.onClose(() => {
      ended += 1;
    });
    const waiting = cdp.send('A');

    // Act
    socket.drop();
    socket.drop();
    const after = await cdp.send('B');

    // Assert
    expect([await waiting, after, ended]).toEqual([
      [undefined, new BrowserFailure('The browser has closed.')],
      [undefined, new BrowserFailure('The browser has closed.')],
      1,
    ]);
  });

  it('closes its socket', () => {
    // Arrange
    const socket = new FakeCdpSocket();
    const cdp = new CdpConnection(socket);

    // Act
    cdp.close();

    // Assert
    expect(socket.closed).toBe(true);
  });
});
