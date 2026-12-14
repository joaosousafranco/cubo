import { ToolGrants } from './ToolGrants';

function grants() {
  let n = 0;
  return new ToolGrants(() => `token-${++n}`);
}

describe('ToolGrants', () => {
  it('grants nothing before the office listens', () => {
    // Act
    const endpoint = grants().grant('task-1');

    // Assert
    expect(endpoint).toBeUndefined();
  });

  it('gives each task a key of its own, the same one every time', () => {
    // Arrange
    const access = grants();
    access.listen('http://127.0.0.1:4517/mcp');

    // Act
    const first = access.grant('task-1');
    const again = access.grant('task-1');
    const other = access.grant('task-2');

    // Assert
    expect({ first, again, other, owner: access.taskFor('token-2') }).toEqual({
      first: { name: 'cubo', url: 'http://127.0.0.1:4517/mcp', token: 'token-1' },
      again: { name: 'cubo', url: 'http://127.0.0.1:4517/mcp', token: 'token-1' },
      other: { name: 'cubo', url: 'http://127.0.0.1:4517/mcp', token: 'token-2' },
      owner: 'task-2',
    });
  });

  it('forgets a key once its task closes', () => {
    // Arrange
    const access = grants();
    access.listen('http://127.0.0.1:4517/mcp');
    access.grant('task-1');

    // Act
    access.revoke('task-1');
    access.revoke('never-granted');

    // Assert
    expect({ owner: access.taskFor('token-1'), next: access.grant('task-1')?.token }).toEqual({
      owner: undefined,
      next: 'token-2',
    });
  });
});
