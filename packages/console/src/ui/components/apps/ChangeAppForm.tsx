import type { AppView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { WandSparkles } from 'lucide-react';
import { type FormEvent, useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { StartedTasks } from '../../../domain/models/StartedTasks';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { Button } from '../primitives/button';
import { Label } from '../primitives/label';
import { Textarea } from '../primitives/textarea';

/**
 * Changes an app as the user asks: a task on the app's floor whose person edits its folder and installs it again. Opens
 * that task once the office shows it, the same way creating an app does.
 */
export function ChangeAppForm({
  app,
  floorName,
  onDone,
}: {
  app: AppView;
  floorName: string;
  onDone: () => void;
}) {
  const startedTasks = useInjection(StartedTasks);
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const navigate = useNavigate();
  const snapshot = useSnapshot();
  const id = useId();
  const [request, setRequest] = useState('');
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState<string>();

  useEffect(() => {
    if (!started || !snapshot.tasks.some((task) => task.id === started)) return;
    void navigate(`/floors/${app.floorId}/tasks/${started}`);
    onDone();
  }, [started, snapshot.tasks, app.floorId, navigate, onDone]);

  const change = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const [answer] = await run('apps.change', { appId: app.id, request: request.trim() });
    const taskId = startedTasks.startedTaskId(answer);
    if (taskId) setStarted(taskId);
    else setBusy(false);
  };

  return (
    <form
      onSubmit={change}
      aria-label={t('apps.change.title', { name: app.title })}
      className="flex flex-col gap-2 rounded-md border bg-muted/30 p-3"
    >
      <Label htmlFor={id}>{t('apps.change.request')}</Label>
      <Textarea
        id={id}
        value={request}
        maxLength={4000}
        onChange={(event) => setRequest(event.target.value)}
        className="min-h-20"
      />
      <p className="text-xs text-muted-foreground">{t('apps.change.hint', { floor: floorName })}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onDone}>
          {t('dialogs.cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={busy || !request.trim()}>
          <WandSparkles />
          {busy ? t('apps.change.changing') : t('apps.change.submit')}
        </Button>
      </div>
    </form>
  );
}
