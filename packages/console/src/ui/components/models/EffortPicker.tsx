import type { HarnessView } from '@cubo/contract/contract/OfficeSnapshot';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Input } from '../primitives/input';
import { NativeSelect } from '../primitives/select';

const OTHER = '__other';

type EffortPickerProps = {
  readonly id: string;
  /** An effort level's id, or empty for the default. */
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly harness: HarnessView | undefined;
  readonly defaultLabel: string;
};

/**
 * How hard an agent thinks: the effort levels the harness offers for its default model, or another level typed in when it
 * lists none (or was not probed).
 */
export function EffortPicker({ id, value, onChange, harness, defaultLabel }: EffortPickerProps) {
  const { t } = useTranslation();
  const efforts = harness?.probe?.efforts ?? [];
  const listed = value === '' || efforts.some((effort) => effort.id === value);
  const [other, setOther] = useState(!listed);

  return (
    <div className="flex flex-col gap-2">
      <NativeSelect
        id={id}
        value={other ? OTHER : value}
        onChange={(event) => {
          const next = event.target.value;
          setOther(next === OTHER);
          onChange(next === OTHER ? '' : next);
        }}
      >
        <option value="">{defaultLabel}</option>
        {efforts.map((effort) => (
          <option key={effort.id} value={effort.id}>
            {effort.name}
          </option>
        ))}
        <option value={OTHER}>{t('efforts.other')}</option>
      </NativeSelect>
      {other && (
        <Input
          aria-label={t('efforts.effortId')}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="font-mono text-xs"
          spellCheck={false}
          autoComplete="off"
        />
      )}
    </div>
  );
}
