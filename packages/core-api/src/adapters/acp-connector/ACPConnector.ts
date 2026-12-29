import { homedir } from 'node:os';

import * as acp from '@agentclientprotocol/sdk';
import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import { ACPConnection } from '../acp-connection/ACPConnection';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ACPErrors } from '../acp-errors/ACPErrors';
import { ACPRequestFailure } from '../acp-request-failure/ACPRequestFailure';
import { ACPSessionRouting } from '../acp-session-routing/ACPSessionRouting';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ACPTranslation } from '../acp-translation/ACPTranslation';
import { AgentProcess, type LaunchCommand } from '../agent-process/AgentProcess';

const CLIENT_INFO = { name: 'cubo', title: 'Cubo', version: '0.1.0' };
const CANCELLED: acp.RequestPermissionResponse = { outcome: { outcome: 'cancelled' } };
const DECLINED: acp.CreateElicitationResponse = { action: 'decline' };

/** Starts an agent and opens an Agent Client Protocol connection to it, answering what the agent asks of the office. */
@Injectable()
export class ACPConnector {
  constructor(
    private readonly errors: ACPErrors,
    private readonly translation: ACPTranslation,
  ) {}

  /** Opens a connection; aborting `signal` before the agent answered ends its process and fails. */
  async open(
    launch: LaunchCommand,
    signal?: AbortSignal,
  ): Promise<Result<ACPConnection, ACPRequestFailure>> {
    const process = AgentProcess.start(launch, homedir());
    const routing = new ACPSessionRouting();
    const connection = acp
      .client({ name: CLIENT_INFO.name })
      .onNotification(acp.methods.client.session.update, ({ params }) =>
        routing.route(params.sessionId, params.update),
      )
      .onRequest(
        acp.methods.client.session.requestPermission,
        ({ params }) => routing.handlers.get(params.sessionId)?.onPermission?.(params) ?? CANCELLED,
      )
      // Only a session's own questions reach a person; one asked outside any session is declined.
      .onRequest(acp.methods.client.elicitation.create, ({ params }) => {
        const sessionId = 'sessionId' in params ? params.sessionId : undefined;
        const handlers =
          typeof sessionId === 'string' ? routing.handlers.get(sessionId) : undefined;
        return handlers?.onElicitation?.(params) ?? DECLINED;
      })
      // The office reads and writes no file for an agent.
      .onRequest(acp.methods.client.fs.readTextFile, ({ params }) =>
        routing.refuse(params.sessionId, 'fs/*'),
      )
      .onRequest(acp.methods.client.fs.writeTextFile, ({ params }) =>
        routing.refuse(params.sessionId, 'fs/*'),
      )
      .onRequest(acp.methods.client.terminal.create, ({ params }) =>
        routing.onTerminal(params.sessionId, async (terminals) => {
          const [terminalId, failure] = await terminals.create(
            this.translation.terminalRunFrom(params),
          );
          return failure ? Fail(failure) : Ok({ terminalId });
        }),
      )
      .onRequest(acp.methods.client.terminal.output, ({ params }) =>
        routing.onTerminal(params.sessionId, async (terminals) => {
          const [output, failure] = terminals.output(params.terminalId);
          return failure ? Fail(failure) : Ok(this.translation.terminalOutputFrom(output));
        }),
      )
      .onRequest(acp.methods.client.terminal.waitForExit, ({ params }) =>
        routing.onTerminal(params.sessionId, (terminals) =>
          terminals.waitForExit(params.terminalId),
        ),
      )
      .onRequest(acp.methods.client.terminal.kill, ({ params }) =>
        routing.onTerminal(params.sessionId, async (terminals) =>
          this.done(terminals.kill(params.terminalId)),
        ),
      )
      .onRequest(acp.methods.client.terminal.release, ({ params }) =>
        routing.onTerminal(params.sessionId, async (terminals) =>
          this.done(terminals.release(params.terminalId)),
        ),
      )
      .connect(process.stream);
    const params: acp.InitializeRequest = {
      protocolVersion: acp.PROTOCOL_VERSION,
      clientCapabilities: { auth: { terminal: true }, elicitation: { form: {} }, terminal: true },
      clientInfo: CLIENT_INFO,
    };
    const initialized = connection.agent.request(acp.methods.agent.initialize, params);
    const outcome = await Promise.race([
      initialized.then(
        (init) => ({ init }),
        async (error: unknown) => ({
          error: await this.errors.explainFailure(error, process.exited),
        }),
      ),
      process.exited.then((exit) => ({ error: new Error(this.errors.describeExit(exit)) })),
      this.abandoned(signal),
    ]);
    if ('error' in outcome) {
      await process.end();
      return Fail(new ACPRequestFailure(outcome.error));
    }
    return Ok(new ACPConnection(process, connection.agent, outcome.init, routing, this.errors));
  }

  /** Settles only if the signal aborts. */
  private abandoned(signal: AbortSignal | undefined): Promise<{ error: Error }> {
    return new Promise((resolve) => {
      const give = (): void => resolve({ error: new Error('Given up.') });
      if (signal?.aborted) give();
      else signal?.addEventListener('abort', give, { once: true });
    });
  }

  private done(result: Result<void, Failure>): Result<Record<string, never>, Failure> {
    const [, failure] = result;
    return failure ? Fail(failure) : Ok({});
  }
}
