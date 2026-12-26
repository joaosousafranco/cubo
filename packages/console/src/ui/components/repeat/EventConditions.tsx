import {
  EVENT_CONDITION_OPS,
  type EventCondition,
  MAX_EVENT_CONDITION_VALUE,
  MAX_EVENT_CONDITIONS,
} from '@cubo/contract/kernel/EventSources';
import { Plus, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../primitives/button';
import { Input } from '../primitives/input';
import { NativeSelect } from '../primitives/select';

const EMPTY: EventCondition = { field: '', op: 'equals', value: '' };

/** Whether every condition names a field and a value: the office keeps no half-written one. */
export const conditionsComplete = (conditions: readonly EventCondition[]): boolean =>
  conditions.every((condition) => condition.field.trim() !== '' && condition.value !== '');

/**
 * The conditions an event's data must meet to start a round: up to five rows of a top-level field, "equals" or "contains",
 * and a text. All must hold; case counts. There is nothing more to write than that.
 */
export function EventConditions({
  conditions,
  onChange,
}: {
  conditions: readonly EventCondition[];
  onChange: (conditions: readonly EventCondition[]) => void;
}) {
  const { t } = useTranslation();
  const change = (index: number, changes: Partial<EventCondition>) =>
    onChange(
      conditions.map((condition, at) => (at === index ? { ...condition, ...changes } : condition)),
    );

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium">{t('automations.conditions')}</p>
      <p className="text-xs text-muted-foreground">{t('automations.conditionsHint')}</p>
      {conditions.map((condition, index) => {
        const n = index + 1;
        return (
          // Rows have no identity of their own: they are told apart by their place.
          // biome-ignore lint/suspicious/noArrayIndexKey: a row is its place in the list
          <div key={index} className="flex flex-wrap items-center gap-2">
            <Input
              aria-label={t('automations.conditionField', { n })}
              className="w-40"
              placeholder={t('automations.conditionFieldPlaceholder')}
              value={condition.field}
              onChange={(event) => change(index, { field: event.target.value })}
            />
            <NativeSelect
              aria-label={t('automations.conditionOp', { n })}
              className="w-32"
              value={condition.op}
              onChange={(event) =>
                change(index, {
                  op: EVENT_CONDITION_OPS.find((op) => op === event.target.value) ?? 'equals',
                })
              }
            >
              {EVENT_CONDITION_OPS.map((op) => (
                <option key={op} value={op}>
                  {t(
                    op === 'equals'
                      ? 'automations.condition.equals'
                      : 'automations.condition.contains',
                  )}
                </option>
              ))}
            </NativeSelect>
            <Input
              aria-label={t('automations.conditionValue', { n })}
              className="w-44"
              maxLength={MAX_EVENT_CONDITION_VALUE}
              value={condition.value}
              onChange={(event) => change(index, { value: event.target.value })}
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={t('automations.conditionRemove', { n })}
              onClick={() => onChange(conditions.filter((_, at) => at !== index))}
            >
              <X aria-hidden="true" className="size-4" />
            </Button>
          </div>
        );
      })}
      <div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={conditions.length >= MAX_EVENT_CONDITIONS}
          onClick={() => onChange([...conditions, EMPTY])}
        >
          <Plus aria-hidden="true" className="size-4" />
          {t('automations.conditionAdd')}
        </Button>
      </div>
    </div>
  );
}
