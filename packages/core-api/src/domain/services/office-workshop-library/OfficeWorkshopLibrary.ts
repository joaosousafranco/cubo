// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ManifestText } from '@cubo/contract/kernel/ManifestText';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeTools } from '@cubo/contract/kernel/OfficeTools';
import {
  CONNECTION_SIGN_IN_FIELD,
  type WorkshopKind,
  type WorkshopSecretField,
} from '@cubo/contract/kernel/Workshops';
import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
import { AgentTypeNotFoundFailure } from '../../models/AgentTypeNotFoundFailure';
import { BuiltInHarnessFailure } from '../../models/BuiltInHarnessFailure';
import type { ConnectorInput } from '../../models/Connector';
import { ConnectorNotFoundFailure } from '../../models/ConnectorNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConnectorRules } from '../../models/ConnectorRules';
import type { Harness } from '../../models/Harness';
import { HarnessNotFoundFailure } from '../../models/HarnessNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HarnessRules } from '../../models/HarnessRules';
import { InvalidConnectorFailure } from '../../models/InvalidConnectorFailure';
import { InvalidHarnessFailure } from '../../models/InvalidHarnessFailure';
import { PlaybookNotFoundFailure } from '../../models/PlaybookNotFoundFailure';
import { RuleNotFoundFailure } from '../../models/RuleNotFoundFailure';
import { SkillNotFoundFailure } from '../../models/SkillNotFoundFailure';
import type { WorkshopSaveOptions } from '../../models/Workshop';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { WorkshopRules } from '../../models/WorkshopRules';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesService } from '../agent-types-service/AgentTypesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  ConnectorsService,
  type ConnectorWithSignIn,
} from '../connectors-service/ConnectorsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HarnessesService } from '../harnesses-service/HarnessesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PlaybookLibrary } from '../playbook-library/PlaybookLibrary';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RulesService } from '../rules-service/RulesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillLibrary } from '../skill-library/SkillLibrary';

type Saved = Result<{ id: string }, Failure>;

/**
 * The library workshops work on: an agent type is read and saved as its AGENT.md, a skill as its SKILL.md, a playbook as
 * its PLAYBOOK.md, a new guard rail as a RULE.md, a connection as its CONNECTION.md and a harness as its HARNESS.md.
 * Guard rails are changed on their own page, so a workshop only writes new ones; playbooks, connections and harnesses
 * belong to the whole office, so a workshop's floor does not apply to them. A connection's sign-in and a harness's
 * environment values never reach a workshop: the user types them at save and they go straight to where the office keeps
 * them.
 */
@Injectable()
export class OfficeWorkshopLibrary {
  constructor(
    private readonly agentTypes: AgentTypesRepository,
    private readonly agentTypesService: AgentTypesService,
    private readonly skills: SkillLibrary,
    private readonly rules: RulesService,
    private readonly playbooks: PlaybookLibrary,
    private readonly connectors: ConnectorsService,
    private readonly harnesses: HarnessesService,
    private readonly workshopRules: WorkshopRules,
    private readonly connectorRules: ConnectorRules,
    private readonly harnessRules: HarnessRules,
    private readonly manifestText: ManifestText,
    private readonly officeTools: OfficeTools,
  ) {}

  /** The file of the agent type, skill, playbook, connection or harness a workshop changes. */
  async read(kind: WorkshopKind, targetId: string): Promise<Result<string, Failure>> {
    switch (kind) {
      case 'playbook': {
        const playbook = this.playbooks.get(targetId);
        return playbook ? Ok(playbook.text) : Fail(new PlaybookNotFoundFailure(targetId));
      }
      case 'skill': {
        const skill = this.skills.get(targetId);
        return skill ? Ok(skill.text) : Fail(new SkillNotFoundFailure(targetId));
      }
      case 'rule':
        return Fail(new RuleNotFoundFailure(targetId));
      case 'connection':
        return this.readConnection(targetId);
      case 'harness':
        return this.readHarness(targetId);
      case 'agentType':
        return this.readAgentType(targetId);
    }
  }

