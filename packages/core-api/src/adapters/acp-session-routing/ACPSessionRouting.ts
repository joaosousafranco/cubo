import * as acp from '@agentclientprotocol/sdk';
import { type Failure, isFailure, type Result } from '@jsfsi-core/ts-crossplatform';

import { LimitRefusedFailure } from '../../domain/models/LimitRefusedFailure';
import { OfficeAddressRefusedFailure } from '../../domain/models/OfficeAddressRefusedFailure';
import type { AgentTerminals } from '../../domain/ports/AgentRuntime';

export type SessionHandlers = {
  onUpdate(update: acp.SessionUpdate): void;
  /** Left out, the agent's permission requests are cancelled. */
  onPermission?(params: acp.RequestPermissionRequest): Promise<acp.RequestPermissionResponse>;
  /** Left out, the agent's questions are declined. */
  onElicitation?(params: acp.CreateElicitationRequest): Promise<acp.CreateElicitationResponse>;
  /** The session asked for a terminal and has none to be given. */
  onRefusedTerminal?(): void;
  /** Where the session's commands run; a session without terminals is refused them. */
  readonly terminals?: AgentTerminals;
};

/** At most this many updates wait for a session's handler. */
const MAX_EARLY_UPDATES = 50;

/** Where what an agent sends about each session of one connection goes. */
export class ACPSessionRouting {
  readonly handlers = new Map<string, SessionHandlers>();
  readonly muted = new Set<string>();
  /** Updates for a session nobody listens to yet, such as the commands an agent sends as the session opens. */
  readonly early = new Map<string, acp.SessionUpdate[]>();
  /** Sessions the office stopped listening to: what the agent still sends them is dropped, until one is opened again. */
  readonly detached = new Set<string>();

  route(sessionId: string, update: acp.SessionUpdate): void {
    if (this.muted.has(sessionId) || this.detached.has(sessionId)) return;
    const handlers = this.handlers.get(sessionId);
    if (handlers) {
      handlers.onUpdate(update);
      return;
    }
    const waiting = this.early.get(sessionId) ?? [];
    this.early.set(sessionId, [...waiting, update].slice(-MAX_EARLY_UPDATES));
  }

  /** A terminal call answered by the session's terminals, or refused when it has none or the call fails. */
  async onTerminal<T>(
    sessionId: string,
    call: (terminals: AgentTerminals) => Promise<Result<T, Failure>>,
  ): Promise<T> {
    const handlers = this.handlers.get(sessionId);
    const terminals = handlers?.terminals;
    if (!terminals) {
      handlers?.onRefusedTerminal?.();
      throw acp.RequestError.methodNotFound('terminal/*');
    }
    const [value, failure] = await call(terminals);
    if (failure) throw this.errorFrom(failure);
    return value;
  }

  /** What the agent is told: the office's own refusal in words, any other failure by its name. */
  private errorFrom(failure: Failure): acp.RequestError {
    const data = { failure: failure.name };
    if (
      !isFailure(LimitRefusedFailure)(failure) &&
      !isFailure(OfficeAddressRefusedFailure)(failure)
    )
      return acp.RequestError.invalidParams(data);
    const { code } = acp.RequestError.invalidParams();
    return new acp.RequestError(code, failure.explanation, data);
  }
}
