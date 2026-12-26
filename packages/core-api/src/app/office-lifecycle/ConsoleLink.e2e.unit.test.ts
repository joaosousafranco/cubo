import { OfficeTesting } from '../../../test/OfficeTesting';
import { ConsolePairing } from '../../domain/services/console-pairing/ConsolePairing';

/** The page of a link the person opens is paired with its one-time code, and the code and the token stay apart. */
describe('A new console link (end to end)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(() => office.dispose());

  /** The launch code the link names in its fragment. */
  const codeOf = (link: string | undefined): string => link?.split('#pair=')[1] ?? '';

  describe('happy path', () => {
    it('answers a request on the person’s channel with a link to this office, and no request over the web makes one', async () => {
      // Arrange
      await office.start({ listen: true });

      // Act
      office.consoleLinks.ask();
      const web = await office.run('console.link');

      // Assert
      expect({ sent: office.consoleLinks.sent, web: web.ok }).toEqual({
        sent: [expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/#pair=[\w-]{43}$/)],
        web: false,
      });
    });

    it('swaps the startup link’s code once for the token and a key, and no file, event or line holds either', async () => {
      // Arrange
      await office.start({ listen: true });
      const code = codeOf(office.startupLines[0]);
      const socket = await office.socket('/api/events?client=test');
      const heard = new Promise<string>((resolve) =>
        socket.once('message', (data) => resolve(String(data))),
      );

      // Act
      const paired = await office.pair(code);
      const again = await office.pair(code);
      const snapshot = await heard;
      socket.close();
      const key: string = paired.body.key;
      const holdingToken = (await office.filesHolding(office.accessToken)).filter(
        (file) => file !== 'global/token',
      );

      // Assert
      expect({
        lines: office.startupLines.join('\n').includes(office.accessToken),
        paired: { status: paired.status, token: paired.body.token === office.accessToken },
        key: key.length,
        again: again.status,
        files: [holdingToken, await office.filesHolding(key), await office.filesHolding(code)],
        events: [snapshot.includes(office.accessToken), snapshot.includes(key)],
        hub: JSON.stringify(office.events()).includes(key),
      }).toEqual({
        lines: false,
        paired: { status: 200, token: true },
        key: 43,
        again: 401,
        files: [[], [], []],
        events: [false, false],
        hub: false,
      });
    });

    it('stops holding the key of a code that was shown twice, and tells a console it is unpaired until it sends a key it holds', async () => {
      // Arrange
      await office.start({ listen: true });
      const code = codeOf(office.startupLines[0]);
      const first = await office.pair(code);
      const pairing = office.get(ConsolePairing);

      // Act
      const heldBefore = pairing.holds(first.body.key);
      await office.pair(code);
      const status = await office.read('/api/pair/status');

      // Assert
      expect({ heldBefore, heldAfter: pairing.holds(first.body.key), status }).toEqual({
        heldBefore: true,
        heldAfter: false,
        status: { paired: false },
      });
    });
  });

  describe('error handling', () => {
    it('does not trust the Origin: a page of the console’s origin with a wrong code is refused, whoever sends it', async () => {
      // Arrange
      await office.start({ listen: true });

      // Act
      const forged = await office.pair('not-a-code');
      const guessed = await office.pair(office.accessToken);
      const elsewhere = await office.pair(codeOf(office.startupLines[0]), 'http://127.0.0.1:5173');
      const none = await office.pair(codeOf(office.startupLines[0]), null);

      // Assert
      expect({ forged, guessed, elsewhere, none }).toEqual({
        forged: { status: 401, body: { name: 'PairingFailure', reason: 'unknown' } },
        guessed: { status: 401, body: { name: 'PairingFailure', reason: 'unknown' } },
        elsewhere: { status: 403, body: { name: 'WrongOriginFailure' } },
        none: { status: 403, body: { name: 'WrongOriginFailure' } },
      });
    });

    it('asks for the token and the console’s origin however the letters of /api are cased', async () => {
      // Arrange
      await office.start({ listen: true });

      // Act
      const snapshot = await fetch(`${office.consoleOrigin}/API/snapshot`);
      const pair = await fetch(`${office.consoleOrigin}/Api/pair`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1:5173' },
        body: JSON.stringify({ code: codeOf(office.startupLines[0]) }),
      });

      // Assert
      expect({ snapshot: snapshot.status, pair: pair.status }).toEqual({
        snapshot: 401,
        pair: 403,
      });
    });
  });
});