  /**
   * Saves a draft: the thing it changes, or a new one on the floor (every floor without one). `secrets` are the values
   * the user typed for the draft's secret fields; only a connection or a harness takes any.
   */
  async save(
    kind: WorkshopKind,
    text: string,
    { targetId, floorId, secrets = {} }: WorkshopSaveOptions = {},
  ): Promise<Saved> {
    switch (kind) {
      case 'agentType':
        return this.settled(await this.agentTypesService.saveManifest(text, targetId, floorId));
      case 'skill':
        return this.settled(
          targetId ? this.skills.update(targetId, text) : this.skills.add(text, floorId),
        );
      case 'playbook':
        return this.settled(
          targetId ? await this.playbooks.update(targetId, text) : await this.playbooks.add(text),
        );
      case 'rule': {
        const [draft, invalid] = this.workshopRules.parseRuleDraft(text);
        if (invalid) return Fail(invalid);
        return this.settled(await this.rules.add({ ...draft, ...(floorId ? { floorId } : {}) }));
      }
      case 'connection':
        return this.saveConnection(text, targetId, secrets);
      case 'harness':
        return this.saveHarness(text, targetId, secrets);
    }
  }

  /**
   * The values the user must type when they save the draft: a connection's sign-in (unless it signs in with nothing),
   * each variable of a harness's environment. `kept` says a value is already stored. Never a value itself.
   */
  async secretFields(
    kind: WorkshopKind,
    draft: string | undefined,
    targetId?: string,
  ): Promise<readonly WorkshopSecretField[]> {
    if (draft === undefined) return [];
    if (kind === 'connection') return this.connectionSecretFields(draft, targetId);
    if (kind === 'harness') return this.harnessSecretFields(draft, targetId);
    return [];
  }

  /** What else a workshop's agent must know: the agent types a playbook's step or a connection may name. */
  async context(kind: WorkshopKind): Promise<string | undefined> {
    if (kind === 'playbook') return this.typesList('The agent types a step may name in `Who:`');
    if (kind === 'connection') return this.typesList('The agent types `agent-types` may name');
    return undefined;
  }

  private async readAgentType(targetId: string): Promise<Result<string, Failure>> {
    const [type, failure] = await this.agentTypes.get(targetId);
    if (failure) return Fail(failure);
    if (!type || type.temporary || type.hidden) return Fail(new AgentTypeNotFoundFailure(targetId));
    return Ok(
      this.manifestText.manifestOf({ ...type, tools: this.officeTools.officeToolsOf(type) }),
    );
  }

  private async readConnection(targetId: string): Promise<Result<string, Failure>> {
    const [connector, failure] = await this.connector(targetId);
    if (failure) return Fail(failure);
    return Ok(this.connectorRules.connectionText(connector));
  }

  private async connector(targetId: string): Promise<Result<ConnectorWithSignIn, Failure>> {
    const [connectors, failure] = await this.connectors.list();
    if (failure) return Fail(failure);
    const connector = connectors.find((one) => one.id === targetId);
    return connector ? Ok(connector) : Fail(new ConnectorNotFoundFailure(targetId));
  }

  private async readHarness(targetId: string): Promise<Result<string, Failure>> {
    const [harness, failure] = await this.harness(targetId);
    if (failure) return Fail(failure);
    if (harness.builtIn) return Fail(new BuiltInHarnessFailure(targetId));
    if (this.harnessRules.carriesSecret(harness)) {
      return Fail(
        new InvalidHarnessFailure(
          'This harness has a secret in its command line; change it by hand.',
        ),
      );
    }
    return Ok(this.harnessRules.harnessText(harness));
  }

  private async saveConnection(
    text: string,
    targetId: string | undefined,
    secrets: Readonly<Record<string, string>>,
  ): Promise<Saved> {
    const [input, invalid] = await this.connectionDraft(text);
    if (invalid) return Fail(invalid);
    const other = Object.keys(secrets).find((name) => name !== CONNECTION_SIGN_IN_FIELD);
    if (other !== undefined) {
      return Fail(
        new InvalidConnectorFailure(`A connection asks only for its sign-in, not ${other}.`),
      );
    }
    const secret = secrets[CONNECTION_SIGN_IN_FIELD]?.trim();
    if (secret && input.signIn.kind === 'none') {
      return Fail(
        new InvalidConnectorFailure(
          'This connection signs in with nothing; leave its sign-in blank.',
        ),
      );
    }
    if (!targetId) return this.settled(await this.connectors.add(input, secret));
    const [current, missing] = await this.connector(targetId);
    if (missing) return Fail(missing);
    // A connection sent somewhere else must not take its kept sign-in there: forget it before the office looks again.
    if (this.connectorRules.moves(current, input)) {
      const [, forgetFailure] = await this.connectors.signIn(targetId, null);
      if (forgetFailure) return Fail(forgetFailure);
    }
    const [changed, failure] = await this.connectors.update(targetId, input);
    if (failure) return Fail(failure);
    if (!secret) return Ok({ id: changed.id });
    return this.settled(await this.connectors.signIn(targetId, secret));
  }

