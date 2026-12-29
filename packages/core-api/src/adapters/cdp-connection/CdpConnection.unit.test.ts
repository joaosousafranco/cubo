import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { FakeCdpSocket } from '../../../test/FakeCdpSocket';
import { BrowserFailure } from '../../domain/models/BrowserFailure';
import { PageNotAnsweringFailure } from '../../domain/models/PageNotAnsweringFailure';
import { CALL_LIMIT_MS, CdpConnection, type CdpEvent } from './CdpConnection';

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

  it('gives up on a call that is not answered within the limit, and hears no late answer', async () => {
    // Arrange
    vi.useFakeTimers();
    const socket = new FakeCdpSocket(() => undefined);
    const cdp = new CdpConnection(socket);
    let answer: unknown;
    void cdp.send('A', {}, 'session-1').then((result) => {
      answer = result;
    });

    // Act
    await vi.advanceTimersByTimeAsync(CALL_LIMIT_MS - 1);
    const early = answer;
    await vi.advanceTimersByTimeAsync(1);
    socket.raw(JSON.stringify({ id: 1, result: {} }));

    // Assert
    expect([early, answer]).toEqual([undefined, Fail(new PageNotAnsweringFailure())]);
    vi.useRealTimers();
  });

  it('waits as long as it takes for a call asked to be patient, and leaves no timer behind', async () => {
    // Arrange
    vi.useFakeTimers();
    const socket = new FakeCdpSocket(() => undefined);
    const cdp = new CdpConnection(socket);
    let answered = false;
    const patient = cdp.send('A', {}, 'session-1', { patient: true }).then((result) => {
      answered = true;
      return result;
    });
    const prompt = cdp.send('B');
    const ended = cdp.send('C');

    // Act
    await vi.advanceTimersByTimeAsync(0);
    socket.raw(JSON.stringify({ id: 2, result: {} }));
    await prompt;
    cdp.close();
    const timers = vi.getTimerCount();
    await ended;

    // Assert
    expect([await patient, answered, timers]).toEqual([
      Fail(new BrowserFailure('The browser has closed.')),
      true,
      0,
    ]);
    vi.useRealTimers();
  });

  it('ends the calls of a session the browser detaches from, and no other', async () => {
    // Arrange
    const socket = new FakeCdpSocket(() => undefined);
    const cdp = new CdpConnection(socket);
    const gone = cdp.send('A', {}, 'session-1');
    const kept = cdp.send('B', {}, 'session-2');
    const own = cdp.send('C');

    // Act
    socket.emit('Target.detachedFromTarget', { sessionId: 'session-1' });
    socket.emit('Target.detachedFromTarget', {});
    socket.raw(JSON.stringify({ id: 2, result: {} }));
    socket.raw(JSON.stringify({ id: 3, result: {} }));

    // Assert
    expect(await Promise.all([gone, kept, own])).toEqual([
      Fail(new BrowserFailure('The tab has closed.')),
      Ok({}),
      Ok({}),
    ]);
  });
});
