import type {
  FloorView,
  OfficeSnapshot,
  PermissionRequestView,
  RuleView,
  StaffMemberView,
} from '@cubo/contract/contract/OfficeSnapshot';

import type { OfficeSelectors } from './OfficeSelectors';

/** The fewest and the most characters of a rule written as a sentence, as the office takes it. */
export const MIN_SENTENCE = 10;
export const MAX_SENTENCE = 400;

export type SentenceProblem = 'short' | 'long';

/** What the console needs to know of rules written as sentences, which the rule reviewer reads requests against. */
export class SentenceRules {
  constructor(private readonly selectors: OfficeSelectors) {}

  inForce(snapshot: Pick<OfficeSnapshot, 'sentenceRules'>): boolean {
    return snapshot.sentenceRules === true;
  }

  /** Whether a proposed rule is the user's to accept: not one the office would refuse. */
  waits(snapshot: Pick<OfficeSnapshot, 'sentenceRules'>, rule: RuleView): boolean {
    return !!rule.suggested && (rule.kind !== 'sentence' || this.inForce(snapshot));
  }

  /** The rules that block which a waiting request was not fully checked against, each said once. */
  uncheckedBlocks(
    snapshot: Pick<OfficeSnapshot, 'sentenceRules'>,
    requests: readonly Pick<PermissionRequestView, 'review'>[],
  ): readonly string[] {
    if (!this.inForce(snapshot)) return [];
    return [...new Set(requests.flatMap((request) => request.review?.unchecked ?? []))];
  }

  problem(sentence: string): SentenceProblem | undefined {
    const { length } = sentence.trim();
    if (length < MIN_SENTENCE) return 'short';
    return length > MAX_SENTENCE ? 'long' : undefined;
  }

  /**
   * Whether a harness working on the floor has no mode in which it asks, for the run mode its tasks have there: what it
   * does without asking never reaches the rules. The office's own harness counts, as a new hire may run on it.
   */
  unseen(snapshot: OfficeSnapshot, floor: FloorView): boolean {
    const { officeHarnessId, defaultRunMode } = snapshot.settings;
    const planFirst = (runMode: string) => floor.autonomy?.planFirst ?? runMode === 'plan';
    const used = [
      { harnessId: officeHarnessId, plans: planFirst(defaultRunMode) },
      ...this.selectors
        .staffOnFloor(snapshot, floor.id)
        .flatMap((person) => this.worksOn(snapshot, person, planFirst)),
    ];
    return used.some(
      ({ harnessId, plans }) =>
        !this.selectors.harnessById(snapshot, harnessId)?.modeMap[plans ? 'plan' : 'manual'],
    );
  }

  private worksOn(
    snapshot: OfficeSnapshot,
    person: StaffMemberView,
    planFirst: (runMode: string) => boolean,
  ) {
    const type = this.selectors.agentTypeById(snapshot, person.agentTypeId);
    return type ? [{ harnessId: type.harnessId, plans: planFirst(type.defaultRunMode) }] : [];
  }
}
