import { MISLEADING_IN_NAMES } from '@cubo/contract/kernel/PlainTexts';
import type { LimitTarget, RuleKind, SentenceOutcome } from '@cubo/contract/kernel/Rules';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RulesRepository } from '../../../repositories/rules-repository/RulesRepository';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { FloorRuleLimitFailure } from '../../models/FloorRuleLimitFailure';
import { InvalidRuleFailure } from '../../models/InvalidRuleFailure';
import { LimitRefusedFailure } from '../../models/LimitRefusedFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeAddresses } from '../../models/OfficeAddresses';
import { OfficeAddressRefusedFailure } from '../../models/OfficeAddressRefusedFailure';
import { OfficeRuleLimitFailure } from '../../models/OfficeRuleLimitFailure';
import type { ReviewInput } from '../../models/ReviewInput';
import {
  BUILT_IN_RULES,
  MAX_RULES,
  MAX_SENTENCE_RULES_PER_FLOOR,
  type Rule,
  type RulePlace,
  type RuleProposer,
  SECURITY_RULES,
} from '../../models/Rule';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RuleMatching } from '../../models/RuleMatching';
import { RuleNotFoundFailure } from '../../models/RuleNotFoundFailure';
import { SentenceMarksFailure } from '../../models/SentenceMarksFailure';
import type { StorageFailure } from '../../models/StorageFailure';
import type {
  CommandWords,
  NamedFiles,
  PermissionRequest,
  Reported,
  Task,
} from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HostPlatform } from '../../ports/HostPlatform';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
import type { LimitKeeper } from '../permission-desk/PermissionDesk';

export type NewRule = {
  readonly kind: RuleKind;
  readonly title: string;
  readonly text: string;
  readonly limitOn?: LimitTarget;
  readonly outcome?: SentenceOutcome;
  readonly floorId?: string;
  readonly agentTypeId?: string;
  readonly proposedBy?: RuleProposer;
  readonly suggested?: boolean;
  /** You typed this allow rule yourself, on the Rules page: it covers any request with its title. */
  readonly byTitle?: true;
  /** What an exact rule covers: the digest of the request its card held. */
  readonly digest?: string;
};

/** A change to a rule: `null` widens its scope back to every floor or every agent type. */
export type RuleChanges = {
  readonly title?: string;
  readonly text?: string;
  readonly limitOn?: LimitTarget;
  readonly outcome?: SentenceOutcome;
  readonly floorId?: string | null;
  readonly agentTypeId?: string | null;
  readonly off?: boolean;
};

/** A guard rail kept by an earlier version: a floor's own text, or a built-in's switch. */
export type LegacyRail = {
  readonly id: string;
  readonly floorId: string;
  readonly title: string;
  readonly rule: string;
  readonly createdAt: string;
  readonly builtIn?: string;
};

type RuleFailure = RuleNotFoundFailure | InvalidRuleFailure;

/** The office's rules: the built-in ones, each with a switch, and the ones you or your people added. */
@Injectable()
export class RulesService implements LimitKeeper {
  private readonly records = new Map<string, Rule>();
  private changes = 0;
  /**
   * The switch for rules written as sentences. Off, none is saved, no request is checked against one a rules file holds,
   * and the console shows nothing of them but how to remove it. Turning them on removes this and `unchecked`.
   */
  protected readonly sentenceRulesEnforced: boolean = false;

  constructor(
    private readonly repository: RulesRepository,
    private readonly floors: FloorsRepository,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly ruleMatching: RuleMatching,
    private readonly taskLifecycle: TaskLifecycle,
    private readonly platform: HostPlatform,
    private readonly office: OfficeAddresses,
  ) {}

  async load(): Promise<Result<void, StorageFailure>> {
    const [records, failure] = await this.repository.list();
    if (failure) return Fail(failure);
    for (const record of records) this.records.set(record.id, record);
    return this.meetSecurityRules();
  }

  /**
   * The security rules are kept as switches the first time an office starts with them, so they are known from then on.
   * An office that already had rules or floors is told once; a brand-new one has nothing to be told about.
   */
  private async meetSecurityRules(): Promise<Result<void, StorageFailure>> {
    if (SECURITY_RULES.some((rule) => this.records.has(rule.id))) return Ok(undefined);
    const [floors, failure] = await this.floors.list();
    if (failure) return Fail(failure);
    const existing = this.records.size > 0 || floors.length > 0;
    for (const rule of SECURITY_RULES) {
      // Only the user's own switch is kept: the shipped default (`off`) is read from the rule itself.
      const { off: _off, ...record } = rule;
      this.records.set(rule.id, record);
      const [, saveFailure] = await this.repository.save(record);
      if (saveFailure) return Fail(saveFailure);
    }
    if (existing) {
      this.events.publish({
        type: 'notice',
        notice: { kind: 'securityRules', count: SECURITY_RULES.length },
      });
    }
    return Ok(undefined);
  }

