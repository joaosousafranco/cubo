import type { VisitorView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { DoorOpen, LogIn, RefreshCw, UserRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { StartedTasks } from '../../../domain/models/StartedTasks';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { Badge } from '../../components/primitives/badge';
import { Button } from '../../components/primitives/button';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/primitives/popover';
import { NativeSelect } from '../../components/primitives/select';

/** A visitor: what it is doing, on which harness and when it was last active, and "Move in" as a type of its harness. */
function VisitorRow({ visitor }: { visitor: VisitorView }) {
  const selectors = useInjection(OfficeSelectors);
  const startedTasks = useInjection(StartedTasks);
  const { t, i18n } = useTranslation();
  const snapshot = useSnapshot();
  const { run } = useInjection(OfficeStore);
  const navigate = useNavigate();
  const types = selectors
    .listedTypes(snapshot, visitor.floorId)
    .filter((type) => type.harnessId === visitor.harnessId);
  const [typeId, setTypeId] = useState(types[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const harness = selectors.harnessById(snapshot, visitor.harnessId)?.name ?? visitor.harnessId;
  const title = visitor.title ?? t('visitors.untitled');
  const moveIn = async () => {
    setBusy(true);
    const [answer] = await run('visitors.moveIn', {
      floorId: visitor.floorId,
      sessionId: visitor.sessionId,
      agentTypeId: typeId,
    });
    setBusy(false);
    const taskId = startedTasks.startedTaskId(answer);
    if (taskId) void navigate(`/floors/${visitor.floorId}/tasks/${taskId}`);
  };
  return (
    <li aria-label={title} className="flex flex-col gap-1.5 rounded-md border p-2 text-xs">
      <div className="flex items-start gap-2">
        <UserRound className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{title}</p>
          <p className="text-muted-foreground">
            {t('visitors.on', { harness })}
            {visitor.updatedAt &&
              ` · ${t('visitors.lastActive', {
                when: new Date(visitor.updatedAt).toLocaleString(i18n.language, {
                  dateStyle: 'short',
                  timeStyle: 'short',
                }),
              })}`}
          </p>
        </div>
      </div>
      {!visitor.canMoveIn ? (
        <p className="text-muted-foreground">{t('visitors.cannot')}</p>
      ) : types.length === 0 ? (
        <p className="text-muted-foreground">{t('visitors.noType', { harness })}</p>
      ) : (
        <div className="flex items-center gap-2">
          <NativeSelect
            aria-label={t('visitors.as')}
            value={typeId}
            onChange={(event) => setTypeId(event.target.value)}
            className="h-8 min-w-0 flex-1 text-xs"
          >
            {types.map((type) => (
              <option key={type.id} value={type.id}>
                {type.title}
              </option>
            ))}
          </NativeSelect>
          <Button size="sm" disabled={busy} onClick={() => void moveIn()}>
            <LogIn />
            {busy ? t('visitors.movingIn') : t('visitors.moveIn')}
          </Button>
        </div>
      )}
    </li>
  );
}

/** Who is at the door, each with "Move in", and a way to look again: the same in every look of the floor. */
export function VisitorsList({
  visitors,
  looking,
  onLookAgain,
}: {
  visitors: readonly VisitorView[];
  looking: boolean;
  onLookAgain: () => Promise<void>;
}) {
  const { t } = useTranslation();
  return (
    <>
      <div>
        <h3 className="text-sm font-semibold">{t('visitors.heading')}</h3>
        <p className="text-xs text-muted-foreground">{t('visitors.hint')}</p>
      </div>
      <ul
        aria-label={t('visitors.heading')}
        className="flex max-h-80 flex-col gap-2 overflow-y-auto"
      >
        {visitors.map((visitor) => (
          <VisitorRow key={`${visitor.harnessId}/${visitor.sessionId}`} visitor={visitor} />
        ))}
      </ul>
      <Button
        size="sm"
        variant="ghost"
        className="self-start"
        disabled={looking}
        onClick={() => void onLookAgain()}
      >
        <RefreshCw />
        {t('visitors.lookAgain')}
      </Button>
    </>
  );
}

/**
 * The floor's entrance: sessions started outside the office in the floor's folder wait there as visitors, read only and
 * taking no slot. Opening the floor looks at the door; a visitor can move in as an office task.
 */
export function EntranceVisitors({ floorId }: { floorId: string }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const { run } = useInjection(OfficeStore);
  const [looking, setLooking] = useState(false);
  const visitors = snapshot.visitors.filter((visitor) => visitor.floorId === floorId);

  // The office asks its harnesses at most once a minute, so looking whenever the floor opens costs little.
  useEffect(() => {
    void run('visitors.look', { floorId });
  }, [run, floorId]);

  const lookAgain = async () => {
    setLooking(true);
    await run('visitors.look', { floorId, again: true });
    setLooking(false);
  };
  if (visitors.length === 0) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" className="self-start bg-card shadow-sm">
          <DoorOpen />
          {t('visitors.button')}
          <Badge variant="secondary">{visitors.length}</Badge>
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="flex w-96 flex-col gap-3">
        <VisitorsList visitors={visitors} looking={looking} onLookAgain={lookAgain} />
      </PopoverContent>
    </Popover>
  );
}
