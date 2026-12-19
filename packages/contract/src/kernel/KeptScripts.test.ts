import { KeptScriptNames, MAX_SCRIPT_NAME } from './KeptScripts';

const names = new KeptScriptNames();

describe('KeptScriptNames', () => {
  it.each(['db-report', 'a1', 'a'.repeat(MAX_SCRIPT_NAME)])('accepts %s', (name) => {
    // Act
    const accepted = names.isName(name);

    // Assert
    expect(accepted).toBe(true);
  });

  it.each([
    'Db-Report',
    'db_report',
    '-db',
    'db-',
    'db--report',
    '',
    'a'.repeat(MAX_SCRIPT_NAME + 1),
  ])('refuses %j', (name) => {
    // Act
    const accepted = names.isName(name);

    // Assert
    expect(accepted).toBe(false);
  });
});
