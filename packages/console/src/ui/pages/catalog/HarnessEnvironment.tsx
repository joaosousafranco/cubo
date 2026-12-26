import type { HarnessView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { Plus, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';

import { IconButton } from '../../components/IconButton';
import { Button } from '../../components/primitives/button';
import { Input } from '../../components/primitives/input';

/** A variable as the person edits it, with a key of its own so rows can be added and removed in place. */
type Row = { readonly key: number; readonly name: string; readonly value: string };

/** What the server takes as a variable name. */
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** Names whose values are secrets, shown masked while they are edited. */
const SECRET = /KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL/i;

type Problem =
  { readonly kind: 'invalid' | 'duplicate'; readonly name: string } | { readonly kind: 'unnamed' };

/** What keeps the rows from being saved: a value with no name, a name the server refuses, or a name set twice. */
function problemOf(rows: readonly Row[]): Problem | undefined {
  const named = rows.filter((row) => row.name.trim() || row.value);
  if (named.some((row) => !row.name.trim())) return { kind: 'unnamed' };
  const names = named.map((row) => row.name.trim());
  const invalid = names.find((name) => !ENV_NAME.test(name));
  if (invalid !== undefined) return { kind: 'invalid', name: invalid };
  const duplicate = names.find((name, index) => names.indexOf(name) !== index);
  return duplicate === undefined ? undefined : { kind: 'duplicate', name: duplicate };
}

/** The variables as the server takes them: rows with neither a name nor a value are left out. */
const envOf = (rows: readonly Row[]) =>
  Object.fromEntries(
    rows.filter((row) => row.name.trim()).map((row) => [row.name.trim(), row.value]),
  );

/**
 * The variables a harness's agent starts with, on top of Cubo's own: their names, never their values, and an editor
 * with a row for each. Values are write-only: a value left blank keeps the one the office holds. Saved together.
 */
export function HarnessEnvironment({ harness }: { harness: HarnessView }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const next = useRef(0);
  const [rows, setRows] = useState<readonly Row[] | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const names = harness.envNames;
  const heading = t('harnesses.access.variables');

  const row = (name = '', value = ''): Row => {
    next.current += 1;
    return { key: next.current, name, value };
  };
  const edit = () => {
    // The office never sends a value: a row of a variable it has stays empty, and an empty value keeps what is stored.
    const current = names.map((name) => row(name));
    setRows(current.length > 0 ? current : [row()]);
  };

  if (!rows) {
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-medium">{heading}</h4>
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={edit}>
            {names.length > 0 ? t('harnesses.access.edit') : t('harnesses.access.add')}
          </Button>
        </div>
        {names.length > 0 ? (
          <ul aria-label={heading} className="flex flex-wrap gap-1">
            {names.map((name) => (
              <li key={name}>
                <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] wrap-anywhere">
                  {name}
                </code>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">{t('harnesses.access.none')}</p>
        )}
      </div>
    );
  }

  const problem = problemOf(rows);
  const change = (key: number, changes: Partial<Row>) =>
    setRows(rows.map((each) => (each.key === key ? { ...each, ...changes } : each)));
  const wrong = (each: Row) =>
    problem?.kind === 'unnamed'
      ? !each.name.trim() && each.value !== ''
      : problem?.name === each.name.trim();
  const save = async () => {
    setSaving(true);
    const [, failure] = await run('harnesses.setEnvironment', {
      harnessId: harness.id,
      env: envOf(rows),
    });
    setSaving(false);
    if (!failure) setRows(undefined);
  };

  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1.5 text-xs font-medium">{heading}</legend>
      <p className="text-xs text-muted-foreground">{t('harnesses.access.hint')}</p>
      {rows.map((each, index) => (
        <div key={each.key} className="flex items-center gap-1.5">
          <Input
            aria-label={t('harnesses.access.name', { number: index + 1 })}
            aria-invalid={wrong(each)}
            value={each.name}
            placeholder="ANTHROPIC_API_KEY"
            className="h-8 min-w-0 flex-1 font-mono text-xs"
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => change(each.key, { name: event.target.value })}
          />
          <Input
            aria-label={t('harnesses.access.value', { number: index + 1 })}
            type={SECRET.test(each.name) ? 'password' : 'text'}
            value={each.value}
            placeholder={names.includes(each.name.trim()) ? t('harnesses.access.keep') : undefined}
            className="h-8 min-w-0 flex-1 font-mono text-xs"
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => change(each.key, { value: event.target.value })}
          />
          <IconButton
            label={t('harnesses.access.remove', { number: index + 1 })}
            onClick={() => setRows(rows.filter((other) => other.key !== each.key))}
          >
            <X />
          </IconButton>
        </div>
      ))}
      {problem && (
        <p role="alert" className="text-xs text-destructive">
          {problem.kind === 'unnamed'
            ? t('harnesses.access.unnamed')
            : t(`harnesses.access.${problem.kind}`, {
                name: problem.name,
                interpolation: { escapeValue: false },
              })}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" onClick={() => setRows([...rows, row()])}>
          <Plus />
          {t('harnesses.access.addVariable')}
        </Button>
        <span className="flex-1" />
        <Button size="sm" variant="ghost" onClick={() => setRows(undefined)}>
          {t('dialogs.cancel')}
        </Button>
        <Button size="sm" disabled={problem !== undefined || saving} onClick={save}>
          {t('dialogs.save')}
        </Button>
      </div>
    </fieldset>
  );
}
