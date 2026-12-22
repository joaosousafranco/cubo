import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { Clock, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { Button } from '../primitives/button';

const WORKING = new Set(['starting', 'working', 'waiting']);

/**
 * The messages waiting in a task's queue, each with why it waits and a way to take it back before it goes. Cancelling
 * names the place and the text, so a message that went meanwhile is refused instead of taking another one back.
 */
export function QueuedMessages({ task, personName }: { task: TaskView; personName: string }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  if (task.queuedMessages.length === 0) return null;
  const why = WORKING.has(task.status)
    ? t('drawer.queuedWhyWorking', { name: personName })
    : t('drawer.queuedWhyLimit');
  return (
    <ul aria-label={t('drawer.queuedList')} className="flex flex-col gap-1.5">
      {task.queuedMessages.map((text, index) => (
        <li
          // The same words can wait twice, so the place is the row's identity: a queue is ordered and a message has no id.
          // biome-ignore lint/suspicious/noArrayIndexKey: see above
          key={`${index}-${text}`}
          className="flex items-start gap-2 rounded-md border border-dashed bg-muted/40 px-2.5 py-1.5 text-sm"
        >
          <Clock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 [overflow-wrap:anywhere]">{text}</p>
            <p className="text-xs text-muted-foreground">
              {t('drawer.queuedLabel')} · {why}
            </p>
          </div>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-6 shrink-0"
            aria-label={t('drawer.queuedCancel')}
            onClick={() => void run('tasks.unqueue', { taskId: task.id, index, text })}
          >
            <X />
          </Button>
        </li>
      ))}
    </ul>
  );
}