  /** Brings over the guard rails of an earlier version, once: each floor's own become instructions for that floor. */
  importRails(rails: readonly LegacyRail[]): void {
    if (this.records.size > 0) return;
    for (const rail of rails.filter((each) => !each.builtIn)) {
      const [text] = this.ruleMatching.ruleText({
        kind: 'instruction',
        title: rail.title,
        text: rail.rule,
      });
      if (text) {
        this.keep({
          id: rail.id,
          kind: 'instruction',
          ...text,
          floorId: rail.floorId,
          builtIn: false,
          createdAt: rail.createdAt,
        });
      }
    }
  }

  /** Every rule: the built-in ones first, then the others, oldest first. */
  list(): readonly Rule[] {
    const builtIn = BUILT_IN_RULES.map((rule) => {
      const off = this.records.get(rule.id)?.off ?? rule.off;
      const { off: _off, ...rest } = rule;
      return off ? { ...rest, off: true } : rest;
    });
    const own = [...this.records.values()]
      .filter((record) => !record.builtIn)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return [...builtIn, ...own];
  }

  /** The rules that do something for a task: on, accepted, and covering its floor and agent type. */
  forPlace(place: RulePlace): readonly Rule[] {
    return this.list().filter((rule) => this.ruleMatching.appliesTo(rule, place));
  }

  /** Whether rules written as sentences are in force: the console shows them only then. */
  checksSentences(): boolean {
    return this.sentenceRulesEnforced;
  }

  /** The sentence rules a task's requests are checked against. */
  sentenceRulesFor(place: RulePlace): readonly Rule[] {
    if (!this.sentenceRulesEnforced) return [];
    return this.forPlace(place).filter((rule) => rule.kind === 'sentence');
  }

  /** Goes up with every rule added, changed or removed: a decision made under another version is not used again. */
  get version(): number {
    return this.changes;
  }

  /**
   * The limit a task's request breaks, matched against paths in the folder it works in (a sub-task's is its parent's),
   * and against paths outside it as the floor's folder names them.
   */
  async broken(
    task: Task,
    request: PermissionRequest &
      CommandWords &
      Pick<NamedFiles, 'destinations'> & { readonly reviewInput?: ReviewInput },
    parent?: Task,
  ): Promise<Rule | undefined> {
    const rules = this.forPlace(task);
    if (!rules.some((rule) => rule.kind === 'limit')) return undefined;
    const [floor] = await this.floors.get(task.floorId);
    return this.ruleMatching.brokenLimit(
      rules,
      request,
      this.taskLifecycle.folderOf(task, parent) ?? floor?.path ?? '',
      { host: this.platform, otherRoot: floor?.path },
    );
  }

  /**
   * Why a line the office would run itself for an agent or an automation may not start, if it may not: it names the
   * office's own address, as a command a harness starts may not, or a limit stops it.
   */
  lineRefusal(
    place: RulePlace,
    line: string,
  ): OfficeAddressRefusedFailure | LimitRefusedFailure | undefined {
    // On Windows `cmd` takes `^` off the line, so the address is read without it too.
    const read = this.platform.isWindows() ? [line, line.replaceAll('^', '')] : [line];
    if (this.office.named(read.join('\n'))) return new OfficeAddressRefusedFailure();
    const limit = this.brokenByLine(place, line);
    return limit ? new LimitRefusedFailure(limit.title) : undefined;
  }

  /**
   * The limit that stops a line the office would run itself in the system shell, if any: an app's command or a repeat's
   * check. It is read as a permission request naming that command is. On Windows `cmd` runs it, which takes `^` off it.
   */
  brokenByLine(place: RulePlace, line: string): Rule | undefined {
    const windows = this.platform.isWindows();
    return this.ruleMatching.brokenLimit(
      this.forPlace(place),
      {
        toolKind: 'execute',
        title: line,
        command: line,
        ...(windows ? { otherShell: true, commandContext: [line.replaceAll('^', '')] } : {}),
      },
      '',
    );
  }

  /**
   * The command limit that stops a value handed to a program in its environment, if any. A value is no shell line, so
   * every limit reads it whole.
   */
  brokenByValue(place: RulePlace, value: string): Rule | undefined {
    const commandContext = this.platform.isWindows() ? [value.replaceAll('^', '')] : [];
    return this.ruleMatching.brokenLimit(
      this.forPlace(place),
      { toolKind: 'execute', title: value, command: value, otherShell: true, commandContext },
      '',
    );
  }

