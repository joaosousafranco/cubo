import {
  USAGE_PERIODS,
  type UsageBucket,
  type UsageFilterOptions,
  type UsagePeriod,
  type UsageQuery,
  type UsageReportView,
} from '@cubo/contract/contract/Usage';
import { useInjection } from '@jsfsi-core/ts-react';
import { AlertTriangle } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { BUCKETS_FOR, TokenUsage } from '../../../domain/models/TokenUsage';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { Button } from '../../components/primitives/button';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { NativeSelect } from '../../components/primitives/select';
import { PageHeader } from '../PageHeader';
import { HistoryChart } from './HistoryChart';

type Answer = { readonly query: string; readonly report?: UsageReportView };

const isPeriod = (value: string | null): value is UsagePeriod =>
  USAGE_PERIODS.some((period) => period === value);

/** A headline number with what it means. */
function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border bg-card p-4">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-display text-2xl font-semibold tabular-nums">{value}</dd>
      <dd className="text-xs text-pretty text-muted-foreground">{note}</dd>
    </div>
  );
}

type Row = {
  readonly key: string;
  readonly label: ReactNode;
  readonly tokens: number;
  /** The share of the row's input read from the prompt cache, when it sent any. */
  readonly cacheHitRate?: number;
  /** The office's compactions in the row, and the context they freed. */
  readonly compacted?: { readonly compactions: number; readonly freed: number };
  readonly note?: ReactNode;
};

/** The usage fields a row takes from a line of the report, leaving out what the line does not have. */
function measured(row: { cacheHitRate?: number; compactions?: number; freed?: number }) {
  return {
    ...(row.cacheHitRate === undefined ? {} : { cacheHitRate: row.cacheHitRate }),
    ...(row.compactions === undefined
      ? {}
      : { compacted: { compactions: row.compactions, freed: row.freed ?? 0 } }),
  };
}

/** How often the office compacted a row's context, and what that freed when it freed anything. */
function Compacted({ compactions, freed }: { compactions: number; freed: number }) {
  const tokenUsage = useInjection(TokenUsage);
  const { t, i18n } = useTranslation();
  return (
    <span data-testid="compacted" className="text-xs tabular-nums text-muted-foreground">
      {t('usage.compactedRow', { count: compactions })}
      {freed > 0 &&
        t('usage.freedRow', {
          count: freed,
          tokens: tokenUsage.formatTokens(freed, i18n.language),
        })}
    </span>
  );
}

/** How much of a row's input the prompt cache read, beside its tokens. */
function Cached({ share }: { share: number }) {
  const tokenUsage = useInjection(TokenUsage);
  const { t, i18n } = useTranslation();
  const shown = tokenUsage.formatShare(share, i18n.language);
  return (
    <span
      title={t('usage.cachedNote', { share: shown })}
      className="text-xs tabular-nums text-muted-foreground"
    >
      <span className="sr-only">{t('usage.cachedNote', { share: shown })}</span>
      <span aria-hidden>{t('usage.cached', { share: shown })}</span>
    </span>
  );
}

/** How many rows one page of a ranked list shows; the rest are a page away, so the list never grows without bound. */
export const ROWS_PER_PAGE = 8;

/** A ranked list with a thin bar for each row's share of the largest, a page at a time so it does not grow unbounded. */
function BarList({ title, rows }: { title: string; rows: readonly Row[] }) {
  const tokenUsage = useInjection(TokenUsage);
  const { t, i18n } = useTranslation();
  const [page, setPage] = useState(0);
  const top = Math.max(1, ...rows.map((row) => row.tokens));
  const pages = Math.max(1, Math.ceil(rows.length / ROWS_PER_PAGE));
  const current = Math.min(page, pages - 1);
  const shown = rows.slice(current * ROWS_PER_PAGE, (current + 1) * ROWS_PER_PAGE);
  return (
    <section aria-label={title} className="flex flex-col gap-2 rounded-lg border bg-card p-4">
      <h2 className="text-sm font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('usage.none')}</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {shown.map((row) => (
            <li key={row.key} className="flex flex-col gap-1">
              <span className="flex items-baseline gap-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{row.label}</span>
                <span className="tabular-nums text-muted-foreground">
                  {tokenUsage.formatTokens(row.tokens, i18n.language)}
                </span>
                {row.cacheHitRate !== undefined && <Cached share={row.cacheHitRate} />}
                {row.compacted && <Compacted {...row.compacted} />}
              </span>
              <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                <span
                  className="block h-full rounded-full bg-primary"
                  style={{ width: `${(row.tokens / top) * 100}%` }}
                />
              </span>
              {row.note}
            </li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <div className="mt-1 flex items-center justify-center gap-3 text-xs">
          <Button
            size="sm"
            variant="outline"
            disabled={current === 0}
            onClick={() => setPage(current - 1)}
          >
            {t('library.previous')}
          </Button>
          <span>{t('library.page', { page: current + 1, pages })}</span>
          <Button
            size="sm"
            variant="outline"
            disabled={current >= pages - 1}
            onClick={() => setPage(current + 1)}
          >
            {t('library.next')}
          </Button>
        </div>
      )}
    </section>
  );
}

