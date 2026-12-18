import type { HarnessView } from '@cubo/contract/contract/OfficeSnapshot';
import { MODEL_TIERS, type TierMap } from '@cubo/contract/kernel/Models';
import { useTranslation } from 'react-i18next';

import { Input } from '../primitives/input';

/** The model each tier runs on a harness, typed or picked from the models its probe listed. */
export function TierMapFields({
  harness,
  value,
  onChange,
}: {
  harness: HarnessView;
  value: TierMap;
  onChange: (value: TierMap) => void;
}) {
  const { t } = useTranslation();
  const listId = `tier-models-${harness.id}`;
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-medium">{t('models.tierMap')}</legend>
      <p className="text-xs text-muted-foreground">{t('models.tierMapHint')}</p>
      <datalist id={listId}>
        {harness.probe?.models.map((model) => (
          <option key={model.id} value={model.id}>
            {model.name}
          </option>
        ))}
      </datalist>
      <div className="grid grid-cols-3 gap-3">
        {MODEL_TIERS.map((tier) => (
          <label key={tier} className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">{t(`models.tier.${tier}`)}</span>
            <Input
              list={listId}
              aria-label={t(`models.tier.${tier}`)}
              value={value[tier] ?? ''}
              onChange={(event) => onChange({ ...value, [tier]: event.target.value })}
              className="h-8 font-mono text-xs"
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