  /** The rule that lets a task's request go ahead without asking: one for its title, or for its very digest. */
  async allowed(
    task: Task,
    request: PermissionRequest & Reported,
    digest?: string,
  ): Promise<Rule | undefined> {
    return this.ruleMatching.allowedBy(this.forPlace(task), request, digest);
  }

  async add(
    input: NewRule,
  ): Promise<Result<Rule, InvalidRuleFailure | FloorNotFoundFailure | StorageFailure>> {
    const unchecked = this.unchecked(input.kind);
    if (unchecked) return Fail(unchecked);
    if (input.kind === 'exact' && !input.digest) {
      return Fail(
        new InvalidRuleFailure('Only “Always” on a card makes a rule for one exact request.'),
      );
    }
    if (input.floorId !== undefined) {
      const [floor, floorFailure] = await this.floors.get(input.floorId);
      if (floorFailure) return Fail(floorFailure);
      if (!floor) return Fail(new FloorNotFoundFailure(input.floorId));
    }
    const [text, invalid] = this.ruleMatching.ruleText(input);
    if (invalid) return Fail(invalid);
    const misleading =
      this.misleadingSentence(input.kind, text.text) ??
      this.misleadingTitle(input.kind, text.title);
    if (misleading) return Fail(misleading);
    if (this.list().filter((rule) => !rule.builtIn).length >= MAX_RULES) {
      return Fail(new OfficeRuleLimitFailure(MAX_RULES));
    }
    const crowded = input.kind === 'sentence' ? this.crowded(input.floorId) : undefined;
    if (crowded) return Fail(crowded);
    const rule: Rule = {
      id: this.ids.newId('rule'),
      kind: input.kind,
      ...text,
      ...(input.kind === 'limit' ? { limitOn: input.limitOn } : {}),
      ...(input.outcome ? { outcome: input.outcome } : {}),
      ...(input.floorId !== undefined ? { floorId: input.floorId } : {}),
      ...(input.agentTypeId !== undefined ? { agentTypeId: input.agentTypeId } : {}),
      ...(input.proposedBy ? { proposedBy: input.proposedBy } : {}),
      ...(input.suggested ? { suggested: true } : {}),
      ...(input.kind === 'exact' ? { digest: input.digest } : {}),
      // Only your own rule carries the mark: a proposed one is not yours until you write it.
      ...(input.kind === 'allow' && input.byTitle && !input.proposedBy && !input.suggested
        ? { byTitle: true }
        : {}),
      builtIn: false,
      createdAt: this.clock.now(),
    };
    this.keep(rule);
    return Ok(rule);
  }

  /**
   * Why a title someone wrote cannot be taken, if it could pass for something else. A rule made from a card carries the
   * request's own title, which the console writes out as it does on the card.
   */
  private misleadingTitle(kind: RuleKind, title: string): InvalidRuleFailure | undefined {
    if (kind === 'allow' || kind === 'exact' || !MISLEADING_IN_NAMES.test(title)) return undefined;
    return new InvalidRuleFailure(
      'A rule’s title may not hold control characters, line breaks or text-direction characters.',
    );
  }

  /** A sentence may run over several lines; anything else that hides or turns text is refused, wherever it is. */
  private misleadingSentence(kind: RuleKind, sentence: string): SentenceMarksFailure | undefined {
    if (kind !== 'sentence' || !MISLEADING_IN_NAMES.test(sentence.replace(/[\t\n\r]+/g, ' ')))
      return undefined;
    return new SentenceMarksFailure();
  }

