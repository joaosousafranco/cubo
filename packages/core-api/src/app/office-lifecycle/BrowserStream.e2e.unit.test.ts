import { OfficeTesting } from '../../../test/OfficeTesting';

const SIZE = { kind: 'size', width: 800, height: 600, scale: 1 };

describe('Browser stream (end to end on the real office)', () => {
  let office: OfficeTesting;

  beforeEach(async () => {
    office = await OfficeTesting.create();
    await office.start({ listen: true });
  });

  afterEach(async () => {
    await office.dispose();
  });

  it('refuses a socket without the office’s token', async () => {
    // Act
    const closed = await office.socketClosed('/api/browser?tabId=web-1', {
      withToken: false,
      first: SIZE,
    });

    // Assert
    expect(closed).toEqual({ code: 1008, reason: 'unauthorized' });
  });

  it('accepts a socket with the token, and says a tab it does not have is not there', async () => {
    // Act
    const closed = await office.socketClosed('/api/browser?tabId=web-1', { first: SIZE });

    // Assert
    expect(closed).toEqual({ code: 4404, reason: 'BrowserTabNotFoundFailure' });
  });
});
