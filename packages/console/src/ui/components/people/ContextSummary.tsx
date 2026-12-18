import { Tokens } from '@cubo/contract/kernel/Tokens';
import { useInjection } from '@jsfsi-core/ts-react';
import { useTranslation } from 'react-i18next';
import type { PersonContext } from '../../../domain/models/PersonContext.types';
import { PersonContexts } from '../../../domain/models/PersonContexts';
import { TokenUsage } from '../../../domain/models/TokenUsage';

const BAR_TINTS = {
  normal: 'bg-primary',
  warning: 'bg-warning',
  danger: 'bg-destructive',
} as const;

/** How full a person's context is, with a small bar, how often the office compacted it, and the cache share. */
export function ContextSummary({ context }: { context: PersonContext }) {
  const promptCache = useInjection(Tokens);
  const tokenUsage = useInjection(TokenUsage);
  const personContexts = useInjection(PersonContexts);
  const { t, i18n } = useTranslation();
  const tokens = (count: number) => tokenUsage.formatTokens(count, i18n.language);
  const last = context.compactions.at(-1);
  const share = promptCache.cacheHitRate(context.cache);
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
        <div
          className={`h-full ${BAR_TINTS[context.tone]}`}
          style={{ width: `${context.fill}%` }}
        />
      </div>
      <p>
        {t('card.context.size', {
          used: tokens(context.usage.used),
          size: tokens(context.usage.size),
        })}
      </p>
      <p>
        {last
          ? [
              t('card.context.compacted', { count: context.compactions.length }),
              t('card.context.last', {
                ago: personContexts.agoLabel(Date.now() - Date.parse(last.at), i18n.language),
              }),
              t('card.context.freed', {
                tokens: tokens(personContexts.contextFreed(context.compactions)),
              }),
            ].join(' · ')
          : t('card.context.notCompacted')}
      </p>
      {share !== undefined && (
        <p>{t('card.context.cache', { share: tokenUsage.formatShare(share, i18n.language) })}</p>
      )}
    </div>
  );
}