/** The report itself: the headline numbers, the history, and everything that used tokens. */
function Report({ report }: { report: UsageReportView }) {
  const tokenUsage = useInjection(TokenUsage);
  const selectors = useInjection(OfficeSelectors);
  const { t, i18n } = useTranslation();
  const snapshot = useSnapshot();
  const language = i18n.language;
  const tokens = (count: number) => tokenUsage.formatTokens(count, language);
  const change = tokenUsage.changeFrom(report.previousTotal, report.total);
  const input = report.input + report.cachedRead + report.cachedWrite;
  const someone = t('usage.someoneWhoLeft');
  const notRecorded = t('usage.notRecorded');

  return (
    <div className="flex flex-col gap-4">
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <Stat
          label={t('usage.total')}
          value={tokens(report.total)}
          note={
            change === undefined
              ? t('usage.noPrevious')
              : t(change >= 0 ? 'usage.moreThanBefore' : 'usage.lessThanBefore', {
                  share: tokenUsage.formatShare(Math.abs(change), language),
                  period: t(`usage.previous.${report.period}`),
                })
          }
        />
        <Stat
          label={t('usage.perTask')}
          value={report.delivered.perTask === undefined ? '—' : tokens(report.delivered.perTask)}
          note={t('usage.delivered', { count: report.delivered.count })}
        />
        <Stat
          label={t('usage.cacheHit')}
          value={
            report.cacheHitRate === undefined
              ? '—'
              : tokenUsage.formatShare(report.cacheHitRate, language)
          }
          note={t('usage.cacheHitNote', { tokens: tokens(input) })}
        />
        <Stat
          label={t('usage.resent')}
          value={tokens(report.resent)}
          note={t('usage.resentNote')}
        />
        <Stat
          label={t('usage.compactions')}
          value={tokens(report.compactions)}
          note={t('usage.freed', { count: report.freed, tokens: tokens(report.freed) })}
        />
      </dl>
      <HistoryChart report={report} />
      <div className="grid gap-4 lg:grid-cols-2">
        <BarList
          title={t('usage.tasks')}
          rows={report.tasks.map((task) => ({
            key: task.taskId,
            tokens: task.tokens,
            ...measured(task),
            label: (
              <Link to={`/floors/${task.floorId}/tasks/${task.taskId}`} className="hover:underline">
                {task.title}
              </Link>
            ),
            note: task.unusual ? (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <AlertTriangle className="size-3.5 text-warning" aria-hidden />
                {t('usage.unusual', { tokens: tokens(task.usual ?? 0) })}
              </span>
            ) : undefined,
          }))}
        />
        <div className="flex flex-col gap-4">
          <BarList
            title={t('usage.people')}
            rows={report.people.map((person) => ({
              key: person.staffId,
              tokens: person.tokens,
              ...measured(person),
              label: selectors.personById(snapshot, person.staffId)?.name ?? someone,
            }))}
          />
          <BarList
            title={t('usage.types')}
            rows={report.types.map((type) => ({
              key: type.agentTypeId,
              tokens: type.tokens,
              ...measured(type),
              label: selectors.agentTypeById(snapshot, type.agentTypeId)?.title ?? type.agentTypeId,
            }))}
          />
          <BarList
            title={t('usage.harnesses')}
            rows={report.harnesses.map((each) => ({
              key: each.harnessId ?? '',
              tokens: each.tokens,
              ...measured(each),
              label: each.harnessId
                ? (selectors.harnessById(snapshot, each.harnessId)?.name ?? each.harnessId)
                : notRecorded,
            }))}
          />
          <BarList
            title={t('usage.models')}
            rows={report.models.map((each) => {
              const harness = each.harnessId
                ? (selectors.harnessById(snapshot, each.harnessId)?.name ?? each.harnessId)
                : undefined;
              return {
                key: `${each.harnessId ?? ''}|${each.modelId ?? ''}`,
                tokens: each.tokens,
                ...measured(each),
                label: !harness
                  ? notRecorded
                  : !each.modelId
                    ? t('usage.defaultModel', { harness })
                    : t('usage.modelOn', { model: each.modelName ?? each.modelId, harness }),
              };
            })}
          />
          <BarList
            title={t('usage.sources')}
            rows={report.sources.map((source) => ({
              key: source.kind,
              tokens: source.tokens,
              ...measured(source),
              label: t(`usage.source.${source.kind}`),
            }))}
          />
        </div>
      </div>
    </div>
  );
}

/**
 * Where the office's tokens went over a week, a month, a quarter or a year, on one floor or all of them, against its own
 * history. Far more than usual is pointed out; nothing is ever stopped.
 */
