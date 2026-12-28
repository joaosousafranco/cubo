import { EVENT_ROUNDS_PER_HOUR } from '@cubo/contract/kernel/EventSources';
import { mock } from '@jsfsi-core/ts-crossplatform';
import { ConfigService } from '@nestjs/config';
import {
  anAutomation,
  eventBody,
  eventOffice,
  SECRET,
  SOURCE_ID,
} from '../../../../test/EventTesting';
import { FakeRequest, FakeResponse, RecordingAudit } from '../../../../test/FakeIngress';
import { flush } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import type { AccessTokenFile } from '../../../adapters/access-token-file/AccessTokenFile';
import { RawFileToken } from '../../../adapters/raw-file-token/RawFileToken';
import { OFFICE_CONFIG_TOKEN } from '../../../app/office-configuration.service';
import { ConsoleOrigins } from '../../../domain/models/ConsoleOrigins';
import { DEDUPE_WINDOW_MS } from '../../../domain/models/EventLogs';
import {
  EVENT_FLOOD_EVENTS,
  EVENT_PREAUTH_PER_MINUTE,
  EVENT_SOURCE_PER_MINUTE,
  EVENT_UNPROVEN_READING_PER_PEER,
  MINUTE_MS,
} from '../../../domain/models/EventRateLimits';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import { RequestGuard } from '../request-guard/RequestGuard';
import { EVENT_BODY_TIMEOUT_MS, EventIngress, MAX_EVENT_BODY_BYTES } from './EventIngress';
import { RemoteEventSenders } from './RemoteEventSenders';

type PostSetup = Partial<ConstructorParameters<typeof FakeRequest>[0]>;

const OFFICE_TOKEN = 'office-token-for-the-fake-office-0001';

const issue = (id: string, more: Record<string, unknown> = {}) =>
  eventBody({ type: 'issue.opened', id, ...more });

async function door(host = '127.0.0.1', remoteEvents = false) {
  const test = await eventOffice([anAutomation()]);
  const audit = new RecordingAudit();
  const guard = new RequestGuard(
    mock<AccessTokenFile>({ token: async () => OFFICE_TOKEN }),
    new RawFileToken(),
    new ConsoleOrigins(),
    new ConfigService({ [OFFICE_CONFIG_TOKEN]: { CUBO_HOST: host } }),
  );
  const remote = new RemoteEventSenders(
    new ConfigService({
      [OFFICE_CONFIG_TOKEN]: { CUBO_HOST: host, CUBO_REMOTE_EVENTS: remoteEvents },
    }),
  );
  const ingress = new EventIngress(test.eventIntake, guard, audit, test.clock, remote);
  const post = async (setup: PostSetup = {}) => {
    const request = new FakeRequest({ sourceId: SOURCE_ID, secret: SECRET, ...setup });
    const response = new FakeResponse();
    await ingress.handle(request, response);
    return { request, response };
  };
  return { ...test, audit, ingress, post };
}

const SIGNING_KEY = 'evk_signing-key-of-the-fake-source';

/** A door whose source signs, and the headers of a signed event. */
async function signingDoor(host = '127.0.0.1', remoteEvents = false) {
  const test = await door(host, remoteEvents);
  const [source] = await test.eventSourceRecords.get(SOURCE_ID);
  await test.eventSourceRecords.save({ ...source!, signing: true });
  await test.eventSourceSecrets.save({
    id: SOURCE_ID,
    secretDigest: test.eventSecrets.digest(SECRET),
    signingKey: SIGNING_KEY,
  });
  const sign = (body: Buffer, id: string, skewSeconds = 0, key = SIGNING_KEY) => {
    const timestamp = String(Date.parse(TEST_NOW) / 1000 + skewSeconds);
    const message = Buffer.concat([Buffer.from(`${timestamp}.${id}.`), body]);
    return {
      'x-event-timestamp': timestamp,
      'x-event-signature': `sha256=${test.eventSecrets.sign(key, message)}`,
    };
  };
  return { ...test, sign };
}

const later = (ms: number) => new Date(Date.parse(TEST_NOW) + ms).toISOString();

/** Everything a sender can see of an answer, as bytes: status, every header in order, and the body. */
const wire = (response: FakeResponse) =>
  JSON.stringify([response.statusCode, [...response.headers.entries()].sort(), response.body]);

const nested = (depth: number): unknown => (depth === 0 ? 1 : { deeper: nested(depth - 1) });

