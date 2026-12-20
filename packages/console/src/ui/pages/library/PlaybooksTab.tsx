import type { PlaybookView } from '@cubo/contract/contract/OfficeSnapshot';
import { ALL_CHECKS, type PlaybookStep } from '@cubo/contract/kernel/Playbooks';
import { useInjection } from '@jsfsi-core/ts-react';
import type { TFunction } from 'i18next';
import { FileText, Pencil, Plus, Route, Sparkles, Trash2, WandSparkles } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { TokenUsage } from '../../../domain/models/TokenUsage';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { useDialogs } from '../../components/dialogs/DialogsContext';
import { IconButton } from '../../components/IconButton';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import { Textarea } from '../../components/primitives/textarea';
import { WorkshopsList } from '../../components/workshops/WorkshopsList';

export const PLAYBOOK_TEMPLATE = `---
name:
title:
description:
floors: any
send-back: 2
---

## First step
Who: software-engineer
Gate: checks

What to do in this step.
`;

/** Where the library keeps a playbook, as the user would find it on disk. */
export const playbookPath = (id: string) => `playbooks/${id}/PLAYBOOK.md`;

function PlaybookForm({
  initial,
  label,
  onSave,
  onCancel,
}: {
  initial: string;
  label: string;
  onSave: (text: string) => Promise<boolean>;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState(initial);
  const [saving, setSaving] = useState(false);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    const saved = await onSave(text);
    setSaving(false);
    if (saved) onCancel();
  };

  return (
    <form
      onSubmit={save}
      aria-label={label}
      className="flex flex-col gap-2 rounded-lg border bg-card p-4"
    >
      <Textarea
        aria-label={t('playbooks.text')}
        value={text}
        maxLength={50000}
        onChange={(event) => setText(event.target.value)}
        className="min-h-72 font-mono text-xs"
      />
      <p className="text-xs text-muted-foreground">{t('playbooks.textHint')}</p>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>
          {t('dialogs.cancel')}
        </Button>
        <Button type="submit" disabled={saving || !text.trim()}>
          {t('dialogs.save')}
        </Button>
      </div>
    </form>
  );
}

/** Who does a step, in the reader's words: an agent type by its title, or you. */
export function useStepWho(): (step: PlaybookStep) => string {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  return (step) =>
    step.who.kind === 'you'
      ? t('playbooks.you')
      : (selectors.agentTypeById(snapshot, step.who.agentTypeId)?.title ?? step.who.agentTypeId);
}

export function gateText(gate: string, t: TFunction): string {
  return gate === ALL_CHECKS ? t('playbooks.gateAll') : t('playbooks.gate', { gate });
}

