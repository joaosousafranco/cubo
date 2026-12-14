import { useTranslation } from 'react-i18next';

import { RUN_MODES, type RunMode } from '#shared/kernel/RunMode';

import { NativeSelect } from '../components/primitives/select';

const isRunMode = (value: string): value is RunMode => RUN_MODES.some((mode) => mode === value);

export function RunModeSelect({
  value,
  onChange,
  id,
  className,
}: {
  value: RunMode;
  onChange: (mode: RunMode) => void;
  id?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <NativeSelect
      id={id}
      aria-label={t('runMode.label')}
      value={value}
      className={className}
      onChange={(event) => {
        if (isRunMode(event.target.value)) onChange(event.target.value);
      }}
    >
      {RUN_MODES.map((mode) => (
        <option key={mode} value={mode} title={t(`runMode.${mode}Hint`)}>
          {t(`runMode.${mode}`)}
        </option>
      ))}
    </NativeSelect>
  );
}
