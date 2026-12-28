import { Fail, mock } from '@jsfsi-core/ts-crossplatform';

import { LimitRefusedFailure } from '../../domain/models/LimitRefusedFailure';
import { TerminalNotFoundFailure } from '../../domain/models/TerminalNotFoundFailure';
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
