import { useTranslation } from 'react-i18next';

import { Switch } from './primitives/switch';

/**
 * Whether a task finishes on its own: once its person is done, asks nothing and the checks pass, the office accepts the
 * work (merging its branch, on a git floor) without asking the user.
 */
export function FinishSwitch({
  id,
  checked,
  onCheckedChange,
}: {
  readonly id: string;
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
        <label htmlFor={id} className="text-sm font-medium">
          {t('finish.label')}
        </label>
      </div>
      <p className="text-xs text-pretty text-muted-foreground">{t('finish.hint')}</p>
    </div>
  );
}
