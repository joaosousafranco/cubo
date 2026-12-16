import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import type { HarnessSignIn } from '#shared/kernel/HarnessSignIn';

import type { Harness, HarnessProbe } from '../../models/harness/Harness';
import type {
  AgentRuntime,
  AgentSession,
  ConnectionFailure,
  SessionListing,
  SessionRequest,
} from '../../ports/AgentRuntime';
import type { Clock } from '../../ports/System';
import type { SettingsProvider } from '../tasks/TaskRunner';
import { CompactingSession, ContextWatch } from './CompactingSession';

export { addTokens } from './CompactingSession';

/** What the office tells an agent after it compacted the agent's context in the middle of a turn. */
export const CONTINUE_MESSAGE = 'Your context was compacted to save space. Continue the task where you left off.';

/** The agent runtime whose sessions compact their context when it grows over the user's limits. */
export class CompactingRuntime implements AgentRuntime {
  constructor(
    private readonly inner: AgentRuntime,
    private readonly settings: SettingsProvider,
    private readonly clock: Clock,
  ) {}

  async openSession(request: SessionRequest): Promise<Result<AgentSession, ConnectionFailure>> {
    const watch = new ContextWatch(request.harness, request.listener);
    const [session, failure] = await this.inner.openSession({ ...request, listener: watch.listener });
    if (failure) return Fail(failure);
    return Ok(new CompactingSession(session, watch, request.harness, this.settings, this.clock));
  }

  probe(harness: Harness): Promise<Result<Omit<HarnessProbe, 'probedAt'>, ConnectionFailure>> {
    return this.inner.probe(harness);
  }

  listSessions(harness: Harness, cwd: string): Promise<Result<SessionListing, ConnectionFailure>> {
    return this.inner.listSessions(harness, cwd);
  }

  authenticate(harness: Harness, methodId: string): Promise<Result<void, ConnectionFailure>> {
    return this.inner.authenticate(harness, methodId);
  }

  signInStatus(harness: Harness): Promise<Result<HarnessSignIn, ConnectionFailure>> {
    return this.inner.signInStatus(harness);
  }

  signOut(harness: Harness): Promise<Result<void, ConnectionFailure>> {
    return this.inner.signOut(harness);
  }

  shutdown(): Promise<void> {
    return this.inner.shutdown();
  }
}
