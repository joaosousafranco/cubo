import { CONSOLE_KEY_HEADER, CONSOLE_KEY_REQUIRED } from '../kernel/ConsoleKey';
import { COMMAND_APPROVAL, LOOSER_RUN_MODES } from './CommandApproval';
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
      ]),
    );
  });

  it('asks for the key only when a task or an automation is made looser', () => {
    // Act
    const looser = Object.entries(COMMAND_APPROVAL)
      .filter(([, approval]) => approval === 'key-when-looser')
      .map(([name]) => name);

    // Assert
    expect({ looser, modes: LOOSER_RUN_MODES }).toEqual({
      looser: ['tasks.create', 'automations.create'],
      modes: ['streamlined', 'yolo'],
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
