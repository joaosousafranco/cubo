import type { KeptScriptView } from '@cubo/contract/contract/OfficeSnapshot';
import {
  MAX_SCRIPT_DESCRIPTION,
  MAX_SCRIPT_NAME,
  MAX_SCRIPT_USAGE,
} from '@cubo/contract/kernel/KeptScripts';
import { useInjection } from '@jsfsi-core/ts-react';
import { Check, Code, FileWarning, Globe, Pencil, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { IconButton } from '../../components/IconButton';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import { Input } from '../../components/primitives/input';
import { Label } from '../../components/primitives/label';
import { Textarea } from '../../components/primitives/textarea';

type Details = { name: string; description: string; usage: string };

/** Changes a script's name, what it does and how it runs. */
function ScriptForm({
  script,
  onSave,
  onDone,
}: {
  script: KeptScriptView;
  onSave: (details: Details) => Promise<boolean>;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(script.name);
  const [description, setDescription] = useState(script.description);
  const [usage, setUsage] = useState(script.usage);
  const [saving, setSaving] = useState(false);
  const id = script.id;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    if (await onSave({ name, description, usage })) onDone();
    else setSaving(false);
  };

  return (
    <form
      onSubmit={save}
      aria-label={t('scripts.edit')}
      className="flex flex-col gap-3 rounded-lg border bg-card p-4"
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`script-name-${id}`}>{t('scripts.name')}</Label>
        <Input
          id={`script-name-${id}`}
          value={name}
          maxLength={MAX_SCRIPT_NAME}
          className="font-mono"
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`script-description-${id}`}>{t('scripts.description')}</Label>
        <Textarea
          id={`script-description-${id}`}
          value={description}
          maxLength={MAX_SCRIPT_DESCRIPTION}
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`script-usage-${id}`}>{t('scripts.usage')}</Label>
        <Input
          id={`script-usage-${id}`}
          value={usage}
          maxLength={MAX_SCRIPT_USAGE}
          className="font-mono"
          onChange={(event) => setUsage(event.target.value)}
        />
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          {t('dialogs.cancel')}
        </Button>
        <Button type="submit" disabled={saving}>
          {t('dialogs.save')}
        </Button>
      </div>
    </form>
  );
}

/** Where a script came from, in the reader's words. */
function useSourceText(): (script: KeptScriptView) => string {
  const { t } = useTranslation();
  return ({ source }) => {
    if (source.kind !== 'task') return t('scripts.fromYou');
    return source.name
      ? t('scripts.fromPerson', { name: source.name, task: source.title })
      : t('scripts.fromTask', { task: source.title });
  };
}

/** The code of a script (also shown by the task room's proposal card), loaded when the person asks for it. */
export function ScriptCode({ scriptId }: { scriptId: string }) {
  const { t } = useTranslation();
  const store = useInjection(OfficeStore);
  const [shown, setShown] = useState(false);
  const [code, setCode] = useState<string | null | undefined>(undefined);

  const toggle = async () => {
    setShown(!shown);
    if (shown || code !== undefined) return;
    const [answer] = await store.scriptText(scriptId);
    setCode(answer ? answer.text : null);
  };

  return (
    <>
      <Button size="sm" variant="ghost" className="self-start" onClick={() => void toggle()}>
        <Code aria-hidden />
        {shown ? t('scripts.hideCode') : t('scripts.showCode')}
      </Button>
      {shown &&
        (code === undefined ? (
          <p className="text-xs text-muted-foreground">{t('scripts.loading')}</p>
        ) : code === null ? (
          <p className="text-xs text-muted-foreground">{t('scripts.noCode')}</p>
        ) : (
          <pre className="max-h-80 overflow-auto rounded-md border bg-muted/50 p-3 text-xs">
            <code>{code}</code>
          </pre>
        ))}
    </>
  );
}

/**
 * A script a floor keeps, or a proposal of one: what it does, how it runs, where it came from and which floors see it. A
 * proposal is kept, edited or dropped; a kept script edited, shared with every floor or kept for its own, or removed after
 * asking. A shared script goes back to its own floor only from that floor's page (`floorId`).
 */
