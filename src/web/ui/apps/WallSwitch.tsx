import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import type { AppView } from '#shared/contract/OfficeSnapshot';

import { MAX_WALL_SCREENS, wallFull } from '../../domain/models/Apps';
import { useCommand, useSnapshot } from '../app/OfficeHooks';
import { Switch } from '../components/primitives/switch';

/**
 * Whether the app hangs on the floor's wall as a screen. When the wall is full, an app not on it cannot be hung and the
 * hint says why.
 */
export function WallSwitch({ app, floorId }: { app: AppView; floorId: string }) {
  const { t } = useTranslation();
  const id = useId();
  const run = useCommand();
  const snapshot = useSnapshot();
  const [sending, setSending] = useState(false);
  const onWall = app.wallFloors?.includes(floorId) === true;
  const blocked = !onWall && wallFull(snapshot, floorId);
  const change = async (on: boolean) => {
    setSending(true);
    try {
      await run('apps.setOnWall', { appId: app.id, floorId, onWall: on });
    } catch {
      toast.error(t('apps.wall.failed'));
    } finally {
      setSending(false);
    }
  };
  return (
    <div className="flex items-start gap-3">
      <Switch
        id={id}
        checked={onWall}
        disabled={blocked || sending}
        aria-describedby={`${id}-hint`}
        onCheckedChange={(on) => void change(on)}
        className="mt-0.5"
      />
      <div className="flex min-w-0 flex-col">
        <label htmlFor={id} className="text-sm font-medium">
          {t('apps.wall.show')}
        </label>
        <span id={`${id}-hint`} className="text-xs text-muted-foreground">
          {blocked ? t('apps.wall.showFull', { max: MAX_WALL_SCREENS }) : t('apps.wall.showHint')}
        </span>
      </div>
    </div>
  );
}
