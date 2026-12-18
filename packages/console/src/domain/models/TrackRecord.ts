import type {
  AgentTypeView,
  FloorView,
  OfficeSnapshot,
  TaskView,
} from '@cubo/contract/contract/OfficeSnapshot';
import {
  AUTONOMY_PRESETS,
  type Autonomy,
  type AutonomyPreset,
} from '@cubo/contract/kernel/Autonomy';
import { MODEL_TIERS, type ModelTier } from '@cubo/contract/kernel/Models';
import type { ModelTiers } from '@cubo/contract/kernel/ModelTiers';
import type { RunMode } from '@cubo/contract/kernel/RunMode';

/** A record looks at the work that ended in the last 30 days, against the 30 days before. */
export const RECORD_DAYS = 30;

/** The office suggests nothing for a type until this much of its work has ended in the window. */
export const SUGGEST_AFTER = 5;

/** A trend needs this much ended work on both sides. */
const TREND_AFTER = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

/** What a type's ended work did, as counts: the facts a record is made of. */
export type RecordFacts = {
  /** Work that ended: delivered, kept or dropped. */
  readonly ended: number;
  readonly delivered: number;
  /** Delivered without being sent back from review. */
  readonly firstTime: number;
  /** Times the work was sent back from review. */
  readonly reviewRounds: number;
  /** Work you never stepped into. */
  readonly untouched: number;
  /** The tokens all of that work took. */
  readonly tokens: number;
};

export type Trend = 'better' | 'worse' | 'same';

export type RecordTrends = {
  readonly firstTime?: Trend;
  readonly reviewRounds?: Trend;
  readonly tokensPerDelivery?: Trend;
  readonly untouched?: Trend;
};

/** A change the record earned, which you decide on: the dial every agent of the type works on here, or a lighter tier. */
export type RecordSuggestion =
  | { readonly kind: 'dial'; readonly from: AutonomyPreset; readonly to: AutonomyPreset }
  | { readonly kind: 'tier'; readonly from: ModelTier; readonly to: ModelTier };

export type TypeRecord = {
  readonly agentTypeId: string;
  readonly facts: RecordFacts;
  readonly before: RecordFacts;
  readonly trends: RecordTrends;
  readonly suggestions: readonly RecordSuggestion[];
};

/** Where a record looks: the whole office, or one floor. */
export type RecordScope = { readonly floor?: FloorView };

/** A type's track record: what its work that ended did, and the changes it earned. */
export class TrackRecord {
  constructor(
    private readonly autonomy: Autonomy,
    private readonly modelTiers: ModelTiers,
  ) {}

  /** When a task's work ended, if it did. */
  private endedAt(task: TaskView): number | undefined {
    return task.outcome ? Date.parse(task.closedAt ?? task.updatedAt) : undefined;
  }

  factsOf(tasks: readonly TaskView[]): RecordFacts {
    const delivered = tasks.filter((task) => task.outcome === 'delivered');
    return {
      ended: tasks.length,
      delivered: delivered.length,
      firstTime: delivered.filter((task) => !task.reviewRounds).length,
      reviewRounds: tasks.reduce((sum, task) => sum + (task.reviewRounds ?? 0), 0),
      untouched: tasks.filter((task) => !task.touches).length,
      tokens: tasks.reduce((sum, task) => sum + (task.tokens ?? 0), 0),
    };
  }

  /** All the tokens the ended work took, over what was delivered; none while nothing was. */
  tokensPerDelivery(facts: RecordFacts): number | undefined {
    return facts.delivered > 0 ? facts.tokens / facts.delivered : undefined;
  }

  /** Higher is better when `higher` says so; a change smaller than `step` is the same. */
  private trendOf(before: number, now: number, step: number, higher: boolean): Trend {
    if (Math.abs(now - before) < step) return 'same';
    return now > before === higher ? 'better' : 'worse';
  }

