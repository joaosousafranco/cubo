import { CONSOLE_KEY_HEADER, CONSOLE_KEY_REQUIRED } from '../kernel/ConsoleKey';
import { COMMAND_APPROVAL, KEY_WHEN_SENSITIVE } from './CommandApproval';
import { COMMANDS } from './Commands';

describe('COMMAND_APPROVAL', () => {
  it('says for every command, and only for commands, whether it needs the paired console', () => {
    // Assert
    expect(Object.keys(COMMAND_APPROVAL).sort()).toEqual(Object.keys(COMMANDS).sort());
  });

  it('keeps the decisions on the token alone only for commands that cannot loosen what agents may do', () => {
    // Act
    const needing = Object.entries(COMMAND_APPROVAL)
      .filter(([, approval]) => approval !== 'plain')
      .map(([name]) => name);

    // Assert
    expect(needing).toEqual(
      expect.arrayContaining([
        'tasks.answer',
        'rules.add',
        'rules.update',
        'rules.accept',
        'rules.remove',
        'tasks.setRunMode',
        'floors.setAutonomy',
        'floors.setTypeDial',
        'terminals.write',
        'apps.run',
        'harnesses.create',
        'settings.update',
        'tasks.ship',
        'files.open',
      ]),
    );
  });

  it('asks for the key only for some inputs of the commands that make work or change a person', () => {
    // Act
    const sometimes = Object.entries(COMMAND_APPROVAL)
      .filter(([, approval]) => approval === 'key-when-sensitive')
      .map(([name]) => name);

    // Assert
    const expected = ['automations.create', 'floors.close', 'staff.update', 'tasks.create'];
    expect({ sometimes: sometimes.sort(), rules: Object.keys(KEY_WHEN_SENSITIVE).sort() }).toEqual({
      sometimes: expected,
      rules: expected,
    });
  });

  describe('KEY_WHEN_SENSITIVE', () => {
    const rule = (name: string, input: object) => KEY_WHEN_SENSITIVE[name]?.(input);

    it.each([
      ['tasks.create', { runMode: 'streamlined' }],
      ['tasks.create', { runMode: 'yolo' }],
      ['tasks.create', { finishOnItsOwn: true }],
      ['automations.create', { check: 'make test' }],
      ['automations.create', { onEvent: { sourceId: 's', types: ['issue.opened'] } }],
      ['staff.update', { notes: '' }],
      ['floors.close', { deleteFolder: true }],
    ])('asks for the key for %s with %o', (name, input) => {
      // Assert
      expect(rule(name, input)).toBe(true);
    });

    it.each([
      ['tasks.create', {}],
      ['tasks.create', { runMode: 'plan', finishOnItsOwn: false }],
      ['tasks.create', { runMode: 7 }],
      ['automations.create', { check: '  ' }],
      ['automations.create', { instruction: 'Look', everySeconds: 60 }],
      ['automations.create', { onEvent: null }],
      ['automations.create', { onEvent: 'x' }],
      ['staff.update', { name: 'Ada', look: {} }],
      ['staff.update', { agentTypeId: 'a' }],
      ['floors.close', {}],
      ['floors.close', { deleteFolder: false }],
      ['floors.close', { deleteFolder: 'true' }],
    ])('asks for no key for %s with %o', (name, input) => {
      // Assert
      expect(rule(name, input)).toBe(false);
    });
  });

  it('names the header and the failure the console and the office agree on', () => {
    // Assert
    expect([CONSOLE_KEY_HEADER, CONSOLE_KEY_REQUIRED]).toEqual([
      'Cubo-Console-Key',
      'ConsoleKeyRequiredFailure',
    ]);
  });
});
