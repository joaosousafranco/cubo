import type { HarnessCompaction } from '@cubo/contract/kernel/Compaction';
import type { HarnessSignInView } from '@cubo/contract/kernel/HarnessSignIn';
import type { TierMap } from '@cubo/contract/kernel/Models';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HarnessesRepository } from '../../../repositories/harnesses-repository/HarnessesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypeRules } from '../../models/AgentTypeRules';
import { BuiltInHarnessFailure } from '../../models/BuiltInHarnessFailure';
import type { Harness, HarnessInput } from '../../models/Harness';
import { HarnessInUseFailure } from '../../models/HarnessInUseFailure';
import { HarnessNotFoundFailure } from '../../models/HarnessNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HarnessRules } from '../../models/HarnessRules';
import type { InvalidHarnessFailure } from '../../models/InvalidHarnessFailure';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentRuntime, type ConnectionFailure } from '../../ports/AgentRuntime';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsService } from '../settings-service/SettingsService';

/** What signing out of everything did: the harnesses it signed out, and those it could not. */
export type SignOutReport = {
  readonly signedOut: readonly string[];
  readonly failed: readonly string[];
};

type Lookup = Result<Harness, HarnessNotFoundFailure | StorageFailure>;

@Injectable()
export class HarnessesService {
  constructor(
    private readonly harnesses: HarnessesRepository,
    private readonly agentTypes: AgentTypesRepository,
    private readonly runtime: AgentRuntime,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly settings: SettingsService,
    private readonly harnessRules: HarnessRules,
    private readonly agentTypeRules: AgentTypeRules,
  ) {}

  list(): Promise<Result<readonly Harness[], StorageFailure>> {
    return this.harnesses.list();
  }

  async create(
    input: HarnessInput,
  ): Promise<Result<Harness, InvalidHarnessFailure | StorageFailure>> {
    const [harness, failure] = this.harnessRules.createCustomHarness(
      this.ids.newId('custom-harness'),
      input,
    );
    if (failure) return Fail(failure);
    return this.store(harness);
  }

  async update(
    harnessId: string,
    input: HarnessInput,
  ): Promise<
    Result<
      Harness,
      HarnessNotFoundFailure | InvalidHarnessFailure | BuiltInHarnessFailure | StorageFailure
    >
  > {
    const [current, lookupFailure] = await this.find(harnessId);
    if (lookupFailure) return Fail(lookupFailure);
    const [harness, failure] = this.harnessRules.updateHarness(current, input);
    if (failure) return Fail(failure);
    return this.store(harness);
  }

  async setEnvironment(
    harnessId: string,
    env: Readonly<Record<string, string>>,
  ): Promise<Result<Harness, HarnessNotFoundFailure | InvalidHarnessFailure | StorageFailure>> {
    const [current, lookupFailure] = await this.find(harnessId);
    if (lookupFailure) return Fail(lookupFailure);
    const [harness, failure] = this.harnessRules.configureEnvironment(current, env);
    if (failure) return Fail(failure);
    return this.store(harness);
  }

  async setTierMap(
    harnessId: string,
    tierMap: TierMap,
  ): Promise<Result<Harness, HarnessNotFoundFailure | InvalidHarnessFailure | StorageFailure>> {
    const [current, lookupFailure] = await this.find(harnessId);
    if (lookupFailure) return Fail(lookupFailure);
    const [harness, failure] = this.harnessRules.setTierMap(current, tierMap);
    if (failure) return Fail(failure);
    return this.store(harness);
  }

  async setCompaction(
    harnessId: string,
    compaction: HarnessCompaction,
  ): Promise<Result<Harness, HarnessNotFoundFailure | InvalidHarnessFailure | StorageFailure>> {
    const [current, lookupFailure] = await this.find(harnessId);
    if (lookupFailure) return Fail(lookupFailure);
    const [harness, failure] = this.harnessRules.setCompaction(current, compaction);
    if (failure) return Fail(failure);
    return this.store(harness);
  }

