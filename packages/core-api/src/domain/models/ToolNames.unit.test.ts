import { TestModels } from '../../../test/TestModels';

const { toolNames } = new TestModels();

describe('ToolNames', () => {
  it.each(['jq', 'c++', 'node.js', 'a'.repeat(40)])('accepts %s', (name) => {
    // Act
    const [ok, failure] = toolNames.check(name);

    // Assert
    expect(failure).toBeUndefined();
    expect(ok).toBe(name);
  });

  it.each(['has space', 'new\nline', 'a'.repeat(41), '', '-x', 'Jq', 'a;b'])(
    'refuses %j',
    (name) => {
      // Act
      const [ok, failure] = toolNames.check(name);

      // Assert
      expect(ok).toBeUndefined();
      expect(failure?.why).toBe('toolName');
    },
  );
});
