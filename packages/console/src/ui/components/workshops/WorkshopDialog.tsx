import type { WorkshopView } from '@cubo/contract/contract/OfficeSnapshot';
import type { WorkshopKind, WorkshopSecretField } from '@cubo/contract/kernel/Workshops';
import { useInjection } from '@jsfsi-core/ts-react';
import { LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { LineDiff } from '../../../domain/models/LineDiff';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useOfficeState, useSnapshot } from '../../app/OfficeHooks';
import { useCurrentFloor } from '../../app/useCurrentFloor';
import { useDialogs } from '../dialogs/DialogsContext';
import { ChatComposer } from '../dock/ChatDock';
import { RequestCard } from '../drawer/PermissionCard';
import { ContextMeter } from '../drawer/TaskRoomParts';
import { TranscriptEntryView } from '../drawer/TranscriptEntryView';
import { Button } from '../primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../primitives/dialog';
import { cn } from '../primitives/utils';
import { WorkshopSecrets } from './WorkshopSecrets';

const startedWorkshop = z.object({ id: z.string() });

/**
 * A workshop: on the left the conversation with the agent writing the draft, on the right what it wrote so far (line by
 * line against the current file when it changes something). Save puts the draft in the library; Close deletes it.
 * Closing the dialog leaves the workshop running, listed under "Being written".
 */