export function KeptScriptCard({ script, floorId }: { script: KeptScriptView; floorId?: string }) {
  const { t, i18n } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();
  const sourceText = useSourceText();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const replaced = script.replaces
    ? snapshot.scripts.find((other) => other.id === script.replaces)
    : undefined;

  if (editing) {
    return (
      <ScriptForm
        script={script}
        onSave={async (details) =>
          !(await run('scripts.update', { scriptId: script.id, ...details }))[1]
        }
        onDone={() => setEditing(false)}
      />
    );
  }

  const global = script.scope === 'global';

  return (
    <li
      aria-label={script.name}
      className="flex flex-col gap-1.5 rounded-lg border bg-card px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm font-medium">{script.name}</span>
        <Badge variant="outline" className="gap-1 font-normal">
          {global && <Globe aria-hidden className="size-3" />}
          {global ? t('scripts.everyFloor') : t('scripts.thisFloor')}
        </Badge>
        {script.missing && (
          <Badge variant="warning" className="gap-1 font-normal">
            <FileWarning aria-hidden className="size-3" />
            {t('scripts.missing')}
          </Badge>
        )}
      </div>
      <p className="text-sm">{script.description}</p>
      <p className="font-mono text-xs break-all text-muted-foreground">
        {t('scripts.run', { usage: script.usage, interpolation: { escapeValue: false } })}
      </p>
      {script.saves && (
        <p className="text-xs text-muted-foreground">
          {t('scripts.saves', { saves: script.saves, interpolation: { escapeValue: false } })}
        </p>
      )}
      {script.uses && (
        <p className="font-mono text-xs break-all text-muted-foreground">
          {t('scripts.uses', {
            tools: script.uses.join(', '),
            interpolation: { escapeValue: false },
          })}
        </p>
      )}
      {replaced && (
        <Badge variant="warning" className="self-start font-normal">
          {replaced.scope === 'global'
            ? t('scripts.newVersionEverywhere', { name: replaced.name })
            : t('scripts.newVersion', { name: replaced.name })}
        </Badge>
      )}
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>{sourceText(script)}</span>
        {script.kept && (
          <span>
            {t('scripts.keptOn', {
              at: new Date(script.createdAt).toLocaleDateString(i18n.language, {
                dateStyle: 'medium',
              }),
            })}
          </span>
        )}
      </p>
      {/* A new version changes `updatedAt`: the viewer starts again, so it never shows the old code. */}
      <ScriptCode key={`${script.id}:${script.updatedAt}`} scriptId={script.id} />
      {confirming ? (
        <fieldset className="flex flex-wrap items-center gap-2 text-sm">
          <span className="flex-1">{t('scripts.confirmRemove')}</span>
          <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
            {t('dialogs.cancel')}
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => void run('scripts.remove', { scriptId: script.id })}
          >
            {t('scripts.remove')}
          </Button>
        </fieldset>
      ) : (
        <div className="flex flex-wrap items-center gap-1">
          {!script.kept && (
            <Button size="sm" onClick={() => void run('scripts.keep', { scriptId: script.id })}>
              <Check aria-hidden />
              {t('scripts.keep')}
            </Button>
          )}
          <IconButton label={t('scripts.editShort')} onClick={() => setEditing(true)}>
            <Pencil aria-hidden />
          </IconButton>
          {script.kept && (!global || floorId === undefined || floorId === script.floorId) && (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                void run('scripts.setScope', {
                  scriptId: script.id,
                  scope: global ? 'floor' : 'global',
                })
              }
            >
              {global ? t('scripts.toThisFloor') : t('scripts.toEveryFloor')}
            </Button>
          )}
          {script.kept ? (
            <IconButton label={t('scripts.remove')} onClick={() => setConfirming(true)}>
              <Trash2 aria-hidden />
            </IconButton>
          ) : (
            <IconButton
              label={t('scripts.drop')}
              onClick={() => void run('scripts.drop', { scriptId: script.id })}
            >
              <Trash2 aria-hidden />
            </IconButton>
          )}
        </div>
      )}
    </li>
  );
}
