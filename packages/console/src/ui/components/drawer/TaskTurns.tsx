import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import type { RewindPreview } from '@cubo/contract/kernel/Rewind';
import { useInjection } from '@jsfsi-core/ts-react';
import { ChevronLeft, ChevronRight, History, Pause, Play, Undo2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Turn, Turns } from '../../../domain/models/Turns';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useOfficeState } from '../../app/OfficeHooks';
import { Button } from '../primitives/button';
import { TranscriptEntryView } from './TranscriptEntryView';

/** How long replay shows each operation before the next. */
export const REPLAY_STEP_MS = 1500;

/** Steps through a turn's operations one at a time, by hand or playing on its own. */
function Replay({ turn, onClose }: { turn: Turn; onClose: () => void }) {
  const { t } = useTranslation();
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const last = turn.operations.length - 1;

  useEffect(() => {
    if (!playing) return;
    if (step >= last) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => setStep((current) => current + 1), REPLAY_STEP_MS);
    return () => clearTimeout(timer);
  }, [playing, step, last]);

  return (
    <section
      aria-label={t('turns.replayOf', { number: turn.number })}
      className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-3"
    >
      <div className="flex flex-wrap items-center gap-1">
        <span className="flex-1 text-xs text-muted-foreground tabular-nums">
          {t('turns.step', { step: step + 1, count: turn.operations.length })}
        </span>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t('turns.previous')}
          disabled={step === 0}
          onClick={() => setStep(step - 1)}
        >
          <ChevronLeft />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={playing ? t('turns.pause') : t('turns.play')}
          disabled={!playing && step === last}
          onClick={() => setPlaying(!playing)}
        >
          {playing ? <Pause /> : <Play />}
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t('turns.next')}
          disabled={step === last}
          onClick={() => setStep(step + 1)}
        >
          <ChevronRight />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t('turns.closeReplay')}
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <TranscriptEntryView entry={turn.operations[step]!} />
    </section>
  );
}

/** Asks before rewinding: the files it puts back, or the other task whose work it would undo. */
function RewindConfirm({
  task,
  turn,
  onClose,
}: {
  task: TaskView;
  turn: Turn;
  onClose: () => void;
}) {
  const turnModel = useInjection(Turns);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const [preview, setPreview] = useState<RewindPreview>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void run('tasks.rewindPreview', { taskId: task.id, entryId: turn.message.id }).then(
      ([answer]) => {
        const read = turnModel.readPreview(answer);
        if (live && read) setPreview(read);
      },
    );
    return () => {
      live = false;
    };
  }, [run, task.id, turn.message.id]);

  const rewind = async () => {
    setBusy(true);
    const [, failure] = await run('tasks.rewind', { taskId: task.id, entryId: turn.message.id });
    if (failure) setBusy(false);
    else onClose();
  };

  return (
    <section
      aria-label={t('turns.rewindTo', { number: turn.number })}
      className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-3 text-sm"
    >
      <p>{t('turns.rewindHint', { number: turn.number })}</p>
      {preview === undefined ? (
        <p className="text-muted-foreground">{t('turns.checking')}</p>
      ) : preview.blockedBy ? (
        <p role="alert" className="text-destructive">
          {t('turns.blocked', { title: preview.blockedBy.title, file: preview.blockedBy.file })}
        </p>
      ) : preview.files.length === 0 ? (
        <p className="text-muted-foreground">{t('turns.noFiles')}</p>
      ) : (
        <div className="flex flex-col gap-1">
          <p className="text-muted-foreground">
            {t('turns.files', { count: preview.files.length })}
          </p>
          <ul className="font-mono text-xs break-all">
            {preview.files.map((file) => (
              <li key={file}>{file}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="outline" onClick={onClose}>
          {t('dialogs.cancel')}
        </Button>
        <Button
          size="sm"
          variant="destructive"
          disabled={busy || preview === undefined || preview.blockedBy !== undefined}
          onClick={() => void rewind()}
        >
          <Undo2 />
          {t('turns.rewind')}
        </Button>
      </div>
    </section>
  );
}

/**
 * A task's turns as a timeline: each message, its operations and the files it changed. Replay steps through a turn's
 * operations; rewind puts the files and the conversation back as a turn left them.
 */
export function TaskTurns({ task }: { task: TaskView }) {
  const turnModel = useInjection(Turns);
  const { t, i18n } = useTranslation();
  const store = useInjection(OfficeStore);
  // The conversation tab follows the transcript first; the turns read what is there.
  const entries = useOfficeState().transcripts[task.id] ?? [];
  const [replaying, setReplaying] = useState<number>();
  const [rewinding, setRewinding] = useState<number>();

  useEffect(() => {
    void store.openTranscript(task.id);
  }, [store, task.id]);

  const turns = turnModel.turnsOf(entries, task.checkpoints);
  const rewindable = turnModel.canRewind(task);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 sm:p-5">
      <p className="text-xs text-muted-foreground">
        {t(task.worktree || task.copy ? 'turns.hintWorktree' : 'turns.hintFolder')}
      </p>
      {turns.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <History className="size-4" />
          {t('turns.none')}
        </p>
      ) : (
        <ol className="flex flex-col gap-3 border-l pl-4">
          {turns.map((turn) => (
            <li
              key={turn.message.id}
              aria-label={t('turns.turn', { number: turn.number })}
              className="flex flex-col gap-1.5"
            >
              <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">
                  {t('turns.turn', { number: turn.number })}
                </span>
                {new Date(turn.message.at).toLocaleString(i18n.language, {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })}
                <span>{t('turns.operations', { count: turn.operations.length })}</span>
                {turn.files.length > 0 && (
                  <span>{t('turns.changed', { count: turn.files.length })}</span>
                )}
              </p>
              <p className="line-clamp-2 text-sm whitespace-pre-wrap">{turn.message.text}</p>
              <div className="flex flex-wrap gap-1">
                {turn.operations.length > 0 && (
                  <Button size="sm" variant="ghost" onClick={() => setReplaying(turn.number)}>
                    <Play />
                    {t('turns.replay')}
                  </Button>
                )}
                {turn.checkpoint && rewindable && (
                  <Button size="sm" variant="ghost" onClick={() => setRewinding(turn.number)}>
                    <Undo2 />
                    {t('turns.rewindHere')}
                  </Button>
                )}
              </div>
              {replaying === turn.number && (
                <Replay turn={turn} onClose={() => setReplaying(undefined)} />
              )}
              {rewinding === turn.number && (
                <RewindConfirm task={task} turn={turn} onClose={() => setRewinding(undefined)} />
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
