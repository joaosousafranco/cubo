import { createElement, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { LazySource } from './LazySource';
import { PartBoundary } from './PartBoundary';
import { Button } from './primitives/button';

function Failed({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
      <span>{t('part.failed')}</span>
      <Button size="sm" variant="outline" onClick={onRetry}>
        {t('part.retry')}
      </Button>
    </div>
  );
}

function Loading() {
  const { t } = useTranslation();
  return <p className="text-sm text-muted-foreground">{t('part.loading')}</p>;
}

/**
 * A part of the console whose code loads when it is first shown, with a line while it does. One that does not load says so
 * in its own place, with a retry, and the rest of the console carries on.
 */
export function LazyPart<Props extends object>({
  source,
  props,
}: {
  source: LazySource<Props>;
  props: Props;
}) {
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    source.renew();
    setAttempt((each) => each + 1);
  };
  return (
    <PartBoundary key={attempt} fallback={<Failed onRetry={retry} />}>
      <Suspense fallback={<Loading />}>{createElement(source.component, props)}</Suspense>
    </PartBoundary>
  );
}
