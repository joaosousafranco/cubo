import { OfficeTesting } from '../../../test/OfficeTesting';

const RULE = { kind: 'instruction', title: 'Tests first', text: 'Write the test before the code.' };

/** What decides for agents or changes what they follow needs the paired console; reading and chatting need the token only. */
describe('Approval commands (end to end)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(() => office.dispose());

  describe('happy path', () => {
    it('runs a rule command for a paired console, and keeps reading on the token alone', async () => {
      // Arrange
      await office.start({ listen: true });
      const key = office.consoleKey;

      // Act
      const added = await office.runWithKey(key, 'rules.add', RULE);
      const read = await office.snapshot();

      // Assert
      expect({
        status: added.status,
        ok: added.body.ok,
        rules: read.rules.filter((rule) => rule.title === RULE.title).length,
      }).toEqual({
        status: 200,
        ok: true,
        rules: 1,
      });
    });
  });

  describe('error handling', () => {
    it('refuses the token alone, and the office’s own key is not enough once the office has started again', async () => {
      // Arrange
      await office.start({ listen: true });
      const key = office.consoleKey;
      await office.runWithKey(key, 'rules.add', RULE);

      // Act
      const tokenOnly = await office.runWithToken('rules.add', RULE);
      const heldBefore = await office.holdsKey(key);
      await office.stop();
      await office.start({ listen: true });
      const afterRestart = await office.runWithKey(key, 'rules.add', RULE);
      const snapshot = await office.snapshot();
      const heldAfter = await office.holdsKey(key);

      // Assert
      expect({
        tokenOnly: [tokenOnly.status, tokenOnly.body],
        heldBefore,
        afterRestart: [afterRestart.status, afterRestart.body],
        reading: snapshot.rules.filter((rule) => rule.title === RULE.title).length,
        heldAfter,
      }).toEqual({
        tokenOnly: [403, { ok: false, failure: { name: 'ConsoleKeyRequiredFailure' } }],
        heldBefore: true,
        afterRestart: [403, { ok: false, failure: { name: 'ConsoleKeyRequiredFailure' } }],
        reading: 1,
        heldAfter: false,
      });
    });

    it.each([
      [
        'a form-encoded body',
        'application/x-www-form-urlencoded',
        'kind=instruction&title=Tests+first&text=Write+it',
      ],
      ['a text/plain body holding JSON', 'text/plain', JSON.stringify(RULE)],
    ])('runs nothing for %s, even from a paired console', async (_name, contentType, body) => {
      // Arrange
      await office.start({ listen: true });

      // Act
      const answer = await office.runAs(contentType, 'rules.add', body);
      const snapshot = await office.snapshot();

      // Assert
      expect({
        failed: answer.body.ok === false,
        rules: snapshot.rules.filter((rule) => rule.title === RULE.title).length,
      }).toEqual({ failed: true, rules: 0 });
    });
  });
});
