import {
  CAPABILITY_DESCRIPTION_MAX,
  CAPABILITY_NAME_MAX,
  type SpecCapabilityView,
} from '@cubo/contract/kernel/Spec';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/primitives/button';
import { Input } from '../../components/primitives/input';
import { Label } from '../../components/primitives/label';
import { Textarea } from '../../components/primitives/textarea';
import { SpecFailure } from './SpecFailure';

/** Writes a capability, or changes one: its name and what it does; a refusal shows under it and the form stays open. */
export function SpecCapabilityForm({
  capability,
  label,
  failure,
  onSave,
  onDone,
}: {
  capability?: SpecCapabilityView;
  label: string;
  failure: string | undefined;
  onSave: (input: { name: string; description: string }) => Promise<boolean>;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(capability?.name ?? '');
  const [description, setDescription] = useState(capability?.description ?? '');
  const [saving, setSaving] = useState(false);
  const id = capability?.id ?? 'new';

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    const saved = await onSave({ name: name.trim(), description: description.trim() });
    if (saved) onDone();
    else setSaving(false);
  };

  return (
    <form
      onSubmit={save}
      aria-label={label}
      className="flex flex-col gap-3 rounded-lg border bg-card p-4"
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`capability-name-${id}`}>{t('spec.name')}</Label>
        <Input
          id={`capability-name-${id}`}
          value={name}
          maxLength={CAPABILITY_NAME_MAX}
          placeholder={t('spec.namePlaceholder')}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`capability-description-${id}`}>{t('spec.description')}</Label>
        <Textarea
          id={`capability-description-${id}`}
          value={description}
          maxLength={CAPABILITY_DESCRIPTION_MAX}
          placeholder={t('spec.descriptionPlaceholder')}
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>
      <SpecFailure message={failure} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          {t('dialogs.cancel')}
        </Button>
        <Button type="submit" disabled={saving || !name.trim()}>
          {t('dialogs.save')}
        </Button>
      </div>
    </form>
  );
}
