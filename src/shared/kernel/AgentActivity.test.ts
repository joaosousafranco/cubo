import { doingOf } from './AgentActivity';

describe('doingOf', () => {
  it.each([
    [{ kind: 'edit' as const }, 'typing'],
    [{ kind: 'delete' as const }, 'typing'],
    [{ kind: 'move' as const }, 'typing'],
    [{ kind: 'read' as const }, 'reading'],
    [{ kind: 'search' as const }, 'reading'],
    [{ kind: 'execute' as const }, 'running'],
    [{ kind: 'fetch' as const }, 'browsing'],
    [{ kind: 'execute' as const, title: 'browser_navigate' }, 'browsing'],
    [{ kind: 'think' as const }, 'thinking'],
    [{ kind: 'other' as const }, 'thinking'],
    [{ title: 'Something' }, 'thinking'],
    [{}, undefined],
  ])('reads %o as %s', (activity, doing) => {
    // Act
    const read = doingOf(activity);

    // Assert
    expect(read).toBe(doing);
  });
});
