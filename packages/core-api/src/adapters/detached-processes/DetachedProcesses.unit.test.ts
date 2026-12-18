import { DetachedProcesses } from './DetachedProcesses';

const child = vi.hoisted(() => ({
  on: vi.fn((_event: 'error', listener: () => void) => listener()),
  unref: vi.fn(),
}));
const spawn = vi.hoisted(() => vi.fn(() => child));

vi.mock('cross-spawn', () => ({ spawn }));

describe('DetachedProcesses', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('happy path', () => {
    it('starts the program detached, ignores its failures and lets it outlive the office', () => {
      // Arrange
      const processes = new DetachedProcesses();

      // Act
      processes.start('xdg-open', ['http://127.0.0.1:4517/']);

      // Assert
      expect({ calls: spawn.mock.calls, unref: child.unref.mock.calls.length }).toEqual({
        calls: [['xdg-open', ['http://127.0.0.1:4517/'], { detached: true, stdio: 'ignore' }]],
        unref: 1,
      });
    });
  });
});