  private trendsOf(facts: RecordFacts, before: RecordFacts): RecordTrends {
    if (facts.ended < TREND_AFTER || before.ended < TREND_AFTER) return {};
    const tokensNow = this.tokensPerDelivery(facts);
    const tokensBefore = this.tokensPerDelivery(before);
    return {
      firstTime: this.trendOf(this.firstTimeShare(before), this.firstTimeShare(facts), 0.1, true),
      reviewRounds: this.trendOf(
        this.roundsPerTask(before),
        this.roundsPerTask(facts),
        0.25,
        false,
      ),
      untouched: this.trendOf(this.untouchedShare(before), this.untouchedShare(facts), 0.1, true),
      ...(tokensNow !== undefined && tokensBefore !== undefined
        ? { tokensPerDelivery: this.trendOf(tokensBefore, tokensNow, tokensBefore * 0.15, false) }
        : {}),
    };
  }

  /** The preset every agent of the type works on, on the floor: its own, else the floor's dial, else the type's run mode. */
  typePreset(floor: FloorView, type: AgentTypeView): AutonomyPreset | undefined {
    const own = floor.typeDials?.[type.id];
    if (own) return own;
    if (!floor.autonomy) return this.autonomy.presetOfRunMode(type.defaultRunMode);
    return floor.autonomy.preset === 'custom' ? undefined : floor.autonomy.preset;
  }

  private suggestionsFor(
    facts: RecordFacts,
    type: AgentTypeView,
    scope: RecordScope,
  ): RecordSuggestion[] {
    if (facts.ended < SUGGEST_AFTER) return [];
    const strong = this.firstTimeShare(facts) >= 0.8 && this.untouchedShare(facts) >= 0.5;
    const weak = this.firstTimeShare(facts) < 0.4;
    const suggestions: RecordSuggestion[] = [];
    const preset = scope.floor ? this.typePreset(scope.floor, type) : undefined;
    if (preset) {
      const at = AUTONOMY_PRESETS.indexOf(preset);
      const to = strong ? AUTONOMY_PRESETS[at + 1] : weak ? AUTONOMY_PRESETS[at - 1] : undefined;
      if (to) suggestions.push({ kind: 'dial', from: preset, to });
    }
    const tier = this.modelTiers.tierOf(type.model ?? '');
    const lighter = tier ? MODEL_TIERS[MODEL_TIERS.indexOf(tier) + 1] : undefined;
    if (strong && tier && lighter) suggestions.push({ kind: 'tier', from: tier, to: lighter });
    return suggestions;
  }

  /**
   * A type's track record: what its work that ended did, in the office or on a floor, over the last 30 days against the 30
   * days before, and the changes it earned. Read from the tasks, so it stays when the people who did the work have left.
   * Nothing when none of its work ended in either window.
   */
  trackRecord(
    snapshot: Pick<OfficeSnapshot, 'tasks'>,
    type: AgentTypeView,
    now: number,
    scope: RecordScope = {},
  ): TypeRecord | undefined {
    const since = now - RECORD_DAYS * DAY_MS;
    const from = since - RECORD_DAYS * DAY_MS;
    const ended = snapshot.tasks.filter(
      (task) =>
        task.agentTypeId === type.id &&
        !task.parentTaskId &&
        (!scope.floor || task.floorId === scope.floor.id),
    );
    const inWindow = (start: number, end: number) =>
      ended.filter((task) => {
        const at = this.endedAt(task);
        return at !== undefined && at >= start && at < end;
      });
    const recent = inWindow(since, now + 1);
    const earlier = inWindow(from, since);
    if (recent.length === 0 && earlier.length === 0) return undefined;
    const facts = this.factsOf(recent);
    const before = this.factsOf(earlier);
    return {
      agentTypeId: type.id,
      facts,
      before,
      trends: this.trendsOf(facts, before),
      suggestions: this.suggestionsFor(facts, type, scope),
    };
  }

  /** The run mode a type's preset on the floor names, when its record earned it one. */
  earnedRunMode(
    floor: FloorView | undefined,
    agentTypeId: string | undefined,
  ): RunMode | undefined {
    const earned = agentTypeId === undefined ? undefined : floor?.typeDials?.[agentTypeId];
    return earned ? this.autonomy.runModeOfPreset(earned, false) : undefined;
  }

  /** The share of ended work delivered the first time. */
  firstTimeShare(facts: RecordFacts): number {
    return facts.firstTime / facts.ended;
  }

  /** The share of ended work you never stepped into. */
  untouchedShare(facts: RecordFacts): number {
    return facts.untouched / facts.ended;
  }

  /** How often, on average, ended work went back from review. */
  roundsPerTask(facts: RecordFacts): number {
    return facts.reviewRounds / facts.ended;
  }
}
