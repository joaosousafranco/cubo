import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { CONFLICT_PICKS, type ConflictPick } from '@cubo/contract/kernel/Review';
import { FileWarning, FolderLock, Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { FixCommand, SharedFixWarning } from '../../components/drawer/FolderAccessCard';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';

type Review = NonNullable<TaskView['review']>;

export type Picks = Readonly<Record<string, ConflictPick>>;

/**
 * What kept a task's copy from going back to its floor: files the floor changed too, each with the user's pick of which
 * version stays, and files another program holds.
 */
export function CopyConflicts({
  review,
  name,
  picks,
  onPick,
}: {
  review: Review;
  name: string;
  picks: Picks;
  onPick: (path: string, pick: ConflictPick) => void;
}) {
  const { t } = useTranslation();
  const conflicts = review.conflicts ?? [];
  const locked = review.locked ?? [];
  const { refused } = review;
  if (conflicts.length === 0 && locked.length === 0 && !refused) return null;
  return (
    <section
      aria-label={t('review.blocked')}
      className="flex flex-col gap-3 rounded-lg border border-warning/50 p-4"
    >
      {conflicts.length > 0 && (
        <>
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <FileWarning className="size-4 text-warning" />
            {t('review.conflicts')}
          </h3>
          <p className="text-sm text-muted-foreground">{t('review.conflictsHint', { name })}</p>
          <ul className="flex flex-col gap-2">
            {conflicts.map((conflict) => (
              <li key={conflict.path} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <div className="min-w-48 flex-1">
                  <code className="font-mono text-sm break-all">{conflict.path}</code>
                  <p className="text-xs text-muted-foreground">
                    {t(`review.conflictKind.${conflict.kind}`)}
                  </p>
                </div>
                <Segmented
                  type="single"
                  aria-label={t('review.pickFor', { path: conflict.path })}
                  value={picks[conflict.path] ?? ''}
                  onValueChange={(value) => {
                    const pick = CONFLICT_PICKS.find((each) => each === value);
                    if (pick) onPick(conflict.path, pick);
                  }}
                >
                  <SegmentedItem value="floor">{t('review.keepFloor')}</SegmentedItem>
                  <SegmentedItem value="task">{t('review.takeTask', { name })}</SegmentedItem>
                </Segmented>
              </li>
            ))}
          </ul>
        </>
      )}
      {locked.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Lock className="size-4 text-warning" />
            {t('review.locked')}
          </h3>
          <p className="text-sm text-muted-foreground">{t('review.lockedHint')}</p>
          <ul aria-label={t('review.locked')} className="flex flex-col gap-0.5">
            {locked.map((path) => (
              <li key={path}>
                <code className="font-mono text-sm break-all">{path}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
      {refused && (
        <div className="flex flex-col gap-1.5">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <FolderLock className="size-4 text-warning" />
            {t('review.refused')}
          </h3>
          <ul aria-label={t('review.refused')} className="flex flex-col gap-0.5">
            {refused.paths.map((path) => (
              <li key={path}>
                <code className="font-mono text-sm break-all">{path}</code>
              </li>
            ))}
            {refused.more > 0 && (
              <li className="text-sm text-muted-foreground">
                {t('drawer.access.more', { count: refused.more })}
              </li>
            )}
          </ul>
          <p className="text-sm text-muted-foreground">
            {t(`review.refusedHint.${refused.system}`)}
          </p>
          {refused.fix && <FixCommand command={refused.fix} />}
          {refused.fix && refused.shared && <SharedFixWarning folder={refused.shared} />}
        </div>
      )}
    </section>
  );
}

/** Whether every file the floor changed too has the user's pick. */
export function allPicked(review: Review, picks: Picks): boolean {
  return (review.conflicts ?? []).every((conflict) => picks[conflict.path] !== undefined);
}
