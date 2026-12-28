import { useTranslation } from 'react-i18next';

import { Button } from '../primitives/button';
import type { OpenApp } from './useOpenApp';

/**
 * Says the app on screen has a newer version, and loads it when asked. It is laid over the app's description, where it
 * moves nothing and covers no Run button: a click meant for one must not load another in its place. Its button leaves
 * with it, so whoever shows it takes the focus once the version is loaded.
 */
export function UpdatedNote({ open, onLoaded }: { open: OpenApp; onLoaded?: () => void }) {
  const { t } = useTranslation();
  if (!open.updated) return null;
  return (
    <div
      role="status"
      className="absolute inset-x-0 top-0 z-10 flex h-10 items-center gap-2 rounded-md border bg-background px-3 text-sm shadow-md"
    >
      <p className="min-w-0 flex-1 truncate">{t('apps.updated')}</p>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          open.load();
          onLoaded?.();
        }}
      >
        {t('apps.loadUpdate')}
      </Button>
    </div>
  );
}
