import type { FloorView, NotebookEntryView } from '@cubo/contract/contract/OfficeSnapshot';
import { NOTEBOOK_KINDS, type NotebookKind } from '@cubo/contract/kernel/Notebook';
import { useInjection } from '@jsfsi-core/ts-react';
import {
  BookOpenText,
  Check,
  FileWarning,
  Hourglass,
  Pencil,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { StartedTasks } from '../../../domain/models/StartedTasks';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { IconButton } from '../../components/IconButton';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import { Input } from '../../components/primitives/input';
import { Label } from '../../components/primitives/label';
import { NativeSelect } from '../../components/primitives/select';
import { Textarea } from '../../components/primitives/textarea';

const isKind = (value: string): value is NotebookKind =>
  NOTEBOOK_KINDS.some((kind) => kind === value);

const pathsOf = (text: string) =>
  text
    .split(',')
    .map((path) => path.trim())
    .filter(Boolean);

/** Writes an entry, or changes one: its kind, what it says and the files it is about. */
function EntryForm({
  entry,
  label,
  onSave,
  onDone,
}: {
  entry?: NotebookEntryView;
  label: string;
  onSave: (input: { kind: NotebookKind; text: string; paths: string[] }) => Promise<boolean>;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<NotebookKind>(entry?.kind ?? 'convention');
  const [text, setText] = useState(entry?.text ?? '');
  const [paths, setPaths] = useState(entry?.paths.join(', ') ?? '');
  const [saving, setSaving] = useState(false);
  const id = entry?.id ?? 'new';

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    const saved = await onSave({ kind, text, paths: pathsOf(paths) });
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
        <Label htmlFor={`entry-kind-${id}`}>{t('notebook.kind')}</Label>
        <NativeSelect
          id={`entry-kind-${id}`}
          value={kind}
          onChange={(event) => isKind(event.target.value) && setKind(event.target.value)}
        >
          {NOTEBOOK_KINDS.map((each) => (
            <option key={each} value={each}>
              {t(`notebook.kinds.${each}`)}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`entry-text-${id}`}>{t('notebook.text')}</Label>
        <Textarea
          id={`entry-text-${id}`}
          value={text}
          maxLength={600}
          placeholder={t('notebook.textPlaceholder')}
          onChange={(event) => setText(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`entry-paths-${id}`}>{t('notebook.paths')}</Label>
        <Input
          id={`entry-paths-${id}`}
          value={paths}
          placeholder="src/money.ts, docs/decisions.md"
          className="font-mono"
          onChange={(event) => setPaths(event.target.value)}
        />
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          {t('dialogs.cancel')}
        </Button>
        <Button type="submit" disabled={saving || !text.trim()}>
          {t('dialogs.save')}
        </Button>
      </div>
    </form>
  );
}

/** Where an entry came from, in the reader's words. */
function useSourceText(): (entry: NotebookEntryView) => string {
  const { t } = useTranslation();
  return ({ source }) => {
    switch (source.kind) {
      case 'you':
        return t('notebook.fromYou');
      case 'interview':
        return t('notebook.fromInterview');
      case 'task':
        return source.name
          ? t('notebook.fromPerson', { name: source.name, task: source.title })
          : t('notebook.fromTask', { task: source.title });
    }
  };
}

/**
 * One entry of a floor's notebook: what it says, its files, where it came from and, once kept, how often tasks started with
 * it. A proposal is kept, edited or dropped; a kept entry edited or dropped (after asking).
 */
export function NotebookEntryCard({ entry }: { entry: NotebookEntryView }) {
  const { t, i18n } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const sourceText = useSourceText();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);

  if (editing) {
    return (
      <EntryForm
        entry={entry}
        label={t('notebook.edit')}
        onSave={async (input) =>
          !(await run('notebook.update', { entryId: entry.id, ...input }))[1]
        }
        onDone={() => setEditing(false)}
      />
    );
  }

  const drop = () => void run('notebook.drop', { entryId: entry.id });

  return (
    <li
      aria-label={entry.text}
      className="flex flex-col gap-1.5 rounded-lg border bg-card px-4 py-3"
    >
      <div className="flex flex-wrap items-start gap-2">
        <Badge variant="outline" className="font-normal">
          {t(`notebook.kinds.${entry.kind}`)}
        </Badge>
        <p className="min-w-0 flex-1 text-sm">{entry.text}</p>
      </div>
      {entry.paths.length > 0 && (
        <p className="font-mono text-xs break-all text-muted-foreground">
          {entry.paths.join(', ')}
        </p>
      )}
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>{sourceText(entry)}</span>
        {entry.kept && (
          <span>
            {entry.lastUsedAt === undefined
              ? t('notebook.neverUsed')
              : t('notebook.used', {
                  count: entry.uses,
                  at: new Date(entry.lastUsedAt).toLocaleDateString(i18n.language, {
                    dateStyle: 'medium',
                  }),
                })}
          </span>
        )}
        {entry.unused && (
          <Badge variant="warning" className="gap-1 font-normal">
            <Hourglass aria-hidden className="size-3" />
            {t('notebook.unused')}
          </Badge>
        )}
        {entry.broken && (
          <Badge variant="warning" className="gap-1 font-normal">
            <FileWarning aria-hidden className="size-3" />
            {t('notebook.broken')}
          </Badge>
        )}
      </p>
      {confirming ? (
        <fieldset className="flex flex-wrap items-center gap-2 text-sm">
          <span className="flex-1">{t('notebook.confirmDrop')}</span>
          <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
            {t('dialogs.cancel')}
          </Button>
          <Button size="sm" variant="destructive" onClick={drop}>
            {t('notebook.drop')}
          </Button>
        </fieldset>
      ) : (
        <div className="flex flex-wrap items-center gap-1">
          {!entry.kept && (
            <Button size="sm" onClick={() => void run('notebook.keep', { entryId: entry.id })}>
              <Check aria-hidden />
              {t('notebook.keep')}
            </Button>
          )}
          <IconButton label={t('notebook.editShort')} onClick={() => setEditing(true)}>
            <Pencil aria-hidden />
          </IconButton>
          <IconButton
            label={t('notebook.drop')}
            onClick={entry.kept ? () => setConfirming(true) : drop}
          >
            <Trash2 aria-hidden />
          </IconButton>
        </div>
      )}
    </li>
  );
}

/**
 * A floor's notebook: what it learned, kept entries by kind and the proposals waiting for you; every new task on the floor
 * starts with the kept ones. Export writes them into the project's agent instructions file through a task you review.
 */
export function NotebookTab({ floor }: { floor: FloorView }) {
  const startedTasks = useInjection(StartedTasks);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const navigate = useNavigate();
  const snapshot = useSnapshot();
  const [adding, setAdding] = useState(false);
  const entries = snapshot.notebook.filter((entry) => entry.floorId === floor.id);
  const proposals = entries.filter((entry) => !entry.kept);
  const kept = entries.filter((entry) => entry.kept);

  const exportEntries = async () => {
    const [answer] = await run('notebook.export', { floorId: floor.id });
    const taskId = startedTasks.startedTaskId(answer);
    if (taskId) navigate(`/floors/${floor.id}/tasks/${taskId}`);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start gap-3">
        <div
          role="note"
          className="flex min-w-0 flex-1 items-start gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm"
        >
          <BookOpenText aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
          <p>
            <strong className="font-medium">{t('notebook.bannerTitle')}</strong>{' '}
            <span className="text-muted-foreground">{t('notebook.banner')}</span>
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            disabled={kept.length === 0}
            onClick={() => void exportEntries()}
          >
            <Upload aria-hidden />
            {t('notebook.export')}
          </Button>
          {!adding && (
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden />
              {t('notebook.add')}
            </Button>
          )}
        </div>
      </div>
      {adding && (
        <EntryForm
          label={t('notebook.add')}
          onSave={async (input) => !(await run('notebook.add', { floorId: floor.id, ...input }))[1]}
          onDone={() => setAdding(false)}
        />
      )}
      {proposals.length > 0 && (
        <section aria-label={t('notebook.proposals')} className="flex flex-col gap-2">
          <h2 className="text-sm font-medium">{t('notebook.proposals')}</h2>
          <ul className="flex flex-col gap-2">
            {proposals.map((entry) => (
              <NotebookEntryCard key={entry.id} entry={entry} />
            ))}
          </ul>
        </section>
      )}
      {kept.length === 0 && !adding ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          <BookOpenText aria-hidden className="size-4" />
          <p className="max-w-prose text-balance">{t('notebook.none')}</p>
        </div>
      ) : (
        NOTEBOOK_KINDS.map((kind) => {
          const ofKind = kept.filter((entry) => entry.kind === kind);
          return (
            ofKind.length > 0 && (
              <section
                key={kind}
                aria-label={t(`notebook.groups.${kind}`)}
                className="flex flex-col gap-2"
              >
                <h2 className="text-sm font-medium">{t(`notebook.groups.${kind}`)}</h2>
                <ul className="flex flex-col gap-2">
                  {ofKind.map((entry) => (
                    <NotebookEntryCard key={entry.id} entry={entry} />
                  ))}
                </ul>
              </section>
            )
          );
        })
      )}
    </div>
  );
}