describe('EventIngress', () => {
  describe('happy path', () => {
    it('takes an event from a local sender with the secret, answers 202 and starts the round after the answer', async () => {
      // Arrange
      const test = await door();

      // Act
      const { response } = await test.post({ body: [issue('evt-1')] });
      await flush();

      // Assert
      expect({
        status: response.statusCode,
        result: response.result,
        type: response.headers.get('content-type'),
        cors: [...response.headers.keys()].filter((name) => name.startsWith('access-control')),
        prompt: test.runtime.lastSession.prompts[0]?.startsWith('[Event run 1] Triage the issue'),
        audited: test.audit.lines,
      }).toEqual({
        status: 202,
        result: 'accepted',
        type: 'application/json; charset=utf-8',
        cors: [],
        prompt: true,
        audited: [],
      });
    });

    it('takes the headers Node’s own fetch sends, which add Sec-Fetch-Mode: cors and nothing else of a browser', async () => {
      // Arrange
      const test = await door();

      // Act
      const { response } = await test.post({
        headers: {
          accept: '*/*',
          'accept-language': '*',
          'sec-fetch-mode': 'cors',
          'user-agent': 'node',
          'accept-encoding': 'gzip, deflate',
        },
        body: [issue('evt-1')],
      });

      // Assert
      expect(response.statusCode).toBe(202);
    });

    it('takes a bare Sec-Fetch-Mode, which is all Node’s own fetch adds', async () => {
      // Arrange
      const test = await door();

      // Act
      const { response } = await test.post({
        headers: { 'sec-fetch-mode': 'cors' },
        body: [issue('evt-1')],
      });

      // Assert
      expect(response.statusCode).toBe(202);
    });

    it('reads a body sent in several chunks, and in text', async () => {
      // Arrange
      const test = await door();
      const whole = issue('evt-1').toString('utf8');

      // Act
      const { response } = await test.post({
        body: [whole.slice(0, 10), Buffer.from(whole.slice(10))],
      });

      // Assert
      expect(response.statusCode).toBe(202);
    });

    it.each([['127.0.0.1'], ['::1'], ['::ffff:127.0.0.1'], ['127.5.5.5']])(
      'accepts a peer at %s',
      async (peer) => {
        // Arrange
        const test = await door();

        // Act
        const { response } = await test.post({ remoteAddress: peer, body: [issue('evt-1')] });

        // Assert
        expect(response.statusCode).toBe(202);
      },
    );

    it('takes a lower-case bearer and a trailing slash', async () => {
      // Arrange
      const test = await door();

      // Act
      const { response } = await test.post({
        url: `/events/${SOURCE_ID}/`,
        headers: { authorization: `bearer ${SECRET}` },
        body: [issue('evt-1')],
      });

      // Assert
      expect(response.statusCode).toBe(202);
    });

    it('answers 202 when no automation wants the event, and when the automation is paused', async () => {
      // Arrange
      const test = await door();
      await test.post({ body: [eventBody({ type: 'other', id: 'evt-1' })] });
      test.journal.change('task-1', ({ repeat, ...task }) => ({
        ...task,
        ...(repeat ? { repeat: { ...repeat, paused: true } } : {}),
      }));

      // Act
      const { response } = await test.post({ body: [issue('evt-2')] });
      await flush();

      // Assert
      expect({ status: response.statusCode, sessions: test.runtime.sessions.length }).toEqual({
        status: 202,
        sessions: 0,
      });
    });

    it('accepts identity as the content encoding', async () => {
      // Arrange
      const test = await door();

      // Act
      const { response } = await test.post({
        headers: { 'content-encoding': 'Identity' },
        body: [issue('evt-1')],
      });

      // Assert
      expect(response.statusCode).toBe(202);
    });
  });

  describe('the request', () => {
    it.each([['OPTIONS'], ['GET'], ['PUT'], ['DELETE'], ['HEAD']])(
      'answers %s with 405 and no CORS header',
      async (method) => {
        // Arrange
        const test = await door();

        // Act
        const { response } = await test.post({ method });

        // Assert
        expect({
          status: response.statusCode,
          allow: response.headers.get('allow'),
          cors: [...response.headers.keys()].filter((name) => name.startsWith('access-control')),
        }).toEqual({ status: 405, allow: 'POST', cors: [] });
      },
    );

    it('answers 421 for a Host that is not this computer, and does not read the body, in the default mode and in remote mode', async () => {
      // Arrange
      const local = await door();
      const remote = await door('0.0.0.0');

      // Act
      const results = await Promise.all(
        [local, remote].map((test) =>
          test.post({ headers: { host: 'rebind.example' }, body: [issue('evt-1')] }),
        ),
      );

      // Assert
      expect(
        results.map(({ response, request }) => [response.statusCode, request.chunksRead]),
      ).toEqual([
        [421, 0],
        [421, 0],
      ]);
    });

    it('answers 421 for no Host', async () => {
      // Arrange
      const test = await door();

      // Act
      const { response } = await test.post({ headers: { host: undefined } });

      // Assert
      expect(response.statusCode).toBe(421);
    });

    it.each([
      ['an Origin of null', { origin: 'null' }],
      ['an Origin', { origin: 'https://evil.example' }],
      ['Sec-Fetch-Site alone', { 'Sec-Fetch-Site': 'cross-site' }],
      ['Sec-Fetch-Dest alone', { 'sec-fetch-dest': 'empty' }],
      ['Sec-Fetch-User alone', { 'sec-fetch-user': '?1' }],
    ])('answers 403 for %s, before any counter moves', async (_name, headers) => {
      // Arrange
      const test = await door();
      const preAuth = vi.spyOn(test.eventRateLimits, 'takePreAuth');
      const digest = vi.spyOn(test.eventSecrets, 'digest');

      // Act
      const { response, request } = await test.post({ headers, body: [issue('evt-1')] });

      // Assert
      expect({
        status: response.statusCode,
        preAuth: preAuth.mock.calls.length,
        digest: digest.mock.calls.length,
        read: request.chunksRead,
      }).toEqual({ status: 403, preAuth: 0, digest: 0, read: 0 });
    });

    it.each([
      ['a private address', '10.0.0.5', undefined],
      ['a private address that claims to be local', '10.0.0.5', { 'x-forwarded-for': '127.0.0.1' }],
      ['a public address', '203.0.113.9', undefined],
      ['an unknown address', undefined, undefined],
      ['a look-alike', '127.0.0.1.evil', undefined],
    ])('answers 403 for %s', async (_name, remoteAddress, headers) => {
      // Arrange
      const test = await door();

      // Act
      const { response } = await test.post({ remoteAddress, headers, body: [issue('evt-1')] });

      // Assert
      expect(response.statusCode).toBe(403);
    });

    it('answers 415 for a compressed body, without reading it', async () => {
      // Arrange
      const test = await door();

      // Act
      const { response, request } = await test.post({
        headers: { 'content-encoding': 'gzip' },
        body: [issue('evt-1')],
      });

      // Assert
      expect([response.statusCode, request.chunksRead]).toEqual([415, 0]);
    });

    it.each([
      ['a path with nothing after it', '/events/'],
      ['a path with more after it', `/events/${SOURCE_ID}/more`],
    ])('answers 404 for %s', async (_name, url) => {
      // Arrange
      const test = await door();

      // Act
      const { response } = await test.post({ url });

      // Assert
      expect(response.statusCode).toBe(404);
    });
  });

  describe('a browser’s marks', () => {
    it.each([
      ['Origin', 'https://evil.example'],
      ['Sec-Fetch-Site', 'cross-site'],
      ['Sec-Fetch-Dest', 'empty'],
      ['Sec-Fetch-User', '?1'],
      ['Sec-Fetch-Mode', 'navigate'],
      ['Sec-Fetch-Mode', 'no-cors'],
      ['Sec-Fetch-Mode', 'same-origin'],
      ['Sec-Fetch-Mode', ''],
      ['Sec-Fetch-Mode', 'CORS'],
    ])('answers 403 for a request with %s: %j', async (name, value) => {
      // Arrange
      const test = await door();

      // Act
      const { response, request } = await test.post({
        headers: { [name]: value },
        body: [issue('evt-1')],
      });

      // Assert
      expect([response.statusCode, response.result, request.chunksRead]).toEqual([
        403,
        'browser',
        0,
      ]);
    });
  });

  describe('who sends it', () => {
    it.each([
      ['a wrong secret', { sourceId: SOURCE_ID, secret: 'evs_wrong' }],
      ['a source that is not there', { sourceId: 'f'.repeat(32), secret: SECRET }],
      ['no Authorization', { headers: { authorization: undefined } }],
      ['Basic instead of Bearer', { headers: { authorization: `Basic ${SECRET}` } }],
      ['the office token as the bearer', { secret: OFFICE_TOKEN }],
      [
        'the secret in the query, not in a header',
        { url: `/events/${SOURCE_ID}?token=${SECRET}`, headers: { authorization: undefined } },
      ],
      ['an address that is not a source id', { url: '/events/..%2F..%2Fetc' }],
    ])('answers 401 for %s, the same every time', async (_name, setup) => {
      // Arrange
      const test = await door();

      // Act
      const { response, request } = await test.post({ ...setup, body: [issue('evt-1')] });

      // Assert
      expect({
        status: response.statusCode,
        body: response.body,
        read: request.chunksRead,
        sessions: test.runtime.sessions.length,
      }).toEqual({ status: 401, body: '{"result":"unauthorized"}', read: 0, sessions: 0 });
    });

    it('takes the secret after a thousand wrong ones, with the source’s limit untouched, no pause, and a Health notice from the tenth', async () => {
      // Arrange
      const test = await door();
      for (let batch = 0; batch < 4; batch += 1) {
        for (let index = 0; index < 250; index += 1) {
          await test.post({ secret: `evs_wrong-${batch}-${index}` });
        }
        test.clock.set(new Date(Date.parse(TEST_NOW) + (batch + 1) * MINUTE_MS).toISOString());
      }

      // Act
      const { response } = await test.post({ body: [issue('evt-1')] });

      // Assert
      expect({
        status: response.statusCode,
        paused: test.eventSourceRecords.find(SOURCE_ID)?.pausedAt,
        notices: test.notices.list().filter((notice) => notice.kind === 'eventSourceRefused')
          .length,
      }).toEqual({ status: 202, paused: undefined, notices: 1 });
    });

    it('takes the right secret after 300 wrong ones in a minute, and still refuses the 301st wrong one', async () => {
      // Arrange
      const test = await door();
      for (let index = 0; index < EVENT_PREAUTH_PER_MINUTE; index += 1)
        await test.post({ secret: `evs_wrong-${index}` });

      // Act
      const right = await test.post({ body: [issue('evt-1')] });
      const wrong = await test.post({ secret: 'evs_wrong-again' });

      // Assert
      expect({
        right: right.response.statusCode,
        wrong: wrong.response.statusCode,
        wait: wrong.response.headers.get('retry-after'),
      }).toEqual({ right: 202, wrong: 429, wait: '60' });
    });

    it('does not count right secrets against the limit of anyone', async () => {
      // Arrange
      const test = await door();
      for (let index = 0; index < EVENT_SOURCE_PER_MINUTE; index += 1)
        await test.post({ body: [issue(`evt-${index}`)] });

      // Act
      const wrong = await test.post({ secret: 'evs_wrong' });

      // Assert
      expect(wrong.response.statusCode).toBe(401);
    });

    it('answers 429 after 60 requests a minute from a source, with the time to wait', async () => {
      // Arrange
      const test = await door();
      for (let index = 0; index < EVENT_SOURCE_PER_MINUTE; index += 1) {
        await test.post({ body: [issue(`evt-${index}`, { n: index })] });
      }

      // Act
      const { response } = await test.post({ body: [issue('evt-last')] });

      // Assert
      expect([response.statusCode, response.headers.get('retry-after')]).toEqual([429, '60']);
    });

    it('answers 401 to the old secret of a source removed a millisecond ago, and no digest of it is left in the file', async () => {
      // Arrange
      const test = await door();
      const before = await test.post({ body: [issue('evt-1')] });
      await test.eventSources.remove(SOURCE_ID);
      test.clock.set(later(1));

      // Act
      const after = await test.post({ body: [issue('evt-2')] });
      await flush();

      // Assert
      expect({
        before: before.response.statusCode,
        after: after.response.statusCode,
        digests: await test.eventSourceSecrets.list(),
        rounds: test.runtime.lastSession.prompts.length,
      }).toEqual({ before: 202, after: 401, digests: [[], undefined], rounds: 1 });
    });

    it('answers 423 for a source paused for flooding, with the right secret', async () => {
      // Arrange
      const test = await door();
      await test.eventSourceRecords.save({
        ...test.eventSourceRecords.find(SOURCE_ID)!,
        pausedAt: TEST_NOW,
      });

      // Act
      const { response, request } = await test.post({ body: [issue('evt-1')] });

      // Assert
      expect([response.statusCode, response.result, request.chunksRead]).toEqual([
        423,
        'paused',
        0,
      ]);
    });
  });

  describe('signed events', () => {
    it('takes an event signed with the key of a source that signs', async () => {
      // Arrange
      const test = await signingDoor();
      const body = issue('evt-1');

      // Act
      const { response } = await test.post({ headers: test.sign(body, 'evt-1'), body: [body] });
      await flush();

      // Assert
      expect([response.statusCode, test.runtime.lastSession.prompts.length]).toEqual([202, 1]);
    });

    it.each([
      [
        'a signature made with another key',
        (t: Awaited<ReturnType<typeof signingDoor>>, b: Buffer) =>
          t.sign(b, 'evt-1', 0, 'evk_other'),
      ],
      [
        'a timestamp 5 minutes and 1 ms from the clock',
        (t: Awaited<ReturnType<typeof signingDoor>>, b: Buffer) => t.sign(b, 'evt-1', -300.001),
      ],
      [
        'a timestamp 5 minutes and 1 ms ahead of the clock',
        (t: Awaited<ReturnType<typeof signingDoor>>, b: Buffer) => t.sign(b, 'evt-1', 300.001),
      ],
      ['no signature headers', () => ({})],
      [
        'the header secret as the key',
        (t: Awaited<ReturnType<typeof signingDoor>>, b: Buffer) => t.sign(b, 'evt-1', 0, SECRET),
      ],
      [
        'a signature for another id',
        (t: Awaited<ReturnType<typeof signingDoor>>, b: Buffer) => t.sign(b, 'evt-2'),
      ],
      [
        'a header sent twice',
        (t: Awaited<ReturnType<typeof signingDoor>>, b: Buffer) => ({
          ...t.sign(b, 'evt-1'),
          'x-event-signature': [t.sign(b, 'evt-1')['x-event-signature']!, 'sha256=00'],
        }),
      ],
    ])('answers 401 for %s, starts nothing, and does not remember the id', async (_name, prove) => {
      // Arrange
      const test = await signingDoor();
      const body = issue('evt-1');

      // Act
      const { response } = await test.post({ headers: prove(test, body), body: [body] });
      const again = await test.post({ headers: test.sign(body, 'evt-1'), body: [body] });

      // Assert
      expect({
        status: response.statusCode,
        result: response.result,
        again: again.response.statusCode,
        audited: test.audit.lines.map(({ code }) => code),
      }).toEqual({ status: 401, result: 'signature', again: 202, audited: ['signature'] });
    });

    it('answers 401 for the right signature with no valid header secret (TM-43)', async () => {
      // Arrange
      const test = await signingDoor();
      const body = issue('evt-1');

      // Act
      const { response, request } = await test.post({
        secret: 'evs_wrong',
        headers: test.sign(body, 'evt-1'),
        body: [body],
      });

      // Assert
      expect([response.statusCode, response.result, request.chunksRead]).toEqual([
        401,
        'unauthorized',
        0,
      ]);
    });

    it('takes a signed event after any number of wrong signatures, and tells their sender to wait', async () => {
      // Arrange
      const test = await signingDoor();
      const body = issue('evt-1');
      const wrong = () =>
        test.post({ headers: test.sign(body, 'evt-1', 0, 'evk_other'), body: [body] });
      for (let index = 0; index < EVENT_FLOOD_EVENTS; index += 1) await wrong();
      const over = await wrong();

      // Act
      const { response } = await test.post({ headers: test.sign(body, 'evt-1'), body: [body] });

      // Assert
      expect({
        over: [over.response.statusCode, over.response.result],
        retry: over.response.headers.get('retry-after'),
        status: response.statusCode,
      }).toEqual({ over: [429, 'rate'], retry: '60', status: 202 });
    });

    it('answers a paused source that signs without reading the body', async () => {
      // Arrange
      const test = await signingDoor();
      const [source] = await test.eventSourceRecords.get(SOURCE_ID);
      await test.eventSourceRecords.save({ ...source!, pausedAt: TEST_NOW });

      // Act
      const { response, request } = await test.post({ body: [issue('evt-1')] });

      // Assert
      expect([response.statusCode, response.result, request.chunksRead]).toEqual([
        423,
        'paused',
        0,
      ]);
    });

    it('takes a signed event whose connection gives no address, once remote senders are on', async () => {
      // Arrange
      const test = await signingDoor('0.0.0.0', true);
      const body = issue('evt-1');

      // Act
      const { response } = await test.post({
        remoteAddress: undefined,
        headers: test.sign(body, 'evt-1'),
        body: [body],
      });

      // Assert
      expect(response.statusCode).toBe(202);
    });

    it('reads only so many bodies of a source that signs at once', async () => {
      // Arrange
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const test = await signingDoor();
      const slow = Array.from({ length: EVENT_UNPROVEN_READING_PER_PEER }, () =>
        test.post({ stalls: true }),
      );
      await vi.advanceTimersByTimeAsync(0);

      // Act
      const { response, request } = await test.post({ body: [issue('evt-1')] });
      await vi.advanceTimersByTimeAsync(EVENT_BODY_TIMEOUT_MS);
      await Promise.all(slow);
      vi.useRealTimers();
      const body = issue('evt-2');
      const after = await test.post({ headers: test.sign(body, 'evt-2'), body: [body] });

      // Assert
      expect([response.statusCode, response.result, request.chunksRead]).toEqual([429, 'busy', 0]);
      expect(after.response.statusCode).toBe(202);
    });

    it('does not ask a source that does not sign for the headers', async () => {
      // Arrange
      const test = await door();

      // Act
      const { response } = await test.post({
        headers: { 'x-event-signature': 'sha256=junk' },
        body: [issue('evt-1')],
      });

      // Assert
      expect(response.statusCode).toBe(202);
    });

    it('never writes a signature, a timestamp or a key where the office logs', async () => {
      // Arrange
      const test = await signingDoor();
      const body = issue('evt-1');
      const headers = test.sign(body, 'evt-1', 0, 'evk_other');

      // Act
      await test.post({ headers, body: [body] });

      // Assert
      const logged = JSON.stringify([test.audit.lines, test.eventLogRecords.all()]);
      expect([
        logged.includes(headers['x-event-signature']),
        logged.includes(SIGNING_KEY),
        logged.includes('evk_other'),
      ]).toEqual([false, false, false]);
    });
  });

  describe('remote senders', () => {
    const REMOTE_PEER = '203.0.113.9';
    const remoteHost = { host: 'office.example:4517' };

    it('takes a sender on another computer, whatever the Host, for a source that signs, once the switch is on', async () => {
      // Arrange
      const test = await signingDoor('0.0.0.0', true);
      const body = issue('evt-1');

      // Act
      const { response } = await test.post({
        remoteAddress: REMOTE_PEER,
        headers: { ...remoteHost, ...test.sign(body, 'evt-1') },
        body: [body],
      });
      await flush();

      // Assert
      expect([response.statusCode, test.runtime.lastSession.prompts.length]).toEqual([202, 1]);
    });

    it('refuses a sender on another computer for a source that does not sign, with the right secret (TM-42)', async () => {
      // Arrange
      const test = await door('0.0.0.0', true);

      // Act
      const { response, request } = await test.post({
        remoteAddress: REMOTE_PEER,
        headers: remoteHost,
        body: [issue('evt-1')],
      });

      // Assert
      expect({
        status: response.statusCode,
        result: response.result,
        read: request.chunksRead,
        audited: test.audit.lines.map(({ code, sourceId }) => [code, sourceId]),
      }).toEqual({
        status: 403,
        result: 'unsigned-remote',
        read: 0,
        audited: [['unsigned-remote', SOURCE_ID]],
      });
    });

    it('answers a sender on another computer with a wrong secret exactly as it answers any other', async () => {
      // Arrange
      const test = await door('0.0.0.0', true);

      // Act
      const { response } = await test.post({
        remoteAddress: REMOTE_PEER,
        headers: remoteHost,
        secret: 'evs_wrong',
        body: [issue('evt-1')],
      });

      // Assert
      expect([response.statusCode, response.result]).toEqual([401, 'unauthorized']);
    });

    it('still takes a program on this computer into a source that does not sign', async () => {
      // Arrange
      const test = await door('0.0.0.0', true);

      // Act
      const { response } = await test.post({ body: [issue('evt-1')] });

      // Assert
      expect(response.statusCode).toBe(202);
    });

    it.each([
      ['an Origin', { origin: 'https://evil.example' }],
      ['Sec-Fetch-Site', { 'sec-fetch-site': 'cross-site' }],
    ])('still refuses %s from a sender on another computer', async (_name, headers) => {
      // Arrange
      const test = await signingDoor('0.0.0.0', true);
      const body = issue('evt-1');

      // Act
      const { response } = await test.post({
        remoteAddress: REMOTE_PEER,
        headers: { ...remoteHost, ...headers, ...test.sign(body, 'evt-1') },
        body: [body],
      });

      // Assert
      expect([response.statusCode, response.result]).toEqual([403, 'browser']);
    });

    it.each([
      ['remote access on, the switch off', '0.0.0.0', false],
      ['the office only on this computer, the switch on', '127.0.0.1', true],
    ])('refuses a sender on another computer with %s', async (_name, host, remoteEvents) => {
      // Arrange
      const test = await signingDoor(host, remoteEvents);
      const body = issue('evt-1');

      // Act
      const { response, request } = await test.post({
        remoteAddress: REMOTE_PEER,
        headers: { host: '127.0.0.1:4517', ...test.sign(body, 'evt-1') },
        body: [body],
      });

      // Assert
      expect([response.statusCode, response.result, request.chunksRead]).toEqual([403, 'peer', 0]);
    });

    it.each([
      ['a Host that is not this computer’s', { host: 'office.example:4517' }],
      ['X-Forwarded-For', { 'x-forwarded-for': '203.0.113.9' }],
      ['Forwarded', { forwarded: 'for=203.0.113.9' }],
      ['X-Forwarded-Host', { 'x-forwarded-host': 'office.example' }],
      ['X-Forwarded-Port', { 'x-forwarded-port': '443' }],
      ['any other X-Forwarded- header', { 'x-forwarded-client-cert': 'none' }],
      ['X-Real-IP', { 'x-real-ip': '203.0.113.9' }],
      ['Via', { via: '1.1 proxy' }],
    ])(
      'refuses an unsigned source a local proxy passes on with %s, with the switch on',
      async (_name, headers) => {
        // Arrange
        const test = await door('0.0.0.0', true);

        // Act
        const { response, request } = await test.post({ headers, body: [issue('evt-1')] });

        // Assert
        expect([response.statusCode, response.result, request.chunksRead]).toEqual([
          403,
          'unsigned-remote',
          0,
        ]);
      },
    );

    it('takes what a local proxy passes on for a source that signs, with the switch on', async () => {
      // Arrange
      const test = await signingDoor('0.0.0.0', true);
      const body = issue('evt-1');

      // Act
      const { response } = await test.post({
        headers: {
          host: 'office.example:4517',
          'x-forwarded-for': '203.0.113.9',
          ...test.sign(body, 'evt-1'),
        },
        body: [body],
      });

      // Assert
      expect(response.statusCode).toBe(202);
    });

    it('does not take the address a proxy says the sender has for the sender’s own', async () => {
      // Arrange
      const test = await door('0.0.0.0', true);

      // Act
      const { response } = await test.post({
        remoteAddress: REMOTE_PEER,
        headers: { ...remoteHost, 'x-forwarded-for': '127.0.0.1' },
        body: [issue('evt-1')],
      });

      // Assert
      expect(response.statusCode).toBe(403);
    });
  });

  describe('the body', () => {
    it('answers 413 for a declared size over 64 KB, without reading it', async () => {
      // Arrange
      const test = await door();

      // Act
      const { response, request } = await test.post({
        headers: { 'content-length': String(MAX_EVENT_BODY_BYTES + 1) },
        body: [issue('evt-1')],
      });

      // Assert
      expect({
        status: response.statusCode,
        read: request.chunksRead,
        history: test.eventLogRecords
          .find(SOURCE_ID)
          ?.history.map(({ outcome, reason, size }) => [outcome, reason, size]),
      }).toEqual({
        status: 413,
        read: 0,
        history: [['refused', 'too-large', MAX_EVENT_BODY_BYTES + 1]],
      });
    });

    it('answers 413 for 65 KB of JSON sent in chunks with no declared size, and keeps none of it', async () => {
      // Arrange
      const test = await door();
      const big = Buffer.from(
        JSON.stringify({ type: 'a', id: 'b', summary: 'x'.repeat(65 * 1024) }),
      );

      // Act
      const { response, request } = await test.post({
        body: [big.subarray(0, 30000), big.subarray(30000, 60000), big.subarray(60000)],
      });

      // Assert
      expect({
        status: response.statusCode,
        chunks: request.chunksRead,
        kept: JSON.stringify(test.eventLogRecords.all()).includes('xxxx'),
      }).toEqual({ status: 413, chunks: 3, kept: false });
    });

    it('takes a body of exactly 64 KB', async () => {
      // Arrange
      const test = await door();
      const base = JSON.stringify({ type: 'issue.opened', id: 'evt-1', summary: '' });
      const exact = Buffer.from(
        JSON.stringify({
          type: 'issue.opened',
          id: 'evt-1',
          summary: 'x'.repeat(MAX_EVENT_BODY_BYTES - base.length),
        }),
      );

      // Act
      const { response } = await test.post({ body: [exact] });

      // Assert
      expect([exact.length, response.statusCode]).toEqual([MAX_EVENT_BODY_BYTES, 202]);
    });

    it('answers 408 for a sender that stalls, once the time is up, writes it before it ends the connection', async () => {
      // Arrange
      vi.useFakeTimers();
      try {
        const test = await door();
        const request = new FakeRequest({
          sourceId: SOURCE_ID,
          secret: SECRET,
          body: [Buffer.from('{"type":')],
          stalls: true,
        });
        const response = new FakeResponse();
        const end = vi.spyOn(response, 'end');
        const destroy = vi.spyOn(request, 'destroy');
        const pending = test.ingress.handle(request, response);

        // Act
        await vi.advanceTimersByTimeAsync(EVENT_BODY_TIMEOUT_MS - 1);
        const early = { lines: test.audit.lines.length, destroyed: destroy.mock.calls.length };
        await vi.advanceTimersByTimeAsync(1);
        await pending;

        // Assert
        expect({
          early,
          status: response.statusCode,
          written: response.body,
          answeredFirst: end.mock.invocationCallOrder[0]! < destroy.mock.invocationCallOrder[0]!,
          destroyed: request.destroyed,
          history: test.eventLogRecords
            .find(SOURCE_ID)
            ?.history.map(({ outcome, reason }) => [outcome, reason]),
        }).toEqual({
          early: { lines: 0, destroyed: 0 },
          status: 408,
          written: '{"result":"timeout"}',
          answeredFirst: true,
          destroyed: true,
          history: [['refused', 'timeout']],
        });
      } finally {
        vi.useRealTimers();
      }
    });

    it.each([
      ['not JSON', Buffer.from('not json'), 400, 'shape'],
      ['a list', Buffer.from('[1]'), 400, 'shape'],
      ['no id', eventBody({ type: 'a' }), 400, 'shape'],
      ['too deep', eventBody({ type: 't', id: 'i', data: nested(12) }), 400, 'too-deep'],
    ])('answers 400 for a body that is %s', async (_name, body, status, reason) => {
      // Arrange
      const test = await door();

      // Act
      const { response } = await test.post({ body: [body] });

      // Assert
      expect([response.statusCode, response.result]).toEqual([status, reason]);
    });

    it('answers 409 for an id it saw in the last 24 hours', async () => {
      // Arrange
      const test = await door();
      await test.post({ body: [issue('evt-1')] });

      // Act
      const { response } = await test.post({ body: [issue('evt-1')] });

      // Assert
      expect([response.statusCode, response.result]).toEqual([409, 'duplicate']);
    });

    it('answers 202 for an event up to the cap of rounds an hour, then keeps taking events', async () => {
      // Arrange
      const test = await door();

      // Act
      const statuses: number[] = [];
      for (let index = 0; index <= EVENT_ROUNDS_PER_HOUR; index += 1) {
        const { response } = await test.post({ body: [issue(`evt-${index}`)] });
        statuses.push(response.statusCode);
        await flush();
        test.runtime.sessions.at(-1)?.finishTurn();
        await flush();
        test.journal.change('task-1', (task) => ({ ...task, status: 'idle' }));
      }

      // Assert
      expect({
        all: statuses.every((status) => status === 202),
        rounds: test.runtime.sessions.flatMap((s) => s.prompts).length,
      }).toEqual({
        all: true,
        rounds: EVENT_ROUNDS_PER_HOUR,
      });
    });
  });

  describe('the same answer, whatever was wrong', () => {
    it('answers a wrong secret, an unknown source, a bad address, no secret and a paused source with the same bytes', async () => {
      // Arrange
      const test = await door();
      await test.eventSourceRecords.save({
        ...test.eventSourceRecords.find(SOURCE_ID)!,
        pausedAt: TEST_NOW,
      });
      const setups: PostSetup[] = [
        { secret: 'evs_wrong' },
        { sourceId: 'f'.repeat(32) },
        { url: '/events/NOT-AN-ID' },
        { url: `/events/${'a'.repeat(65)}` },
        { headers: { authorization: undefined } },
      ];

      // Act
      const answers: string[] = [];
      for (const setup of setups) answers.push(wire((await test.post(setup)).response));

      // Assert
      expect(new Set(answers)).toEqual(
        new Set([
          JSON.stringify([
            401,
            [
              ['cache-control', 'no-store'],
              ['connection', 'close'],
              ['content-type', 'application/json; charset=utf-8'],
              ['x-content-type-options', 'nosniff'],
            ],
            '{"result":"unauthorized"}',
          ]),
        ]),
      );
    });

    it('answers an unknown source, a bad id and a wrong secret with the same bytes once 300 wrong secrets have filled the shared bucket', async () => {
      // Arrange
      const test = await door();
      for (let index = 0; index < EVENT_PREAUTH_PER_MINUTE; index += 1)
        await test.post({ secret: `evs_wrong-${index}` });

      // Act
      const unknown = await test.post({ sourceId: 'f'.repeat(32), secret: 'evs_wrong' });
      const badId = await test.post({ url: '/events/NOT-AN-ID' });
      const wrong = await test.post({ secret: 'evs_wrong-again' });

      // Assert
      expect(wrong.response.statusCode).toBe(429);
      expect([wire(unknown.response), wire(badId.response)]).toEqual([
        wire(wrong.response),
        wire(wrong.response),
      ]);
    });

    it('keeps answering 401, the same, once ten wrong secrets have told the user', async () => {
      // Arrange
      const test = await door();
      const before = wire((await test.post({ secret: 'evs_wrong' })).response);
      for (let index = 0; index < 12; index += 1) await test.post({ secret: `evs_wrong-${index}` });

      // Act
      const after = wire((await test.post({ secret: 'evs_wrong' })).response);

      // Assert
      expect(after).toBe(before);
    });

    it('answers 401, not 429, to a wrong secret while the source is at its limit, the same as for a source that is not there', async () => {
      // Arrange
      const test = await door();
      for (let index = 0; index < EVENT_SOURCE_PER_MINUTE; index += 1)
        await test.post({ body: [eventBody({ type: 'other', id: `evt-${index}` })] });
      const full = await test.post({ body: [eventBody({ type: 'other', id: 'evt-more' })] });

      // Act
      const wrong = await test.post({ secret: 'evs_wrong' });
      const unknown = await test.post({ sourceId: 'f'.repeat(32), secret: 'evs_wrong' });

      // Assert
      expect([full.response.statusCode, wire(wrong.response)]).toEqual([
        429,
        wire(unknown.response),
      ]);
      expect(wrong.response.statusCode).toBe(401);
    });
  });

  describe('the edges of the limits', () => {
    it('takes the 300th request of anyone in a minute, refuses the 301st until the minute is over', async () => {
      // Arrange
      const test = await door();
      const statuses: number[] = [];
      for (let index = 0; index < 300; index += 1)
        statuses.push((await test.post({ secret: 'x' })).response.statusCode);

      // Act
      const full = await test.post({ secret: 'x' });
      test.clock.set(later(MINUTE_MS - 1));
      const almost = await test.post({ secret: 'x' });
      test.clock.set(later(MINUTE_MS));
      const open = await test.post({ secret: 'x' });

      // Assert
      expect({
        beforeTheLimit: new Set(statuses),
        full: [full.response.statusCode, full.response.headers.get('retry-after')],
        almost: [almost.response.statusCode, almost.response.headers.get('retry-after')],
        open: open.response.statusCode,
      }).toEqual({
        beforeTheLimit: new Set([401]),
        full: [429, '60'],
        almost: [429, '1'],
        open: 401,
      });
    });

    it('takes the 60th event of a source in a minute, refuses the 61st until the minute is over', async () => {
      // Arrange
      const test = await door();
      const statuses: number[] = [];
      for (let index = 0; index < 60; index += 1)
        statuses.push(
          (await test.post({ body: [eventBody({ type: 'other', id: `evt-${index}` })] })).response
            .statusCode,
        );

      // Act
      const full = await test.post({ body: [eventBody({ type: 'other', id: 'evt-a' })] });
      test.clock.set(later(MINUTE_MS - 1));
      const almost = await test.post({ body: [eventBody({ type: 'other', id: 'evt-b' })] });
      test.clock.set(later(MINUTE_MS));
      const open = await test.post({ body: [eventBody({ type: 'other', id: 'evt-c' })] });

      // Assert
      expect({
        beforeTheLimit: new Set(statuses),
        full: full.response.statusCode,
        almost: almost.response.statusCode,
        open: open.response.statusCode,
      }).toEqual({ beforeTheLimit: new Set([202]), full: 429, almost: 429, open: 202 });
    });

    it('refuses the id of an event for 24 hours to the millisecond, and takes it again then', async () => {
      // Arrange
      const test = await door();
      await test.post({ body: [eventBody({ type: 'other', id: 'evt-1' })] });

      // Act
      test.clock.set(later(DEDUPE_WINDOW_MS - 1));
      const almost = await test.post({ body: [eventBody({ type: 'other', id: 'evt-1' })] });
      test.clock.set(later(DEDUPE_WINDOW_MS));
      const over = await test.post({ body: [eventBody({ type: 'other', id: 'evt-1' })] });

      // Assert
      expect([almost.response.statusCode, over.response.statusCode]).toEqual([409, 202]);
    });
  });

  describe('hostile input', () => {
    it.each([
      ['localhost.evil.example'],
      ['127.0.0.1.evil.example'],
      ['evil.example:127.0.0.1'],
      ['localhost@evil.example'],
      ['0.0.0.0'],
      [''],
    ])('answers 421 for the Host %j, before the secret is looked at', async (host) => {
      // Arrange
      const test = await door();
      const digest = vi.spyOn(test.eventSecrets, 'digest');

      // Act
      const { response } = await test.post({ headers: { host }, body: [issue('evt-1')] });

      // Assert
      expect([response.statusCode, digest.mock.calls.length]).toEqual([421, 0]);
    });

    it('answers 421 for a Host that continues after the bracketed address, as in "[::1].evil.example"', async () => {
      // Arrange
      const test = await door();

      // Act
      const { response } = await test.post({
        headers: { host: '[::1].evil.example' },
        body: [issue('evt-1')],
      });

      // Assert
      expect(response.statusCode).toBe(421);
    });

    it.each([['localhost:4517'], ['LOCALHOST'], ['[::1]:4517'], ['127.0.0.1']])(
      'takes the Host %s',
      async (host) => {
        // Arrange
        const test = await door();

        // Act
        const { response } = await test.post({ headers: { host }, body: [issue('evt-1')] });

        // Assert
        expect(response.statusCode).toBe(202);
      },
    );

    it.each([['br'], ['deflate'], ['compress'], ['GZIP'], ['gzip, identity'], ['x-unknown']])(
      'answers 415 for the content encoding %j, without reading the body',
      async (encoding) => {
        // Arrange
        const test = await door();

        // Act
        const { response, request } = await test.post({
          headers: { 'content-encoding': encoding },
          body: [issue('evt-1')],
        });

        // Assert
        expect([response.statusCode, request.chunksRead]).toEqual([415, 0]);
      },
    );

    it('takes a body of 64 KB that is declared as 64 KB', async () => {
      // Arrange
      const test = await door();
      const base = JSON.stringify({ type: 'other', id: 'evt-1', summary: '' });
      const exact = Buffer.from(
        JSON.stringify({
          type: 'other',
          id: 'evt-1',
          summary: 'x'.repeat(MAX_EVENT_BODY_BYTES - base.length),
        }),
      );

      // Act
      const { response } = await test.post({
        headers: { 'content-length': String(MAX_EVENT_BODY_BYTES) },
        body: [exact],
      });

      // Assert
      expect([exact.length, response.statusCode]).toEqual([MAX_EVENT_BODY_BYTES, 202]);
    });

    it('answers 413 for a body of 64 KB and one byte sent with no declared size, and says how big it was cut at', async () => {
      // Arrange
      const test = await door();
      const over = Buffer.alloc(MAX_EVENT_BODY_BYTES + 1, 'x');

      // Act
      const { response } = await test.post({ body: [over] });

      // Assert
      expect({
        status: response.statusCode,
        history: test.eventLogRecords
          .find(SOURCE_ID)
          ?.history.map(({ outcome, reason, size }) => [outcome, reason, size]),
      }).toEqual({
        status: 413,
        history: [['refused', 'too-large', MAX_EVENT_BODY_BYTES + 1]],
      });
    });

    it.each([['0'], ['10'], ['abc'], ['-1'], ['']])(
      'answers 413 for a body over 64 KB whatever Content-Length says (%j), and stops reading at the cap',
      async (declared) => {
        // Arrange
        const test = await door();
        const drip = Array.from({ length: 80 }, () => Buffer.alloc(1000, 'x'));

        // Act
        const { response, request } = await test.post({
          headers: { 'content-length': declared },
          body: drip,
        });

        // Assert
        expect([response.statusCode, request.chunksRead]).toEqual([
          413,
          Math.floor(MAX_EVENT_BODY_BYTES / 1000) + 1,
        ]);
      },
    );

    it('leaves no timer running after a body was read in time', async () => {
      // Arrange
      vi.useFakeTimers();
      try {
        const test = await door();
        const before = vi.getTimerCount();

        // Act
        const { response } = await test.post({ body: [eventBody({ type: 'other', id: 'evt-1' })] });

        // Assert
        expect([response.statusCode, vi.getTimerCount()]).toEqual([202, before]);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('one connection', () => {
    it('handles no further request on a connection once it refused one, even one already queued', async () => {
      // Arrange
      const test = await door();
      const socket = { remoteAddress: '127.0.0.1' };
      const refused = new FakeRequest({ sourceId: SOURCE_ID, secret: 'evs_wrong', socket });
      const queued = new FakeRequest({ sourceId: SOURCE_ID, secret: SECRET, socket });
      const first = new FakeResponse();
      const second = new FakeResponse();

      // Act
      await Promise.all([test.ingress.handle(refused, first), test.ingress.handle(queued, second)]);

      // Assert
      expect({
        first: first.statusCode,
        second: second.statusCode,
        read: queued.chunksRead,
        history: test.eventLogRecords.find(SOURCE_ID)?.history.length ?? 0,
      }).toEqual({ first: 401, second: 0, read: 0, history: 0 });
    });

    it('handles queued requests in order on a connection that refused nothing', async () => {
      // Arrange
      const test = await door();
      const socket = { remoteAddress: '127.0.0.1' };
      const one = new FakeRequest({
        sourceId: SOURCE_ID,
        secret: SECRET,
        socket,
        body: [issue('evt-1')],
      });
      const two = new FakeRequest({
        sourceId: SOURCE_ID,
        secret: SECRET,
        socket,
        body: [issue('evt-2')],
      });
      const first = new FakeResponse();
      const second = new FakeResponse();

      // Act
      await Promise.all([test.ingress.handle(one, first), test.ingress.handle(two, second)]);

      // Assert
      expect([first.statusCode, second.statusCode]).toEqual([202, 202]);
    });

    it('handles no further request on a connection where a request failed unexpectedly', async () => {
      // Arrange
      const test = await door();
      const socket = { remoteAddress: '127.0.0.1' };
      const broken = new FakeResponse();
      vi.spyOn(broken, 'end').mockImplementation(() => {
        throw new Error('socket gone');
      });
      const next = new FakeResponse();

      // Act
      const failed = test.ingress.handle(
        new FakeRequest({ sourceId: SOURCE_ID, secret: SECRET, socket, body: [issue('evt-1')] }),
        broken,
      );
      const after = test.ingress.handle(
        new FakeRequest({ sourceId: SOURCE_ID, secret: SECRET, socket, body: [issue('evt-2')] }),
        next,
      );

      // Assert
      await expect(failed).rejects.toThrow('socket gone');
      await after;
      expect(next.statusCode).toBe(0);
    });
  });

  describe('what it writes', () => {
    it('logs a refusal as metadata only: a code, the source when it is known, and a size', async () => {
      // Arrange
      const test = await door();

      // Act
      await test.post({ secret: 'evs_wrong' });
      await test.post({ headers: { 'content-length': '70000' }, body: [] });

      // Assert
      expect(test.audit.lines).toEqual([
        { at: TEST_NOW, code: 'unauthorized' },
        { at: TEST_NOW, code: 'too-large', sourceId: SOURCE_ID, size: 70000 },
      ]);
    });

    it('never logs a body, a header value or a secret', async () => {
      // Arrange
      const test = await door();

      // Act
      await test.post({
        secret: 'evs_wrong-secret-value',
        headers: { 'x-custom': 'custom-header-value' },
        body: [eventBody({ type: 'a', id: 'b', summary: 'summary-from-sender' })],
      });
      await test.post({ method: 'OPTIONS', body: [issue('evt-1')] });
      await test.post({ body: [Buffer.from('body-of-a-bad-event')] });

      // Assert
      const logged = JSON.stringify(test.audit.lines);
      expect(
        [
          'evs_wrong-secret-value',
          'custom-header-value',
          'summary-from-sender',
          'body-of-a-bad-event',
          SECRET,
        ].some((value) => logged.includes(value)),
      ).toBe(false);
    });
  });

  describe('error handling', () => {
    it('answers 503 when the office cannot read its sources', async () => {
      // Arrange
      const test = await door();
      test.eventSourceRecords.failOn('get', new StorageFailure('disk'));

      // Act
      const { response } = await test.post({ body: [issue('evt-1')] });

      // Assert
      expect([response.statusCode, response.result]).toEqual([503, 'storage']);
    });

    it('answers 503 when the office cannot keep the event’s id', async () => {
      // Arrange
      const test = await door();
      test.eventLogRecords.failOn('save', new StorageFailure('disk'));

      // Act
      const { response } = await test.post({ body: [issue('evt-1')] });

      // Assert
      expect([response.statusCode, response.result]).toEqual([503, 'storage']);
    });

    it('answers 500 when something unexpected fails, and says nothing of it', async () => {
      // Arrange
      const test = await door();
      vi.spyOn(test.eventIntake, 'authenticate').mockRejectedValue(new Error('secret detail'));

      // Act
      const { response } = await test.post({ body: [issue('evt-1')] });

      // Assert
      expect([response.statusCode, response.body, test.audit.lines]).toEqual([
        500,
        '{"result":"error"}',
        [{ at: TEST_NOW, code: 'error' }],
      ]);
    });

    it('answers 400 for a body whose connection broke before it was whole', async () => {
      // Arrange
      const test = await door();
      const request = new FakeRequest({ sourceId: SOURCE_ID, secret: SECRET });
      request[Symbol.asyncIterator] = async function* () {
        yield Buffer.from('{');
        throw new Error('connection reset');
      };
      const response = new FakeResponse();

      // Act
      await test.ingress.handle(request, response);

      // Assert
      expect([response.statusCode, response.result]).toEqual([400, 'aborted']);
    });
  });
});
