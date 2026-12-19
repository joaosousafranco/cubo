import {
  MAX_SCENARIOS,
  REQUIREMENT_STATEMENT_MAX,
  REQUIREMENT_TITLE_MAX,
  SCENARIO_PART_MAX,
  type SpecRequirement,
} from '@cubo/contract/kernel/Spec';
import { Plus, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '../../components/IconButton';
import { Button } from '../../components/primitives/button';
import { Input } from '../../components/primitives/input';
import { Label } from '../../components/primitives/label';
import { Textarea } from '../../components/primitives/textarea';
import { SpecFailure } from './SpecFailure';

/** A scenario as sent: one with an id keeps it, one without gets a new id. */
export type ScenarioInput = { id?: string; when: string; then: string };

export type RequirementInput = { title: string; statement: string; scenarios: ScenarioInput[] };

/** A scenario row being written; `key` names the row on the page, `id` the scenario it keeps, when it has one. */
type Row = { key: string; id?: string; when: string; then: string };

const blankRow = (): Row => ({ key: crypto.randomUUID(), when: '', then: '' });

const scenariosOf = (rows: readonly Row[]): ScenarioInput[] =>
  rows
    .map((row) => ({ id: row.id, when: row.when.trim(), then: row.then.trim() }))
    .filter((row) => row.when || row.then)
    .map(({ id, when, then }) => (id === undefined ? { when, then } : { id, when, then }));

/**
 * Writes a requirement, or changes one: its title, what must be true and its when/then scenarios, rows added and removed
 * in place; a refusal shows under it and the form stays open.
 */
export function SpecRequirementForm({
  requirement,
  label,
  failure,
  onSave,
  onDone,
}: {
  requirement?: SpecRequirement;
  label: string;
  failure: string | undefined;
  onSave: (input: RequirementInput) => Promise<boolean>;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(requirement?.title ?? '');
  const [statement, setStatement] = useState(requirement?.statement ?? '');
  const [rows, setRows] = useState<Row[]>(
    requirement?.scenarios.map((scenario) => ({ key: scenario.id, ...scenario })) ?? [blankRow()],
  );
  const [saving, setSaving] = useState(false);
  const id = requirement?.id ?? 'new';

  const change = (key: string, part: 'when' | 'then', value: string) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, [part]: value } : row)));

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    const saved = await onSave({
      title: title.trim(),
      statement: statement.trim(),
      scenarios: scenariosOf(rows),
    });
    if (saved) onDone();
    else setSaving(false);
  };

  return (
    <form
      onSubmit={save}
      aria-label={label}
      className="flex flex-col gap-3 rounded-lg border bg-background p-3"
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`requirement-title-${id}`}>{t('spec.title')}</Label>
        <Input
          id={`requirement-title-${id}`}
          value={title}
          maxLength={REQUIREMENT_TITLE_MAX}
          placeholder={t('spec.titlePlaceholder')}
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`requirement-statement-${id}`}>{t('spec.statement')}</Label>
        <Textarea
          id={`requirement-statement-${id}`}
          value={statement}
          maxLength={REQUIREMENT_STATEMENT_MAX}
          placeholder={t('spec.statementPlaceholder')}
          onChange={(event) => setStatement(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">{t('spec.scenarios')}</span>
        {rows.map((row, index) => {
          const n = index + 1;
          return (
            <fieldset
              key={row.key}
              aria-label={t('spec.scenario', { n })}
              className="flex items-start gap-2 rounded-md border p-2"
            >
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <Label htmlFor={`scenario-when-${id}-${row.key}`}>{t('spec.whenLabel')}</Label>
                  <Input
                    id={`scenario-when-${id}-${row.key}`}
                    value={row.when}
                    maxLength={SCENARIO_PART_MAX}
                    placeholder={t('spec.whenPlaceholder')}
                    onChange={(event) => change(row.key, 'when', event.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor={`scenario-then-${id}-${row.key}`}>{t('spec.thenLabel')}</Label>
                  <Input
                    id={`scenario-then-${id}-${row.key}`}
                    value={row.then}
                    maxLength={SCENARIO_PART_MAX}
                    placeholder={t('spec.thenPlaceholder')}
                    onChange={(event) => change(row.key, 'then', event.target.value)}
                  />
                </div>
              </div>
              <IconButton
                type="button"
                label={t('spec.removeScenario', { n })}
                onClick={() => setRows((current) => current.filter((each) => each.key !== row.key))}
              >
                <X aria-hidden />
              </IconButton>
            </fieldset>
          );
        })}
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="self-start"
          disabled={rows.length >= MAX_SCENARIOS}
          onClick={() => setRows((current) => [...current, blankRow()])}
        >
          <Plus aria-hidden />
          {t('spec.addScenario')}
        </Button>
      </div>
      <SpecFailure message={failure} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          {t('dialogs.cancel')}
        </Button>
        <Button type="submit" disabled={saving || !title.trim() || !statement.trim()}>
          {t('dialogs.save')}
        </Button>
      </div>
    </form>
  );
}
