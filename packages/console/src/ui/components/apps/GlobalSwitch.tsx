import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { Switch } from '../primitives/switch';

/** Whether the app is global, on every floor, or only on the floor it is made on. */
export function GlobalSwitch({
  checked,
  hint,
  disabled,
  onChange,
}: {
  checked: boolean;
  hint: string;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div className="flex items-start gap-3">
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
        className="mt-0.5"
      />
      <div className="flex min-w-0 flex-col">
        <label htmlFor={id} className="text-sm font-medium">
          {t('apps.global')}
        </label>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </div>
    </div>
  );
}
