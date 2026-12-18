import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { RotateCcw } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { Button } from '../../components/primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/primitives/dialog';
import { useSnapshot } from '../OfficeHooks';

/** Tasks the office stopped by shutting down while they ran, the longest stopped first. */
export function interruptedTasks(tasks: readonly TaskView[]): TaskView[] {
  return tasks
    .filter((task) => task.status === 'stopped' && task.interruptedAt !== undefined)
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
}

/**
 * When the user comes in and the office had stopped tasks by shutting down while they ran, it lists them, each by who
 * works on it and its short title, to restart them all or one by one. Once put off, it asks again only for tasks stopped
 * later.
 */
export function InterruptedTasks() {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const { run } = useInjection(OfficeStore);
  const [putOff, setPutOff] = useState<ReadonlySet<string>>(new Set());
  const content = useRef<HTMLDivElement>(null);
  const interrupted = interruptedTasks(snapshot.tasks);
  const open = interrupted.some((task) => !putOff.has(task.id));
  const later = () => setPutOff(new Set([...putOff, ...interrupted.map((task) => task.id)]));
  const restart = (task: TaskView) => run('tasks.restart', { taskId: task.id });
  const who = (task: TaskView) =>
    selectors.personById(snapshot, task.staffId)?.name ??
    selectors.agentTypeById(snapshot, task.agentTypeId)?.title ??
    task.agentTypeId;

  return (
    <Dialog open={open} onOpenChange={(opened) => !opened && later()}>
      <DialogContent
        ref={content}
        className="outline-none sm:max-w-md"
        // It opens by itself as the page loads: focus rests on the dialog, not on the first task's Restart as if picked.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          content.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('restartTasks.title')}</DialogTitle>
          <DialogDescription>
            {t('restartTasks.description', { count: interrupted.length })}
          </DialogDescription>
        </DialogHeader>
        <ul
          aria-label={t('restartTasks.list')}
          className="flex max-h-[50vh] flex-col divide-y overflow-y-auto"
        >
          {interrupted.map((task) => (
            <li key={task.id} className="flex items-center gap-3 py-2">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">{who(task)}</span>
                <span className="truncate text-xs text-muted-foreground">{task.title}</span>
              </span>
              <Button
                size="sm"
                variant="outline"
                aria-label={t('restartTasks.restartOne', { title: task.title, name: who(task) })}
                onClick={() => void restart(task)}
              >
                <RotateCcw />
                {t('restartTasks.restart')}
              </Button>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="ghost" onClick={later}>
            {t('restartTasks.later')}
          </Button>
          <Button
            onClick={async () => {
              for (const task of interrupted) await restart(task);
            }}
          >
            <RotateCcw />
            {t('restartTasks.all')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