  private async saveHarness(
    text: string,
    targetId: string | undefined,
    secrets: Readonly<Record<string, string>>,
  ): Promise<Saved> {
    const [draft, invalid] = this.harnessRules.parseHarnessDraft(text);
    if (invalid) return Fail(invalid);
    const other = Object.keys(secrets).find((name) => !draft.envNames.includes(name));
    if (other !== undefined) {
      return Fail(new InvalidHarnessFailure(`${other} is not a variable of this harness.`));
    }
    let current: Harness | undefined;
    if (targetId) {
      const [found, failure] = await this.harness(targetId);
      if (failure) return Fail(failure);
      current = found;
    }
    // A change that starts another program must not hand it the values kept for the old one.
    const kept = current && !this.harnessRules.relaunches(current, draft.input) ? current.env : {};
    const env: Record<string, string> = {};
    for (const name of draft.envNames) {
      const typed = secrets[name];
      const value = typed?.trim() ? typed : kept[name];
      if (value === undefined) return Fail(new InvalidHarnessFailure(`Type a value for ${name}.`));
      env[name] = value;
    }
    const input = { ...draft.input, env };
    return this.settled(
      targetId ? await this.harnesses.update(targetId, input) : await this.harnesses.create(input),
    );
  }

  private async connectionSecretFields(
    draft: string,
    targetId: string | undefined,
  ): Promise<readonly WorkshopSecretField[]> {
    const [input, invalid] = await this.connectionDraft(draft);
    if (invalid || input.signIn.kind === 'none') return [];
    const [connectors, failure] = await this.connectors.list();
    if (failure) return [];
    const kept = connectors.some(
      (one) => one.id === targetId && one.signedIn && !this.connectorRules.moves(one, input),
    );
    return [{ name: CONNECTION_SIGN_IN_FIELD, kept }];
  }

  private async harnessSecretFields(
    draft: string,
    targetId: string | undefined,
  ): Promise<readonly WorkshopSecretField[]> {
    const [parsed, invalid] = this.harnessRules.parseHarnessDraft(draft);
    if (invalid) return [];
    const [harnesses, failure] = await this.harnesses.list();
    if (failure) return [];
    const current = harnesses.find((one) => one.id === targetId);
    const kept = current && !this.harnessRules.relaunches(current, parsed.input) ? current.env : {};
    return parsed.envNames.map((name) => ({ name, kept: kept[name] !== undefined }));
  }

  private async connectionDraft(text: string): Promise<Result<ConnectorInput, Failure>> {
    const [types, failure] = await this.agentTypes.list();
    if (failure) return Fail(failure);
    return this.connectorRules.parseConnectionDraft(
      text,
      types.filter((type) => !type.temporary && !type.hidden).map((type) => type.id),
    );
  }

  private async harness(targetId: string): Promise<Result<Harness, Failure>> {
    const [harnesses, failure] = await this.harnesses.list();
    if (failure) return Fail(failure);
    const harness = harnesses.find((one) => one.id === targetId);
    return harness ? Ok(harness) : Fail(new HarnessNotFoundFailure(targetId));
  }

  private async typesList(heading: string): Promise<string | undefined> {
    const [types, failure] = await this.agentTypes.list();
    if (failure) return undefined;
    return [
      `${heading} (id — title):`,
      ...types
        .filter((type) => !type.temporary && !type.hidden)
        .map((type) => `- ${type.id} — ${type.title}`),
    ].join('\n');
  }

  private settled<T extends { id: string }>([value, failure]: Result<T, Failure>): Saved {
    return failure ? Fail(failure) : Ok({ id: value.id });
  }
}