  /** Changes a rule; a built-in one's text is fixed, so only its switch changes. */
  update(ruleId: string, changes: RuleChanges): Result<void, RuleFailure> {
    const builtIn = BUILT_IN_RULES.find((rule) => rule.id === ruleId);
    if (builtIn) {
      const { off, ...rest } = changes;
      if (Object.keys(rest).length > 0)
        return Fail(new InvalidRuleFailure('A built-in rule’s text cannot change.'));
      this.keep({ ...builtIn, off: off ?? false });
      return Ok(undefined);
    }
    const rule = this.records.get(ruleId);
    if (!rule) return Fail(new RuleNotFoundFailure(ruleId));
    const unchecked = this.unchecked(rule.kind);
    if (unchecked) return Fail(unchecked);
    if (rule.kind === 'exact' && changes.text !== undefined && changes.text !== rule.text) {
      return Fail(new InvalidRuleFailure('A rule for one exact request cannot be rewritten.'));
    }
    const limitOn = changes.limitOn ?? rule.limitOn;
    const outcome = changes.outcome ?? rule.outcome;
    // A title the office took from the sentence follows the sentence.
    const derived =
      rule.kind === 'sentence' && rule.title === this.ruleMatching.sentenceTitle(rule.text);
    const [text, invalid] = this.ruleMatching.ruleText({
      kind: rule.kind,
      title: changes.title ?? (derived ? '' : rule.title),
      text: changes.text ?? rule.text,
      ...(limitOn ? { limitOn } : {}),
      ...(outcome ? { outcome } : {}),
    });
    if (invalid) return Fail(invalid);
    // Only a new title is asked: a rule that already has such a one can still be switched and changed.
    const misleading =
      (text.text === rule.text ? undefined : this.misleadingSentence(rule.kind, text.text)) ??
      (text.title === rule.title ? undefined : this.misleadingTitle(rule.kind, text.title));
    if (misleading) return Fail(misleading);
    const { floorId: _floorId, agentTypeId: _agentTypeId, off: _off, ...rest } = rule;
    const floorId = changes.floorId === null ? undefined : (changes.floorId ?? rule.floorId);
    const agentTypeId =
      changes.agentTypeId === null ? undefined : (changes.agentTypeId ?? rule.agentTypeId);
    const off = changes.off ?? rule.off;
    const crowded =
      rule.kind === 'sentence' && floorId !== rule.floorId
        ? this.crowded(floorId, rule.id)
        : undefined;
    if (crowded) return Fail(crowded);
    this.keep({
      ...rest,
      ...text,
      ...(rule.kind === 'limit' ? { limitOn } : {}),
      ...(outcome ? { outcome } : {}),
      ...(floorId !== undefined ? { floorId } : {}),
      ...(agentTypeId !== undefined ? { agentTypeId } : {}),
      ...(off ? { off: true } : {}),
    });
    return Ok(undefined);
  }

  /** A proposed rule you said yes to starts doing its job. */
  accept(ruleId: string): Result<void, RuleFailure> {
    const rule = this.records.get(ruleId);
    if (!rule?.suggested) return Fail(new RuleNotFoundFailure(ruleId));
    const unchecked = this.unchecked(rule.kind);
    if (unchecked) return Fail(unchecked);
    const { suggested: _suggested, ...rest } = rule;
    this.keep(rest);
    return Ok(undefined);
  }

  remove(ruleId: string): Result<void, RuleFailure> {
    if (this.ruleMatching.isBuiltInRule(ruleId))
      return Fail(new InvalidRuleFailure('A built-in rule cannot be removed; switch it off.'));
    if (!this.records.has(ruleId)) return Fail(new RuleNotFoundFailure(ruleId));
    this.forget(ruleId);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  /** A floor that closes takes its own rules with it. */
  closeFloor(floorId: string): void {
    for (const record of [...this.records.values()])
      if (record.floorId === floorId) this.forget(record.id);
  }

  private unchecked(kind: RuleKind): InvalidRuleFailure | undefined {
    if (kind !== 'sentence' || this.sentenceRulesEnforced) return undefined;
    return new InvalidRuleFailure(
      'The office can’t check rules written in your own words yet, so it doesn’t save them.',
    );
  }

  /**
   * Whether one more sentence rule of that scope would put more than the most on a floor it reaches, counting those off
   * or waiting for your OK. `moving` is the rule that changes scope, counted where it goes.
   */
  private crowded(floorId: string | undefined, moving?: string): InvalidRuleFailure | undefined {
    const others = this.list().filter((rule) => rule.kind === 'sentence' && rule.id !== moving);
    const perFloor = new Map<string | undefined, number>();
    for (const rule of others) perFloor.set(rule.floorId, (perFloor.get(rule.floorId) ?? 0) + 1);
    const everywhere = perFloor.get(undefined) ?? 0;
    perFloor.delete(undefined);
    const there =
      floorId === undefined ? Math.max(0, ...perFloor.values()) : (perFloor.get(floorId) ?? 0);
    if (everywhere + there < MAX_SENTENCE_RULES_PER_FLOOR) return undefined;
    return new FloorRuleLimitFailure(MAX_SENTENCE_RULES_PER_FLOOR);
  }

  private keep(rule: Rule): void {
    this.changes += 1;
    this.records.set(rule.id, rule);
    void this.repository.save(rule);
    this.events.publish({ type: 'office.changed' });
  }

  private forget(id: string): void {
    this.changes += 1;
    this.records.delete(id);
    void this.repository.remove(id);
  }
}
