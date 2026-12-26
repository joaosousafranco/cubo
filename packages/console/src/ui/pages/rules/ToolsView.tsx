import { useInjection } from '@jsfsi-core/ts-react';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { Button } from '../../components/primitives/button';
import { ToolRow } from './ToolRow';

/**
 * The tools the office knows and which of them this computer has, the same on every floor because tools belong to the
 * machine. Checking again looks for them anew, for a tool the person installed since the last look.
 */
export function ToolsView() {
  const { t, i18n } = useTranslation();
  const { tools } = useSnapshot();
  const { run } = useInjection(OfficeStore);
  const [checking, setChecking] = useState(false);

  const check = async () => {
    setChecking(true);
    await run('tools.check', {});
    setChecking(false);
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{t('tools.hint')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-xs text-muted-foreground">
          {tools.checkedAt
            ? t('tools.checkedAt', {
                at: new Date(tools.checkedAt).toLocaleDateString(i18n.language, {
                  dateStyle: 'medium',
                }),
              })
            : t('tools.notChecked')}
        </p>
        <Button size="sm" variant="outline" disabled={checking} onClick={() => void check()}>
          <RefreshCw aria-hidden className={checking ? 'animate-spin' : undefined} />
          {checking ? t('tools.checking') : t('tools.checkAgain')}
        </Button>
      </div>
      {tools.tools.length > 0 && (
        <ul aria-label={t('tools.list')} className="flex flex-col gap-2">
          {tools.tools.map((tool) => (
            <ToolRow key={tool.name} tool={tool} />
          ))}
        </ul>
      )}
    </div>
  );
}