function PlaybookCard({ playbook }: { playbook: PlaybookView }) {
  const tokenUsage = useInjection(TokenUsage);
  const { t, i18n } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const { openDialog } = useDialogs();
  const who = useStepWho();
  const [editing, setEditing] = useState(false);
  const [source, setSource] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { record } = playbook;

  if (editing) {
    return (
      <PlaybookForm
        initial={playbook.text}
        label={t('playbooks.editPlaybook', { title: playbook.title })}
        onSave={async (text) =>
          !(await run('playbooks.update', { playbookId: playbook.id, text }))[1]
        }
        onCancel={() => setEditing(false)}
      />
    );
  }

  return (
    <li aria-label={playbook.title} className="flex flex-col gap-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 font-medium">{playbook.title}</h2>
        {playbook.builtIn && <Badge variant="secondary">{t('playbooks.builtIn')}</Badge>}
        <Badge variant="outline">{t(`playbooks.floors.${playbook.floors}`)}</Badge>
      </div>
      <p className="-mt-1 text-sm text-muted-foreground">{playbook.description}</p>
      <ol
        aria-label={t('playbooks.steps', { title: playbook.title })}
        className="flex flex-col gap-1.5"
      >
        {playbook.steps.map((step, index) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: a playbook's steps are fixed and may share a title
            key={`${index}-${step.title}`}
            className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm"
          >
            <span
              aria-hidden
              className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-xs tabular-nums"
            >
              {index + 1}
            </span>
            <span className="font-medium">{step.title}</span>
            <span className={step.who.kind === 'you' ? 'text-brand' : 'text-muted-foreground'}>
              {who(step)}
            </span>
            {step.gate && (
              <Badge variant="outline" className="font-normal">
                {gateText(step.gate, t)}
              </Badge>
            )}
          </li>
        ))}
      </ol>
      <div className="flex flex-col gap-0.5 text-xs text-muted-foreground">
        <p>
          {playbook.sendBack === 0
            ? t('playbooks.sendBackNone')
            : t('playbooks.sendBack', { count: playbook.sendBack })}
        </p>
        <p>
          {record.runs === 0
            ? t('playbooks.recordNone')
            : t('playbooks.record', {
                count: record.runs,
                done: record.done,
                untouched: record.untouched,
              })}
          {record.medianTokens !== undefined &&
            ` ${t('playbooks.medianTokens', { tokens: tokenUsage.formatTokens(record.medianTokens, i18n.language) })}`}
        </p>
      </div>
      {source && (
        <div className="flex flex-col gap-1">
          <p className="font-mono text-xs text-muted-foreground">{playbookPath(playbook.id)}</p>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-md border bg-muted/30 p-3 font-mono text-xs">
            {playbook.text}
          </pre>
        </div>
      )}
      {confirming ? (
        <fieldset className="flex flex-wrap items-center gap-2 text-sm">
          <span className="flex-1">{t('playbooks.confirmRemove', { title: playbook.title })}</span>
          <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
            {t('dialogs.cancel')}
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => void run('playbooks.remove', { playbookId: playbook.id })}
          >
            {t('playbooks.removeShort')}
          </Button>
        </fieldset>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            aria-pressed={source}
            onClick={() => setSource(!source)}
          >
            <FileText aria-hidden />
            {t('playbooks.source')}
          </Button>
          <IconButton
            label={t('playbooks.edit', { title: playbook.title })}
            onClick={() => setEditing(true)}
          >
            <Pencil aria-hidden />
          </IconButton>
          <IconButton
            label={t('workshops.changeWith', { name: playbook.title })}
            onClick={() =>
              openDialog({ kind: 'workshop', workshopKind: 'playbook', targetId: playbook.id })
            }
          >
            <WandSparkles aria-hidden />
          </IconButton>
          <IconButton
            label={t('playbooks.remove', { title: playbook.title })}
            onClick={() => setConfirming(true)}
          >
            <Trash2 aria-hidden />
          </IconButton>
        </div>
      )}
    </li>
  );
}

/** The playbooks tab's header buttons: write a new one with an agent, or by hand from a template. */
export function PlaybooksActions({ adding, onAdd }: { adding: boolean; onAdd: () => void }) {
  const { t } = useTranslation();
  const { openDialog } = useDialogs();
  return (
    <>
      <Button
        variant="outline"
        onClick={() => openDialog({ kind: 'workshop', workshopKind: 'playbook' })}
      >
        <Sparkles />
        {t('workshops.write')}
      </Button>
      <Button onClick={onAdd} disabled={adding}>
        <Plus />
        {t('playbooks.add')}
      </Button>
    </>
  );
}

/** The library's playbooks: ways of working named once, each with its steps, gates and how it did. */
export function PlaybooksTab({ adding, onAdded }: { adding: boolean; onAdded: () => void }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const snapshot = useSnapshot();

  return (
    <>
      <div className="empty:hidden">
        <WorkshopsList kind="playbook" />
      </div>
      {adding && (
        <PlaybookForm
          initial={PLAYBOOK_TEMPLATE}
          label={t('playbooks.add')}
          onSave={async (text) => !(await run('playbooks.add', { text }))[1]}
          onCancel={onAdded}
        />
      )}
      <ul className="flex flex-col gap-3">
        {snapshot.playbooks.map((playbook) => (
          <PlaybookCard key={playbook.id} playbook={playbook} />
        ))}
      </ul>
      {snapshot.playbooks.length === 0 && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Route className="size-4" />
          {t('playbooks.none')}
        </p>
      )}
    </>
  );
}
