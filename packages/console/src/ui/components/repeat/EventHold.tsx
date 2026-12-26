import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { Button } from '../primitives/button';

const ACTIVE = new Set(['starting', 'working', 'waiting']);

/**
 * Says a task that ran a round started by an event stays in careful mode, and offers the one way out: starting it fresh,
 * which ends its conversation (the event's text with it) after asking. Nothing for a task that never ran such a round.
 */
export function EventHold({ task }: { task: TaskView }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  if (!task.eventRound || task.status === 'closed') return null;
  const startFresh = async () => {
    setBusy(true);
    await run('tasks.startFresh', { taskId: task.id });
    setBusy(false);
    setConfirming(false);
  };

  return (
    <section
      aria-label={t('eventHold.bar')}
      className="flex flex-col gap-2 rounded-lg border border-dashed p-3 text-sm"
    >
      <div className="flex min-w-0 items-start gap-3">
        <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand" />
        <p className="text-muted-foreground">{t('eventHold.text')}</p>
      </div>
      {confirming ? (
        <fieldset
          aria-label={t('eventHold.ask')}
          className="m-0 flex flex-wrap items-center gap-2 border-0 p-0 pl-7"
        >
          <span className="text-xs">{t('eventHold.ask')}</span>
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => void startFresh()}>
            {t('eventHold.confirm')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
            {t('eventHold.keep')}
          </Button>
        </fieldset>
      ) : (
        <div className="pl-7">
          <Button
            size="sm"
            variant="outline"
            disabled={ACTIVE.has(task.status)}
            title={ACTIVE.has(task.status) ? t('eventHold.busy') : t('eventHold.hint')}
            onClick={() => setConfirming(true)}
          >
            {t('eventHold.start')}
          </Button>
        </div>
      )}
    </section>
  );
}
