import { useInjection } from '@jsfsi-core/ts-react';
import { FolderOpen, Sparkles } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { StartedTasks } from '../../../domain/models/StartedTasks';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { Button } from '../primitives/button';
import { Label } from '../primitives/label';
import { NativeSelect } from '../primitives/select';
import { Textarea } from '../primitives/textarea';
import { cn } from '../primitives/utils';
import { GlobalSwitch } from './GlobalSwitch';

/**
 * Makes an app from the user's description: a task on the floor whose person writes it and puts it there. Opens that task
 * once the office shows it, so the user sees it made. With `onFolder`, it offers installing from a folder with an APP.md,
 * the other way in.
 */
export function CreateAppForm({
  floorId: chosen,
  onDone,
  onFolder,
  className,
}: {
  /** The floor it starts on; the user can pick another. */
  floorId: string | undefined;
  onDone: () => void;
  onFolder?: () => void;
  className?: string;
}) {
  const startedTasks = useInjection(StartedTasks);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const navigate = useNavigate();
  const snapshot = useSnapshot();
  const [request, setRequest] = useState('');
  const [floorId, setFloorId] = useState(chosen ?? '');
  const [global, setGlobal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState<string>();

  useEffect(() => {
    if (!started || !snapshot.tasks.some((task) => task.id === started)) return;
    void navigate(`/floors/${floorId}/tasks/${started}`);
    onDone();
  }, [started, snapshot.tasks, floorId, navigate, onDone]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const [answer] = await run('apps.create', {
      floorId,
      request: request.trim(),
      ...(global ? { global } : {}),
    });
    const taskId = startedTasks.startedTaskId(answer);
    if (taskId) setStarted(taskId);
    else setBusy(false);
  };

  return (
    <form
      onSubmit={create}
      aria-label={t('apps.add')}
      className={cn('flex flex-col gap-3 rounded-lg border bg-card p-4', className)}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="app-request">{t('apps.create.request')}</Label>
        <Textarea
          id="app-request"
          value={request}
          maxLength={4000}
          placeholder={t('apps.create.placeholder')}
          onChange={(event) => setRequest(event.target.value)}
          className="min-h-24"
        />
        <p className="text-xs text-muted-foreground">{t('apps.create.hint')}</p>
      </div>
      <GlobalSwitch checked={global} hint={t('apps.create.globalHint')} onChange={setGlobal} />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="app-floor">
          {t(global ? 'apps.create.floorGlobal' : 'apps.create.floor')}
        </Label>
        <NativeSelect
          id="app-floor"
          value={floorId}
          onChange={(event) => setFloorId(event.target.value)}
        >
          {snapshot.floors.map((floor) => (
            <option key={floor.id} value={floor.id}>
              {floor.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {onFolder && (
          <Button
            type="button"
            variant="link"
            size="sm"
            className="mr-auto px-0"
            onClick={onFolder}
          >
            <FolderOpen />
            {t('apps.create.fromFolder')}
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onDone}>
          {t('dialogs.cancel')}
        </Button>
        <Button type="submit" disabled={busy || !floorId || !request.trim()}>
          <Sparkles />
          {busy ? t('apps.create.creating') : t('apps.create.submit')}
        </Button>
      </div>
    </form>
  );
}
