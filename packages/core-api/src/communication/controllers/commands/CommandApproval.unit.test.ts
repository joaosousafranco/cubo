import { COMMAND_APPROVAL } from '@cubo/contract/contract/CommandApproval';
import { COMMANDS } from '@cubo/contract/contract/Commands';
import type { Type } from '@nestjs/common';

import { communicationControllers } from '../../../app/providers/communication.providers';
import { toolsControllers } from '../../../app/providers/tools.providers';
import {
  type ConsoleKeyNeed,
  NEEDS_CONSOLE_KEY,
} from '../../middlewares/console-key/needs-console-key.decorator';

type Handler = { readonly name: string; readonly need: ConsoleKeyNeed | undefined };

/** The fallback that answers the names no handler takes. */
const UNKNOWN_COMMAND_ROUTE = ':name';

/** Every `@Command` handler of every controller, by the command name its route carries. */
function commandHandlers(): Handler[] {
  const controllers: Type[] = [...toolsControllers, ...communicationControllers];
  return controllers
    .filter((controller) => Reflect.getMetadata('path', controller) === 'api/commands')
    .flatMap((controller) =>
      Object.getOwnPropertyNames(controller.prototype)
        .filter((method) => method !== 'constructor')
        .map((method) => Object.getOwnPropertyDescriptor(controller.prototype, method)?.value)
        .filter((handler): handler is () => unknown => typeof handler === 'function')
        .filter((handler) => typeof Reflect.getMetadata('path', handler) === 'string')
        .map((handler) => ({
          name: String(Reflect.getMetadata('path', handler)),
          need: Reflect.getMetadata(NEEDS_CONSOLE_KEY, handler),
        }))
        .filter(({ name }) => name !== UNKNOWN_COMMAND_ROUTE),
    );
}

describe('COMMAND_APPROVAL', () => {
  const commandNames = Object.keys(COMMANDS).sort();

  it('says for every command, and only for commands, whether it needs the paired console', () => {
    // Assert
    expect(Object.keys(COMMAND_APPROVAL).sort()).toEqual(commandNames);
  });

  it('classifies every command as key, key-when-looser or plain', () => {
    // Assert
    expect(
      Object.values(COMMAND_APPROVAL).filter(
        (each) => each !== 'key' && each !== 'key-when-looser' && each !== 'plain',
      ),
    ).toEqual([]);
  });

  it('has exactly one handler for each command', () => {
    // Act
    const handled = commandHandlers().map((handler) => handler.name);

    // Assert
    expect(handled.sort()).toEqual(commandNames);
  });

  it('marks the handler of each command as its class says: the key always, when looser, or not at all', () => {
    // Act
    const mismatches = commandHandlers()
      .filter(({ name, need }) => {
        const approval = COMMAND_APPROVAL[name as keyof typeof COMMAND_APPROVAL];
        if (approval === 'plain') return need !== undefined;
        return need?.when !== (approval === 'key' ? 'always' : 'looser');
      })
      .map(({ name }) => name);

    // Assert
    expect(mismatches).toEqual([]);
  });
});
