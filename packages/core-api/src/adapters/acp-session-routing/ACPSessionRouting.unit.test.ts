import { Fail, mock } from '@jsfsi-core/ts-crossplatform';

import { CommandNotAllowedFailure } from '../../domain/models/CommandNotAllowedFailure';
import { LimitRefusedFailure } from '../../domain/models/LimitRefusedFailure';
import { OFFICE_ADDRESS_REFUSAL } from '../../domain/models/OfficeAddresses';
import { OfficeAddressRefusedFailure } from '../../domain/models/OfficeAddressRefusedFailure';
import { TerminalNotFoundFailure } from '../../domain/models/TerminalNotFoundFailure';
import { VariableNameRefusedFailure } from '../../domain/models/VariableNameRefusedFailure';
import type { AgentTerminals } from '../../domain/ports/AgentRuntime';
import { ACPSessionRouting } from './ACPSessionRouting';

function routed() {
  const routing = new ACPSessionRouting();
  routing.handlers.set('s1', { onUpdate: () => undefined, terminals: mock<AgentTerminals>() });
  return routing;
}

describe('ACPSessionRouting terminals', () => {
  describe('error handling', () => {
    it('tells a harness that a limit refused it, and that the user did not', async () => {
      // Arrange
      const routing = routed();

      // Act
      const call = routing.onTerminal('s1', async () =>
        Fail(new LimitRefusedFailure('Never force-push')),
      );

      // Assert
      await expect(call).rejects.toMatchObject({
        message:
          'The office refused this, not the user: the limit “Never force-push” stops it. Do not try to get around it.',
        data: { failure: 'LimitRefusedFailure' },
      });
    });

    it('names the variable whose value a limit stops', async () => {
      // Arrange
      const routing = routed();

      // Act
      const call = routing.onTerminal('s1', async () =>
        Fail(new LimitRefusedFailure('No deploys', 'HOOK')),
      );

      // Assert
      await expect(call).rejects.toMatchObject({
        message:
          'The office refused this, not the user: the limit “No deploys” stops the value of the environment variable HOOK. Do not try to get around it.',
      });
    });

    it('tells a harness that the office’s console is not open to it, as the office’s own tools do', async () => {
      // Arrange
      const routing = routed();

      // Act
      const call = routing.onTerminal('s1', async () => Fail(new OfficeAddressRefusedFailure()));

      // Assert
      await expect(call).rejects.toMatchObject({
        message: OFFICE_ADDRESS_REFUSAL,
        data: { failure: 'OfficeAddressRefusedFailure' },
      });
    });

    it.each([
      [
        'denied',
        'The user did not allow this command, so it did not start. Do not try to get around it.',
      ],
      [
        'withdrawn',
        'This command did not start: the task was stopped or its turn ended, or nobody could be asked to allow it.',
      ],
      [
        'crowded',
        'This command did not start: too many requests of this task already wait for the user. Wait for their answers before asking again.',
      ],
    ] as const)('tells a harness in words that a command was %s', async (reason, message) => {
      // Arrange
      const routing = routed();

      // Act
      const call = routing.onTerminal('s1', async () => Fail(new CommandNotAllowedFailure(reason)));

      // Assert
      await expect(call).rejects.toMatchObject({
        message,
        data: { failure: 'CommandNotAllowedFailure' },
      });
    });

    it('tells a harness that a variable name was refused, without repeating it', async () => {
      // Arrange
      const routing = routed();

      // Act
      const call = routing.onTerminal('s1', async () => Fail(new VariableNameRefusedFailure()));

      // Assert
      await expect(call).rejects.toMatchObject({
        message:
          'The office refused this, not the user: a variable name may not be empty, longer than 256 characters, or hold = or a control character. Nothing started.',
        data: { failure: 'VariableNameRefusedFailure' },
      });
    });

    it('names any other failure as it is', async () => {
      // Arrange
      const routing = routed();

      // Act
      const call = routing.onTerminal('s1', async () => Fail(new TerminalNotFoundFailure('t')));

      // Assert
      await expect(call).rejects.toMatchObject({ data: { failure: 'TerminalNotFoundFailure' } });
    });
  });
});
