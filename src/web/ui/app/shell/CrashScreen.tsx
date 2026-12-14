import { RotateCw, TriangleAlert } from 'lucide-react';
import { Component, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '../../components/primitives/button';
import { CenteredMessage } from './AppShell';

/** What the crash screen says broke, and the way back: reloading the page, which keeps the office as it is. */
export function CrashScreen({ error, reload }: { error: Error; reload: () => void }) {
  const { t } = useTranslation();
  return (
    <CenteredMessage>
      <div role="alert" className="flex max-w-lg flex-col items-center gap-3">
        <TriangleAlert className="size-8 text-destructive" aria-hidden />
        <h1 className="text-lg font-semibold text-foreground">{t('crash.title')}</h1>
        <p>{t('crash.hint')}</p>
        <pre className="max-h-40 w-full overflow-auto rounded-md bg-muted p-3 text-left text-xs whitespace-pre-wrap">
          {error.message || error.name}
        </pre>
        <Button onClick={reload}>
          <RotateCw />
          {t('crash.reload')}
        </Button>
      </div>
    </CenteredMessage>
  );
}

type Props = { readonly children: ReactNode; readonly reload: () => void };

/**
 * Catches what breaks while the page draws and shows the crash screen in its place. The agents keep working: they run in
 * the office's server, not in the page.
 */
export class CrashBoundary extends Component<Props, { error?: Error }> {
  override state: { error?: Error } = {};

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    return <CrashScreen error={error} reload={this.props.reload} />;
  }
}