  async remove(
    harnessId: string,
  ): Promise<
    Result<
      void,
      HarnessNotFoundFailure | BuiltInHarnessFailure | HarnessInUseFailure | StorageFailure
    >
  > {
    const [harness, lookupFailure] = await this.find(harnessId);
    if (lookupFailure) return Fail(lookupFailure);
    if (harness.builtIn) return Fail(new BuiltInHarnessFailure(harnessId));
    const [types, listFailure] = await this.agentTypes.list();
    if (listFailure) return Fail(listFailure);
    const office = this.settings.current().officeHarnessId;
    const users = types.filter(
      (type) => this.agentTypeRules.harnessIdOf(type, office) === harnessId,
    ).length;
    if (users > 0) return Fail(new HarnessInUseFailure(harnessId, users));
    const [, failure] = await this.harnesses.remove(harnessId);
    if (failure) return Fail(failure);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  async probe(
    harnessId: string,
  ): Promise<Result<Harness, HarnessNotFoundFailure | ConnectionFailure | StorageFailure>> {
    const [harness, lookupFailure] = await this.find(harnessId);
    if (lookupFailure) return Fail(lookupFailure);
    const [probe, failure] = await this.runtime.probe(harness);
    if (failure) return Fail(failure);
    return this.store(
      this.harnessRules.recordProbe(harness, { ...probe, probedAt: this.clock.now() }),
    );
  }

  async authenticate(
    harnessId: string,
    methodId: string,
  ): Promise<Result<Harness, HarnessNotFoundFailure | ConnectionFailure | StorageFailure>> {
    const [harness, lookupFailure] = await this.find(harnessId);
    if (lookupFailure) return Fail(lookupFailure);
    const [, failure] = await this.runtime.authenticate(harness, methodId);
    if (failure) return Fail(failure);
    return this.probe(harnessId);
  }

  /**
   * Who each harness is signed in as, as its agent says, asked of all of them at once. Only harnesses the office already
   * started (probed) are asked: opening a menu never starts, or installs, an agent the user has not set up.
   */
  async signIns(): Promise<Result<readonly HarnessSignInView[], StorageFailure>> {
    const [harnesses, listFailure] = await this.harnesses.list();
    if (listFailure) return Fail(listFailure);
    const views = await Promise.all(
      harnesses
        .filter((harness) => harness.probe)
        .map(async (harness): Promise<HarnessSignInView> => {
          const [status, failure] = await this.runtime.signInStatus(harness);
          return failure
            ? {
                harnessId: harness.id,
                state: 'unknown',
                accounts: [],
                canSignOut: false,
                problem: failure.message,
              }
            : { harnessId: harness.id, ...status };
        }),
    );
    return Ok(views);
  }

  /** Signs the harness out, then probes it again so the office knows it needs a sign-in. */
  async signOut(
    harnessId: string,
  ): Promise<Result<Harness, HarnessNotFoundFailure | ConnectionFailure | StorageFailure>> {
    const [harness, lookupFailure] = await this.find(harnessId);
    if (lookupFailure) return Fail(lookupFailure);
    const [, failure] = await this.runtime.signOut(harness);
    if (failure) return Fail(failure);
    return this.probe(harnessId);
  }

  /**
   * Signs out every harness that is signed in and can sign out: the ones it signed out, and the ones it could not
   * reach or sign out.
   */
  async signOutEverywhere(): Promise<Result<SignOutReport, StorageFailure>> {
    const [harnesses, listFailure] = await this.harnesses.list();
    if (listFailure) return Fail(listFailure);
    const signedOut: string[] = [];
    const failed: string[] = [];
    for (const harness of harnesses.filter((each) => each.probe)) {
      const [status] = await this.runtime.signInStatus(harness);
      if (status?.state !== 'signedIn' || !status.canSignOut) continue;
      const [, failure] = await this.signOut(harness.id);
      (failure ? failed : signedOut).push(harness.id);
    }
    return Ok({ signedOut, failed });
  }

  private async find(harnessId: string): Promise<Lookup> {
    const [harness, failure] = await this.harnesses.get(harnessId);
    if (failure) return Fail(failure);
    return harness ? Ok(harness) : Fail(new HarnessNotFoundFailure(harnessId));
  }

  private async store(harness: Harness): Promise<Result<Harness, StorageFailure>> {
    const [, failure] = await this.harnesses.save(harness);
    if (failure) return Fail(failure);
    this.events.publish({ type: 'office.changed' });
    return Ok(harness);
  }
}
