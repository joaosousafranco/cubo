import type { UsageReportView } from '@cubo/contract/contract/Usage';
import { useInjection } from '@jsfsi-core/ts-react';
import { Table2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TokenUsage } from '../../../domain/models/TokenUsage';
import { Button } from '../../components/primitives/button';
import { Tooltip } from '../../components/primitives/tooltip';

/**
 * The period's tokens bucket by bucket, against what a bucket usually takes. One series in the theme's primary colour, so
 * the title names it and no legend is needed; each bar has its tooltip, and the same numbers read as a table.
 */
export function HistoryChart({ report }: { report: UsageReportView }) {
  const tokenUsage = useInjection(TokenUsage);
  const { t, i18n } = useTranslation();
  const [asTable, setAsTable] = useState(false);
  const language = i18n.language;
  const top = Math.max(1, report.average, ...report.history.map((bucket) => bucket.tokens));
  const share = (tokens: number) => `${(tokens / top) * 100}%`;
  const labelOf = (start: string) => tokenUsage.bucketLabel(start, report.by, language);
  const describe = (bucket: UsageReportView['history'][number]) =>
    bucket.cacheHitRate === undefined
      ? t('usage.bar', {
          when: labelOf(bucket.start),
          tokens: tokenUsage.formatTokens(bucket.tokens, language),
        })
      : t('usage.barCached', {
          when: labelOf(bucket.start),
          tokens: tokenUsage.formatTokens(bucket.tokens, language),
          share: tokenUsage.formatShare(bucket.cacheHitRate, language),
        });
  const ticks = [
    report.history[0],
    report.history[Math.floor(report.history.length / 2)],
    report.history.at(-1),
  ];

  return (
    <section
      aria-labelledby="usage-history"
      className="flex flex-col gap-3 rounded-lg border bg-card p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="usage-history" className="text-sm font-semibold">
          {t(`usage.historyBy.${report.by}`)}
        </h2>
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={asTable}
          onClick={() => setAsTable((now) => !now)}
        >
          <Table2 />
          {asTable ? t('usage.asChart') : t('usage.asTable')}
        </Button>
      </div>
      {asTable ? (
        <table className="w-full text-sm">
          <caption className="sr-only">{t(`usage.historyBy.${report.by}`)}</caption>
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-1 font-medium">{t('usage.bucketStart')}</th>
              <th className="py-1 text-right font-medium">{t('usage.tokens')}</th>
              <th className="py-1 text-right font-medium">{t('usage.cacheColumn')}</th>
            </tr>
          </thead>
          <tbody className="divide-y tabular-nums">
            {report.history.map((bucket) => (
              <tr key={bucket.start}>
                <td className="py-1">{labelOf(bucket.start)}</td>
                <td className="py-1 text-right">
                  {tokenUsage.formatTokens(bucket.tokens, language)}
                </td>
                <td className="py-1 text-right">
                  {bucket.cacheHitRate === undefined
                    ? '—'
                    : tokenUsage.formatShare(bucket.cacheHitRate, language)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="flex flex-col gap-1">
          <div className="relative h-40 border-b border-border">
            <span className="absolute -top-1 left-0 text-[11px] text-muted-foreground tabular-nums">
              {tokenUsage.formatTokens(top, language)}
            </span>
            <ol
              aria-label={t(`usage.historyBy.${report.by}`)}
              className="absolute inset-0 flex items-end gap-0.5 pl-10"
            >
              {report.history.map((bucket) => (
                <li
                  key={bucket.start}
                  className="flex h-full min-w-0 flex-1 items-end justify-center"
                >
                  <Tooltip content={describe(bucket)}>
                    <button
                      type="button"
                      aria-label={describe(bucket)}
                      className="group flex h-full w-full max-w-6 items-end outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span
                        className="block w-full rounded-t-[4px] bg-primary transition-opacity group-hover:opacity-80"
                        style={{ height: share(bucket.tokens) }}
                      />
                    </button>
                  </Tooltip>
                </li>
              ))}
            </ol>
            {report.average > 0 && (
              <div
                className="pointer-events-none absolute right-0 left-10 border-t border-dashed border-foreground/50"
                style={{ bottom: share(report.average) }}
              >
                <span className="absolute top-0.5 left-1 rounded bg-card/90 px-1 text-[11px] text-muted-foreground tabular-nums">
                  {t('usage.average', {
                    tokens: tokenUsage.formatTokens(report.average, language),
                  })}
                </span>
              </div>
            )}
          </div>
          <div
            className="flex justify-between pl-10 text-[11px] text-muted-foreground tabular-nums"
            aria-hidden
          >
            {ticks.map((bucket, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the three ticks are first, middle and last
              <span key={index}>{bucket ? labelOf(bucket.start) : ''}</span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
