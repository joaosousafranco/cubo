import { MAX_EVENT_FIELDS } from '@cubo/contract/kernel/EventSources';
import { useTranslation } from 'react-i18next';

/**
 * The data fields of an event that reach the agent: a checkbox for each top-level field the source's last event held, and
 * for each one already picked that it did not. Nothing is picked by default, and only what is picked reaches the agent.
 */
export function EventFields({
  known,
  picked,
  onChange,
}: {
  known: readonly string[];
  picked: readonly string[] | undefined;
  onChange: (fields: readonly string[] | undefined) => void;
}) {
  const { t } = useTranslation();
  const chosen = picked ?? [];
  const names = [...new Set([...known, ...chosen])];
  const full = chosen.length >= MAX_EVENT_FIELDS;
  const toggle = (name: string, on: boolean) => {
    const next = on ? [...chosen, name] : chosen.filter((other) => other !== name);
    onChange(next.length > 0 ? next : undefined);
  };

  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="text-sm font-medium">{t('automations.fields')}</legend>
      <p className="text-xs text-muted-foreground">{t('automations.fieldsHint')}</p>
      {known.length === 0 && (
        <p className="text-xs text-muted-foreground">{t('automations.fieldsNone')}</p>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
        {names.map((name) => {
          const on = chosen.includes(name);
          return (
            <label key={name} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={on}
                disabled={!on && full}
                onChange={(event) => toggle(name, event.target.checked)}
              />
              <span className="break-all">{name}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
