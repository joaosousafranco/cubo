import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { COMMAND_APPROVAL, KEY_WHEN_SENSITIVE } from '@cubo/contract/contract/CommandApproval';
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

  it('classifies every command as key, key-when-sensitive or plain', () => {
    // Assert
    expect(
      Object.values(COMMAND_APPROVAL).filter(
        (each) => each !== 'key' && each !== 'key-when-sensitive' && each !== 'plain',
      ),
    ).toEqual([]);
  });

  it('has a rule for the input of each command that needs the key only sometimes, and for no other', () => {
    // Act
    const sometimes = Object.entries(COMMAND_APPROVAL)
      .filter(([, approval]) => approval === 'key-when-sensitive')
      .map(([name]) => name);

    // Assert
    expect(Object.keys(KEY_WHEN_SENSITIVE).sort()).toEqual(sometimes.sort());
  });

  it('takes a person in the console for every decision on a tool proposal', () => {
    // Act
    const decisions = commandHandlers()
      .filter(({ name }) => name.startsWith('toolProposals.') || name === 'tools.allowAgain')
      .map(({ name, need }) => [name, need?.when])
      .sort();

    // Assert
    expect(decisions).toEqual([
      ['toolProposals.approve', 'always'],
      ['toolProposals.decline', 'always'],
      ['toolProposals.skip', 'always'],
      ['tools.allowAgain', 'always'],
    ]);
  });

  it('leaves the decisions on tool proposals to those commands: no MCP tool or other path calls them', () => {
    // Arrange
    const source = join(__dirname, '../../..');
    const sources = readdirSync(source, { recursive: true, encoding: 'utf8' })
      .filter((path) => path.endsWith('.ts') && !path.endsWith('.test.ts'))
      .map((path) => ({
        path: path.replaceAll('\\', '/'),
        text: readFileSync(join(source, path), 'utf8'),
      }));

    // Act
    const holders = sources
      .filter(({ text }) => /\bToolProposalsService\b/.test(text))
      .map(({ path }) => path)
      .sort();
    // Whatever a holder calls the service, and however it reaches the method.
    const deciders = sources
      .filter(({ path }) => holders.includes(path))
      .filter(({ text }) => /\.(approve|skip|decline|allowAgain)\b/.test(text))
      .map(({ path }) => path);

    // Assert
    expect({ holders, deciders }).toEqual({
      // A new holder of the service is checked here: only the controller may decide.
      holders: [
        'app/office-loading/OfficeLoading.ts',
        'app/providers/people.providers.ts',
        'communication/controllers/tools/tools.controller.ts',
        'communication/tools/tool-proposal-tools/ToolProposalTools.ts',
        'domain/services/floors-service/FloorsService.ts',
        'domain/services/office-queries/OfficeQueries.ts',
        'domain/services/tool-proposals-service/ToolProposalsService.ts',
      ],
      deciders: ['communication/controllers/tools/tools.controller.ts'],
    });
  });

  it('has exactly one handler for each command', () => {
    // Act
    const handled = commandHandlers().map((handler) => handler.name);

    // Assert
    expect(handled.sort()).toEqual(commandNames);
  });

  it('marks the handler of each command as its class says: the key always, when its input is sensitive, or not at all', () => {
    // Act
    const mismatches = commandHandlers()
      .filter(({ name, need }) => {
        const approval = COMMAND_APPROVAL[name as keyof typeof COMMAND_APPROVAL];
        if (approval === 'plain') return need !== undefined;
        return need?.when !== (approval === 'key' ? 'always' : 'sensitive');
      })
      .map(({ name }) => name);

    // Assert
    expect(mismatches).toEqual([]);
  });
});
