import { useTranslation } from 'react-i18next';
import { cacheHitRate } from '#shared/kernel/Tokens';
import { agoLabel, contextFreed, type PersonContext } from '../../domain/models/PersonContext';
import { formatShare, formatTokens } from '../../domain/models/Usage';

const BAR_TINTS = { normal: 'bg-primary', warning: 'bg-warning', danger: 'bg-destructive' } as const;

/** How full a person's context is, with a small bar, how often the office compacted it, and the cache share. */
export function ContextSummary({ context }: { context: PersonContext }) {
  const { t, i18n } = useTranslation();
  const tokens = (count: number) => formatTokens(count, i18n.language);
  const last = context.compactions.at(-1);
  const share = cacheHitRate(context.cache);
  return (
    <div className="flex flex-col gap-1 text-xs text-muted-foreground tabular-nums">
      <div
        role="progressbar"
        aria-label={t('card.context.label')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={context.fill}
        className="h-1 overflow-hidden rounded-full bg-muted"
      >
        <div className={`h-full ${BAR_TINTS[context.tone]}`} style={{ width: `${context.fill}%` }} />
      </div>
      <p>{t('card.context.size', { used: tokens(context.usage.used), size: tokens(context.usage.size) })}</p>
      <p>
        {last
          ? [
              t('card.context.compacted', { count: context.compactions.length }),
              t('card.context.last', { ago: agoLabel(Date.now() - Date.parse(last.at), i18n.language) }),
              t('card.context.freed', { tokens: tokens(contextFreed(context.compactions)) }),
            ].join(' · ')
          : t('card.context.notCompacted')}
      </p>
      {share !== undefined && <p>{t('card.context.cache', { share: formatShare(share, i18n.language) })}</p>}
    </div>
  );
}
