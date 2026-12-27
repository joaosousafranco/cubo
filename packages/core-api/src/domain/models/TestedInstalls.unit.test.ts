import { TestedInstalls } from './TestedInstalls';

describe('TestedInstalls', () => {
  it.each([
    ['darwin', 'brew', true],
    ['linux', 'brew', false],
    ['linux', 'apt', false],
    ['win32', 'winget', false],
  ] as const)('offers approving on %s with %s: %s', (platform, method, offered) => {
    // Act
    const offers = new TestedInstalls().offers(platform, method);

    // Assert
    expect(offers).toBe(offered);
  });
});