export function UsagePage() {
  const { t } = useTranslation();
  const store = useInjection(OfficeStore);
  const selectors = useInjection(OfficeSelectors);
  const snapshot = useSnapshot();
  const [params, setParams] = useSearchParams();
  const requested = params.get('period');
  const period: UsagePeriod = isPeriod(requested) ? requested : 'week';
  const buckets = BUCKETS_FOR[period];
  const by: UsageBucket = buckets.find((bucket) => bucket === params.get('by')) ?? buckets[0]!;
  const floorId = snapshot.floors.find((floor) => floor.id === params.get('floor'))?.id;
  const harnessId = params.get('harness') || undefined;
  const modelId = params.get('model') || undefined;
  const key = [period, by, floorId, harnessId, modelId].join('|');
  const [answer, setAnswer] = useState<Answer | undefined>(undefined);
  // What the filters offer comes from the last report read, so they stay while a new one loads.
  const [options, setOptions] = useState<UsageFilterOptions>({ harnesses: [], models: [] });
  useEffect(() => {
    let live = true;
    const query: UsageQuery = {
      period,
      by,
      ...(floorId ? { floorId } : {}),
      ...(harnessId ? { harnessId } : {}),
      ...(modelId ? { modelId } : {}),
    };
    void store.usage.usage(query).then(([report]) => {
      if (!live) return;
      setAnswer({
        query: [period, by, floorId, harnessId, modelId].join('|'),
        ...(report ? { report } : {}),
      });
      if (report) setOptions(report.filters);
    });
    return () => {
      live = false;
    };
  }, [store, period, by, floorId, harnessId, modelId]);
  const harnessName = (id: string) => selectors.harnessById(snapshot, id)?.name ?? id;
  const harnessChoices = options.harnesses.includes(harnessId ?? '')
    ? options.harnesses
    : [...options.harnesses, ...(harnessId ? [harnessId] : [])];
  const modelChoices = options.models.filter((each) => !harnessId || each.harnessId === harnessId);
  const modelValue = modelChoices.find(
    (each) => each.harnessId === harnessId && each.modelId === modelId,
  );
  const set = (changes: Record<string, string | undefined>) =>
    setParams((now) => {
      const next = new URLSearchParams(now);
      for (const [name, value] of Object.entries(changes)) {
        if (value) next.set(name, value);
        else next.delete(name);
      }
      return next;
    });
  const current = answer?.query === key ? answer : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <PageHeader
        title={t('usage.title')}
        subtitle={t('usage.subtitle')}
        about={t('usage.about')}
      />
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-2 sm:px-6">
        <Segmented
          type="single"
          aria-label={t('usage.period')}
          value={period}
          onValueChange={(value) => {
            if (isPeriod(value)) set({ period: value, by: undefined });
          }}
        >
          {USAGE_PERIODS.map((each) => (
            <SegmentedItem key={each} value={each}>
              {t(`usage.periods.${each}`)}
            </SegmentedItem>
          ))}
        </Segmented>
        {buckets.length > 1 && (
          <Segmented
            type="single"
            aria-label={t('usage.bucket')}
            value={by}
            onValueChange={(value) => {
              const chosen = buckets.find((bucket) => bucket === value);
              if (chosen) set({ by: chosen });
            }}
          >
            {buckets.map((bucket) => (
              <SegmentedItem key={bucket} value={bucket}>
                {t(`usage.buckets.${bucket}`)}
              </SegmentedItem>
            ))}
          </Segmented>
        )}
        <NativeSelect
          aria-label={t('usage.floor')}
          className="h-8 w-auto"
          value={floorId ?? ''}
          onChange={(event) => set({ floor: event.target.value })}
        >
          <option value="">{t('usage.allFloors')}</option>
          {snapshot.floors.map((floor) => (
            <option key={floor.id} value={floor.id}>
              {floor.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label={t('usage.harness')}
          className="h-8 w-auto"
          value={harnessId ?? ''}
          onChange={(event) => set({ harness: event.target.value, model: undefined })}
        >
          <option value="">{t('usage.allHarnesses')}</option>
          {harnessChoices.map((each) => (
            <option key={each} value={each}>
              {harnessName(each)}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label={t('usage.model')}
          className="h-8 w-auto"
          value={modelValue ? `${modelValue.harnessId}|${modelValue.modelId}` : ''}
          onChange={(event) => {
            const [chosenHarness, chosenModel] = event.target.value.split('|');
            set({ harness: chosenHarness || harnessId, model: chosenModel });
          }}
        >
          <option value="">{t('usage.allModels')}</option>
          {modelChoices.map((each) => (
            <option
              key={`${each.harnessId}|${each.modelId}`}
              value={`${each.harnessId}|${each.modelId}`}
            >
              {t('usage.modelOn', {
                model: each.modelName ?? each.modelId,
                harness: harnessName(each.harnessId),
              })}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-4 p-4 sm:p-6">
        {!current ? (
          <p className="text-sm text-muted-foreground">{t('files.loading')}</p>
        ) : !current.report ? (
          <p className="text-sm text-muted-foreground">{t('usage.failed')}</p>
        ) : current.report.total === 0 && current.report.average === 0 ? (
          <p className="text-sm text-muted-foreground">{t('usage.empty')}</p>
        ) : (
          <Report report={current.report} />
        )}
      </div>
    </div>
  );
}
