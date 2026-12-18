import type { AgentTypeView, FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import { AUTONOMY_PRESETS } from '@cubo/contract/kernel/Autonomy';
import { ModelTiers } from '@cubo/contract/kernel/ModelTiers';
import { useInjection } from '@jsfsi-core/ts-react';
import { Lightbulb, Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TokenUsage } from '../../../domain/models/TokenUsage';
import {
  type RecordSuggestion,
  TrackRecord,
  type Trend,
  type TypeRecord,
} from '../../../domain/models/TrackRecord';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { useNow } from '../../app/useNow';
import { Button } from '../../components/primitives/button';

const TREND_ICON = { better: TrendingUp, worse: TrendingDown, same: Minus } as const;
const TREND_TONE = {
  better: 'text-success',
  worse: 'text-destructive',
  same: 'text-muted-foreground',
} as const;

function TrendMark({ trend }: { trend?: Trend }) {
  const { t } = useTranslation();
  if (!trend) return null;
  const Icon = TREND_ICON[trend];
  return (
    <Icon
      className={`size-3.5 shrink-0 ${TREND_TONE[trend]}`}
      aria-label={t(`trackRecord.trend.${trend}`)}
    />
  );
}

function Fact({ label, value, trend }: { label: string; value: string; trend?: Trend }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="flex items-center gap-1.5 tabular-nums">
        {value}
        <TrendMark trend={trend} />
      </dd>
    </>
  );
}

/** The four facts of a record, each with how it moved against the 30 days before. */
function RecordFacts({ record }: { record: TypeRecord }) {
  const trackRecords = useInjection(TrackRecord);
  const tokenUsage = useInjection(TokenUsage);
  const { t, i18n } = useTranslation();
  const { facts, trends } = record;
  const perDelivery = trackRecords.tokensPerDelivery(facts);
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
      <Fact
        label={t('trackRecord.firstTime')}
        value={t('trackRecord.ofEnded', { count: facts.firstTime, of: facts.ended })}
        trend={trends.firstTime}
      />
      <Fact
        label={t('trackRecord.reviewRounds')}
        value={t('trackRecord.perTask', {
          rounds: new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(
            trackRecords.roundsPerTask(facts),
          ),
        })}
        trend={trends.reviewRounds}
      />
      <Fact
        label={t('trackRecord.tokens')}
        value={
          perDelivery === undefined
            ? t('trackRecord.noDelivery')
            : tokenUsage.formatTokens(Math.round(perDelivery), i18n.language)
        }
        trend={trends.tokensPerDelivery}
      />
      <Fact
        label={t('trackRecord.untouched')}
        value={t('trackRecord.ofEnded', { count: facts.untouched, of: facts.ended })}
        trend={trends.untouched}
      />
    </dl>
  );
}

const keyOf = (suggestion: RecordSuggestion) =>
  `${suggestion.kind}:${suggestion.from}:${suggestion.to}`;

/** A change the record earned, in words, with "Make the change" and "Not now". */
function Suggestion({
  suggestion,
  type,
  floor,
  onDone,
}: {
  suggestion: RecordSuggestion;
  type: AgentTypeView;
  floor?: FloorView;
  onDone: () => void;
}) {
  const modelTiers = useInjection(ModelTiers);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const [busy, setBusy] = useState(false);
  const dial = suggestion.kind === 'dial';
  const text = dial
    ? t('trackRecord.dial', {
        type: type.title,
        floor: floor!.name,
        to: t(`autonomy.${suggestion.to}`),
        from: t(`autonomy.${suggestion.from}`),
      })
    : t('trackRecord.tier', {
        type: type.title,
        to: t(`models.tier.${suggestion.to}`),
        from: t(`models.tier.${suggestion.from}`),
      });
  const up =
    dial && AUTONOMY_PRESETS.indexOf(suggestion.to) > AUTONOMY_PRESETS.indexOf(suggestion.from);
  const why = dial
    ? t(up ? 'trackRecord.dialUpWhy' : 'trackRecord.dialDownWhy')
    : t('trackRecord.tierWhy');
  const apply = async () => {
    setBusy(true);
    const change =
      suggestion.kind === 'dial'
        ? run('floors.setTypeDial', {
            floorId: floor!.id,
            agentTypeId: type.id,
            preset: suggestion.to,
          })
        : run('agentTypes.setModel', {
            agentTypeId: type.id,
            model: modelTiers.tierChoice(suggestion.to),
          });
    const [, failure] = await change;
    setBusy(false);
    if (!failure) onDone();
  };
  return (
    <li className="flex flex-col gap-1.5 rounded-md border border-dashed p-2 text-xs">
      <p className="flex gap-1.5">
        <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />
        <span>
          <span className="font-medium">{text}</span>{' '}
          <span className="text-muted-foreground">{why}</span>
        </span>
      </p>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onDone}>
          {t('trackRecord.notNow')}
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void apply()}>
          {t('trackRecord.apply')}
        </Button>
      </div>
    </li>
  );
}

/**
 * A type's track record on its card: what its work that ended did, in the office or on a floor, with how each fact moved,
 * and the changes the record earned. Facts, not points.
 */
export function TrackRecordPanel({ type, floor }: { type: AgentTypeView; floor?: FloorView }) {
  const trackRecords = useInjection(TrackRecord);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const { run } = useInjection(OfficeStore);
  const now = useNow(60_000);
  const [settled, setSettled] = useState<readonly string[]>([]);
  const record = trackRecords.trackRecord(snapshot, type, now, floor ? { floor } : {});
  const own = floor?.typeDials?.[type.id];
  const suggestions = (record?.suggestions ?? []).filter((each) => !settled.includes(keyOf(each)));
  return (
    <section
      aria-label={t('trackRecord.title')}
      className="flex flex-col gap-2 border-t pt-3 text-xs"
    >
      <h3 className="font-medium">{t('trackRecord.title')}</h3>
      {!record ? (
        <p className="text-muted-foreground">{t('trackRecord.none')}</p>
      ) : record.facts.ended === 0 ? (
        <p className="text-muted-foreground">{t('trackRecord.nothingRecent')}</p>
      ) : (
        <>
          <RecordFacts record={record} />
          <p className="text-muted-foreground">{t('trackRecord.window')}</p>
        </>
      )}
      {suggestions.length > 0 && (
        <ul className="flex flex-col gap-2">
          {suggestions.map((suggestion) => (
            <Suggestion
              key={keyOf(suggestion)}
              suggestion={suggestion}
              type={type}
              floor={floor}
              onDone={() => setSettled((current) => [...current, keyOf(suggestion)])}
            />
          ))}
        </ul>
      )}
      {floor && own && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex-1 text-muted-foreground">
            {t('trackRecord.ownDial', {
              floor: floor.name,
              type: type.title,
              preset: t(`autonomy.${own}`),
            })}
          </span>
          <Button
            size="sm"
            variant="link"
            className="h-auto px-0"
            onClick={() =>
              void run('floors.setTypeDial', {
                floorId: floor.id,
                agentTypeId: type.id,
                preset: null,
              })
            }
          >
            {t('trackRecord.floorDial')}
          </Button>
        </div>
      )}
    </section>
  );
}
