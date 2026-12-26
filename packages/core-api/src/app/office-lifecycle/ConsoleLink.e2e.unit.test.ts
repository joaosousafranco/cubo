import { OfficeTesting } from '../../../test/OfficeTesting';

/** The person asks the running office for a new link over their own channel, never over the web. */
describe('A new console link (end to end)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
  });

  afterEach(() => office.dispose());

  describe('happy path', () => {
    it('answers a request on the person’s channel with a link to this office, and no request over the web makes one', async () => {
      // Arrange
      await office.start({ listen: true });

      // Act
      office.consoleLinks.ask();
      const web = await office.run('console.link');

      // Assert
      expect({ sent: office.consoleLinks.sent, web: web.ok }).toEqual({
        sent: [expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/\?token=[\w-]+$/)],
        web: false,
      });
    });
  });
});
