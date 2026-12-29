// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Compaction } from '@cubo/contract/kernel/Compaction';
import type { HarnessSignIn } from '@cubo/contract/kernel/HarnessSignIn';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { Harness, HarnessProbe } from '../../models/Harness';
import type {
  AgentRuntime,
  AgentSession,
  ConnectionFailure,
  SessionListing,
  SessionRequest,
} from '../../ports/AgentRuntime';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HarnessRuntime } from '../../ports/HarnessRuntime';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsService } from '../settings-service/SettingsService';
import { CompactingSession, ContextWatch } from './CompactingSession';

/**
 * The agent runtime whose sessions compact their context when it grows over the user's limits: every session, a task's, a
 * chat's or a workshop's, opens through it. Only a session that is to use no tool is left as it is: its one question is
 * answered from all of what it was sent, never from a summary, and nothing it does is hidden while it compacts.
 */
@Injectable()
export class CompactingRuntime implements AgentRuntime {
  constructor(
    private readonly inner: HarnessRuntime,
    private readonly settings: SettingsService,
    private readonly clock: Clock,
    private readonly compaction: Compaction,
  ) {}

  async openSession(request: SessionRequest): Promise<Result<AgentSession, ConnectionFailure>> {
    if (request.toolless) return this.inner.openSession(request);
    const watch = new ContextWatch(request.harness, request.listener);
    const [session, failure] = await this.inner.openSession({
      ...request,
      listener: watch.listener,
    });
    if (failure) return Fail(failure);
    return Ok(
      new CompactingSession(
        session,
        watch,
        request.harness,
        this.settings,
        this.clock,
        this.compaction,
      ),
    );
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

  stopChecks(): Promise<void> {
    return this.inner.stopChecks();
  }

  shutdown(): Promise<void> {
    return this.inner.shutdown();
  }
}
