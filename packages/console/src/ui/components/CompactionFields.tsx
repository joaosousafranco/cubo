import {
  type CompactionLimit,
  type CompactionSettings,
  MIN_COMPACTION_TOKENS,
} from '@cubo/contract/kernel/Compaction';
import { useTranslation } from 'react-i18next';

import { Input } from './primitives/input';
import { Switch } from './primitives/switch';

/** A limit as the form edits it: on or off, and its size in thousands of tokens as typed. */
export type LimitDraft = { readonly enabled: boolean; readonly thousands: string };
export type CompactionDraft = { readonly betweenTurns: LimitDraft; readonly midTurn: LimitDraft };

const THOUSAND = 1_000;

export function compactionDraft(settings: CompactionSettings): CompactionDraft {
  const draft = (limit: CompactionLimit): LimitDraft => ({
    enabled: limit.enabled,
    thousands: String(limit.tokens / THOUSAND),
  });
  return { betweenTurns: draft(settings.betweenTurns), midTurn: draft(settings.midTurn) };
}

/**
 * The limits to save. A size that is not a number reaches the office as such, which refuses it with its reason; a limit
 * switched off keeps its saved size instead, so a size cleared or mistyped there cannot stop the form from saving.
 */
export function compactionFrom(
  draft: CompactionDraft,
  saved: CompactionSettings,
): CompactionSettings {
  const limit = ({ enabled, thousands }: LimitDraft, was: CompactionLimit): CompactionLimit => {
    const tokens = Math.round(Number(thousands) * THOUSAND);
    const usable = Number.isInteger(tokens) && tokens >= MIN_COMPACTION_TOKENS;
    return { enabled, tokens: enabled || usable ? tokens : was.tokens };
  };
  return {
    betweenTurns: limit(draft.betweenTurns, saved.betweenTurns),
    midTurn: limit(draft.midTurn, saved.midTurn),
  };
}

/** At what context size the office compacts a session, between turns and mid-turn, each with its own switch. */
export function CompactionFields({
  value,
  onChange,
}: {
  readonly value: CompactionDraft;
  readonly onChange: (value: CompactionDraft) => void;
}) {
  const { t } = useTranslation();
  const row = (key: keyof CompactionDraft) => {
    const limit = value[key];
    const change = (next: Partial<LimitDraft>) =>
      onChange({ ...value, [key]: { ...limit, ...next } });
    return (
      // Each row lays its switch, size and unit on the shared grid's columns, so both rows line up.
      <div key={key} className="contents">
        <div className="flex items-center gap-2">
          <Switch
            id={`compaction-${key}-on`}
            checked={limit.enabled}
            onCheckedChange={(enabled) => change({ enabled })}
          />
          <label htmlFor={`compaction-${key}-on`} className="text-sm">
            {t(`settings.compaction.${key}.switch`)}
          </label>
        </div>
        <label htmlFor={`compaction-${key}-at`} className="sr-only">
          {t(`settings.compaction.${key}.at`)}
        </label>
        <Input
          id={`compaction-${key}-at`}
          type="number"
          inputMode="numeric"
          min={10}
          step={10}
          value={limit.thousands}
          disabled={!limit.enabled}
          onChange={(event) => change({ thousands: event.target.value })}
          className="w-28 tabular-nums"
        />
        <span className="text-xs text-muted-foreground">{t('settings.compaction.unit')}</span>
      </div>
    );
  };
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">{t('settings.compaction.title')}</legend>
      <div className="grid grid-cols-[auto_auto_1fr] items-center gap-x-3 gap-y-2">
        {row('betweenTurns')}
        {row('midTurn')}
      </div>
      <p className="text-xs text-pretty text-muted-foreground">{t('settings.compaction.hint')}</p>
    </fieldset>
  );
}
