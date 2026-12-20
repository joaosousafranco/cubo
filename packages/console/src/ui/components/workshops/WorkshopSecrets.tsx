import type { WorkshopSecretField } from '@cubo/contract/kernel/Workshops';
import { CONNECTION_SIGN_IN_FIELD } from '@cubo/contract/kernel/Workshops';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { Input } from '../primitives/input';
import { Label } from '../primitives/label';
import { cn } from '../primitives/utils';

/**
 * The values a workshop's draft needs typed when it is saved (a connection's sign-in, a harness's environment): typed
 * here and sent with the save, never shown to the agent. A field whose value is kept may stay blank; a field `required`
 * says must be typed before the draft can be saved.
 */
export function WorkshopSecrets({
  fields,
  values,
  required,
  onChange,
}: {
  fields: readonly WorkshopSecretField[];
  values: Readonly<Record<string, string>>;
  required: (field: WorkshopSecretField) => boolean;
  onChange: (name: string, value: string) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <fieldset className="flex flex-col gap-2 rounded-md border p-3">
      <legend className="px-1 text-xs text-muted-foreground">{t('workshops.secrets.title')}</legend>
      {fields.map((field, index) => (
        <div key={field.name} className="flex flex-col gap-1">
          <Label
            htmlFor={`${id}-${index}`}
            className={cn('text-xs', field.name !== CONNECTION_SIGN_IN_FIELD && 'font-mono')}
          >
            {field.name === CONNECTION_SIGN_IN_FIELD ? t('workshops.secrets.signIn') : field.name}
          </Label>
          <Input
            id={`${id}-${index}`}
            type="password"
            autoComplete="off"
            required={required(field)}
            value={values[field.name] ?? ''}
            placeholder={field.kept ? t('workshops.secrets.keep') : undefined}
            onChange={(event) => onChange(field.name, event.target.value)}
          />
        </div>
      ))}
    </fieldset>
  );
}