export function WorkshopDialog({
  workshopId,
  kind,
  targetId,
}: {
  workshopId?: string;
  kind: WorkshopKind;
  targetId?: string;
}) {
  const { t } = useTranslation();
  const { closeDialog } = useDialogs();
  const [openId, setOpenId] = useState(workshopId);
  const workshop = useSnapshot().workshops?.find((one) => one.id === openId);
  const shownKind = workshop?.kind ?? kind;
  const title =
    targetId && shownKind !== 'rule'
      ? t(`workshops.changeTitle.${shownKind}`)
      : t(`workshops.new.${shownKind}`);
  return (
    <Dialog open onOpenChange={(open) => !open && closeDialog()}>
      <DialogContent className="flex h-[85vh] flex-col sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{workshop?.title ?? title}</DialogTitle>
          <DialogDescription>
            {t(
              workshop?.targetId || targetId
                ? 'workshops.changeHint'
                : `workshops.hint.${shownKind}`,
            )}
          </DialogDescription>
        </DialogHeader>
        {workshop ? (
          <WorkshopRoom workshop={workshop} />
        ) : (
          <WorkshopStart
            kind={kind}
            targetId={targetId}
            onStarted={setOpenId}
            gone={openId !== undefined}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function WorkshopStart({
  kind,
  targetId,
  onStarted,
  gone,
}: {
  kind: WorkshopKind;
  targetId?: string;
  onStarted: (id: string) => void;
  gone: boolean;
}) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const floor = useCurrentFloor();
  if (gone) return <p className="text-sm text-muted-foreground">{t('workshops.gone')}</p>;
  const start = async (text: string) => {
    const [value] = await run('workshops.start', {
      kind,
      text,
      ...(floor ? { floorId: floor.id } : {}),
      ...(targetId ? { targetId } : {}),
    });
    const started = startedWorkshop.safeParse(value);
    if (started.success) onStarted(started.data.id);
    return started.success;
  };
  return (
    <div className="mt-auto">
      <ChatComposer
        working={false}
        onSend={start}
        label={targetId ? t('workshops.firstChange') : t(`workshops.first.${kind}`)}
        note={t('workshops.note')}
      />
    </div>
  );
}

function WorkshopRoom({ workshop }: { workshop: WorkshopView }) {
  const { t } = useTranslation();
  const store = useInjection(OfficeStore);
  const { run } = useInjection(OfficeStore);
  const { closeDialog } = useDialogs();
  const entries = useOfficeState().transcripts[workshop.id];
  const end = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const [secrets, setSecrets] = useState<Readonly<Record<string, string>>>({});

  useEffect(() => {
    void store.openTranscript(workshop.id);
  }, [store, workshop.id]);

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [entries]);

  // A harness cannot be saved without a value for each variable that has none kept. A connection can: it is added
  // signed out.
  const required = (field: WorkshopSecretField) => workshop.kind === 'harness' && !field.kept;
  const missing = (workshop.secretFields ?? []).some(
    (field) => required(field) && !secrets[field.name]?.trim(),
  );
  const send = async (text: string) =>
    !(await run('workshops.send', { workshopId: workshop.id, text }))[1];
  const save = async () => {
    setSaving(true);
    const typed = Object.fromEntries(Object.entries(secrets).filter(([, value]) => value.trim()));
    const [, failure] = await run('workshops.save', {
      workshopId: workshop.id,
      ...(Object.keys(typed).length > 0 ? { secrets: typed } : {}),
    });
    setSaving(false);
    // A refused save keeps what was typed in the fields, to fix and save again; nothing is sent until then.
    if (failure) return;
    setSecrets({});
    closeDialog();
  };
  const discard = async () => {
    await run('workshops.close', { workshopId: workshop.id });
    closeDialog();
  };

  return (
    <div className="grid min-h-0 flex-1 grid-rows-2 gap-3 md:grid-cols-2 md:grid-rows-1">
      <section
        aria-label={t('workshops.conversation')}
        className="flex min-h-0 flex-col rounded-lg border"
      >
        {workshop.usage && (
          <div className="flex border-b px-3 py-1.5 text-xs">
            <ContextMeter usage={workshop.usage} compactions={workshop.compactions} />
          </div>
        )}
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3" aria-live="polite">
          {(entries ?? []).map((entry) => (
            <TranscriptEntryView key={entry.id} entry={entry} />
          ))}
          {workshop.question && (
            <RequestCard
              request={workshop.question}
              personName={t('workshops.agent')}
              onAnswer={(optionId) =>
                void run('workshops.answer', {
                  workshopId: workshop.id,
                  cardId: workshop.question!.id,
                  optionId,
                })
              }
            />
          )}
          {workshop.working && !workshop.question && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <LoaderCircle className="size-3 animate-spin" />
              {workshop.compacting ? t('room.compacting') : t('workshops.writing')}
            </p>
          )}
          <div ref={end} />
        </div>
        <ChatComposer
          working={workshop.working}
          onSend={send}
          onStop={() => void run('workshops.stop', { workshopId: workshop.id })}
          label={t('workshops.reply')}
          note={t('workshops.note')}
        />
      </section>
      <section
        aria-label={t('workshops.draft')}
        className="flex min-h-0 flex-col gap-2 rounded-lg border p-3"
      >
        <h3 className="text-sm font-medium">
          {workshop.base ? t('workshops.change') : t('workshops.draft')}
        </h3>
        <Draft workshop={workshop} />
        {/* Saving it is you writing the rule, so it says what that rule covers. */}
        {workshop.kind === 'rule' && /^kind:\s*allow\s*$/m.test(workshop.draft ?? '') && (
          <p className="text-xs text-muted-foreground">{t('rules.byTitleHint')}</p>
        )}
        {workshop.secretFields && workshop.secretFields.length > 0 && (
          <WorkshopSecrets
            fields={workshop.secretFields}
            values={secrets}
            required={required}
            onChange={(name, value) => setSecrets((current) => ({ ...current, [name]: value }))}
          />
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={() => void discard()}>
            {t('workshops.discard')}
          </Button>
          <Button
            disabled={!workshop.draft?.trim() || saving || workshop.working || missing}
            onClick={() => void save()}
          >
            {workshop.targetId ? t('workshops.saveChange') : t('workshops.save')}
          </Button>
        </div>
      </section>
    </div>
  );
}

function Draft({ workshop }: { workshop: WorkshopView }) {
  const lineDiff = useInjection(LineDiff);
  const { t } = useTranslation();
  if (!workshop.draft?.trim()) {
    return <p className="flex-1 text-sm text-muted-foreground">{t('workshops.nothingYet')}</p>;
  }
  if (workshop.base === undefined) {
    return (
      <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 font-mono text-xs">
        {workshop.draft}
      </pre>
    );
  }
  const lines = lineDiff.lineDiff(workshop.base, workshop.draft);
  return (
    <pre className="min-h-0 flex-1 overflow-auto rounded-md bg-muted py-2 font-mono text-xs">
      {lines.every((line) => line.kind === 'same') && (
        <p className="px-3 pb-2 font-sans text-muted-foreground">{t('workshops.unchanged')}</p>
      )}
      {lines.map((line, index) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: lines of a diff have no identity besides their place
          key={index}
          data-diff={line.kind}
          className={cn(
            'px-3 whitespace-pre-wrap',
            line.kind === 'added' && 'bg-success/15',
            line.kind === 'removed' && 'bg-destructive/10 text-destructive',
          )}
        >
          {line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '- ' : '  '}
          {line.text}
        </div>
      ))}
    </pre>
  );
}
