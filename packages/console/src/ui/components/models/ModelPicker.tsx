import type { HarnessView } from '@cubo/contract/contract/OfficeSnapshot';
import { MODEL_TIERS } from '@cubo/contract/kernel/Models';
import { ModelTiers } from '@cubo/contract/kernel/ModelTiers';
import { useInjection } from '@jsfsi-core/ts-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModelChoices } from '../../../domain/models/ModelChoices';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { Button } from '../primitives/button';
import { Input } from '../primitives/input';
import { NativeSelect } from '../primitives/select';

const OTHER = '__other';

type ModelPickerProps = {
  readonly id: string;
  /** A tier, a model's id, or empty for the default. */
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly harness: HarnessView | undefined;
  readonly defaultLabel: string;
};

/**
 * A model by tier or by name: the tiers the harness maps, the models its catalog lists, or another model typed in when
 * the catalog does not list it (or did not load). A named model that left the catalog says so. A harness with no list
 * yet is probed to list its models only when the reader asks: opening a dialog never starts an agent.
 */
export function ModelPicker({ id, value, onChange, harness, defaultLabel }: ModelPickerProps) {
  const modelTiers = useInjection(ModelTiers);
  const modelChoices = useInjection(ModelChoices);
  const { t } = useTranslation();
  const { run: command } = useInjection(OfficeStore);
  const catalog = harness?.probe?.models;
  const models = catalog ?? [];
  const listed =
    value === '' ||
    modelTiers.tierOf(value) !== undefined ||
    models.some((model) => model.id === value);
  const [other, setOther] = useState(!listed);
  const [seenCatalog, setSeenCatalog] = useState(catalog);
  const [listing, setListing] = useState(false);
  const [listingFailed, setListingFailed] = useState(false);
  if (seenCatalog !== catalog) {
    setSeenCatalog(catalog);
    if (listed && value !== '') setOther(false);
  }
  const noModels = harness !== undefined && models.length === 0;
  const listModels = async (harnessId: string) => {
    setListing(true);
    const [, failure] = await command('harnesses.probe', { harnessId });
    setListing(false);
    setListingFailed(failure !== undefined);
  };
  const tierName = (tier: (typeof MODEL_TIERS)[number]) => t(`models.tier.${tier}`);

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
        <optgroup label={t('models.tiers')}>
          {MODEL_TIERS.map((tier) => (
            <option key={tier} value={modelTiers.tierChoice(tier)}>
              {modelChoices.modelName(modelTiers.tierChoice(tier), harness, tierName)}
            </option>
          ))}
        </optgroup>
        {models.length > 0 && (
          <optgroup label={t('models.catalog')}>
            {models.map((model) => (
              <option key={model.id} value={model.id}>
                {model.name}
              </option>
            ))}
          </optgroup>
        )}
        <option value={OTHER}>{t('models.other')}</option>
      </NativeSelect>
      {other && (
        <Input
          aria-label={t('models.modelId')}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="font-mono text-xs"
          spellCheck={false}
          autoComplete="off"
        />
      )}
      {harness && noModels && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          disabled={listing}
          onClick={() => void listModels(harness.id)}
        >
          {listing ? t('models.listingModels') : t('models.listModels')}
        </Button>
      )}
      {noModels && !listing && (listingFailed || harness?.probe !== undefined) && (
        <p role="alert" className="text-xs text-destructive">
          {t('models.noModelsOffered')}
        </p>
      )}
      {modelChoices.isModelMissing(value, harness) && (
        <p role="alert" className="text-xs text-destructive">
          {t('models.notInCatalog', { model: value })}
        </p>
      )}
    </div>
  );
}
