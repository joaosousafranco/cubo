import { DELTA_PICKS, type DeltaPick, type SpecChangeView } from '@cubo/contract/kernel/Spec';
import { useInjection } from '@jsfsi-core/ts-react';
import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Review } from '../../../domain/models/Review';
import { Badge } from '../../components/primitives/badge';
import { Segmented, SegmentedItem } from '../../components/primitives/segmented';
import { IntendedChange } from '../../components/spec/IntendedChange';

export type SpecPicks = Readonly<Record<string, DeltaPick>>;

/** The pick for an out-of-date delta: yours in this packet, or the one made before. */
function pickOf(change: SpecChangeView, picks: SpecPicks, deltaId: string): DeltaPick | undefined {
  return picks[deltaId] ?? change.picks?.[deltaId];
}

/**
 * The task's intended change to its floor's spec in a review packet: each delta with its scenarios' marks and evidence,
 * how many scenarios checks verified and *changed after approval* in the heading, and for each delta the spec moved
 * past an *Out of date* note with the user's pick of applying it anyway or skipping it.
 */
export function PacketSpec({
  change,
  picks,
  onPick,
}: {
  change: SpecChangeView;
  picks: SpecPicks;
  onPick: (deltaId: string, pick: DeltaPick) => void;
}) {
  const { t } = useTranslation();
  const review = useInjection(Review);
  const tally = review.scenarioTally(change);
  return (
    <section aria-labelledby="packet-spec" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 id="packet-spec" className="text-sm font-semibold">
          {t('review.spec.heading')}
        </h3>
        {tally.total > 0 && (
          <span className="text-xs text-muted-foreground tabular-nums">
            {t('spec.change.tally', { verified: tally.verified, count: tally.total })}
          </span>
        )}
        {change.changedAfterApproval && (
          <Badge variant="warning">{t('spec.change.changedAfterApproval')}</Badge>
        )}
      </div>
      <IntendedChange
        change={change}
        marks
        summary={false}
        deltaExtra={(delta) => {
          if (!change.outdated.includes(delta.id)) return null;
          const title = delta.kind === 'remove' ? delta.base.title : delta.title;
          return (
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md border border-warning/50 px-2 py-1.5">
              <div className="min-w-48 flex-1">
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  <TriangleAlert className="size-4 text-warning" />
                  {t('review.spec.outdated')}
                </p>
                <p className="text-xs text-muted-foreground">{t('review.spec.outdatedHint')}</p>
              </div>
              <Segmented
                type="single"
                aria-label={t('review.spec.pickFor', { title })}
                value={pickOf(change, picks, delta.id) ?? ''}
                onValueChange={(value) => {
                  const pick = DELTA_PICKS.find((each) => each === value);
                  if (pick) onPick(delta.id, pick);
                }}
              >
                <SegmentedItem value="apply">{t('review.spec.apply')}</SegmentedItem>
                <SegmentedItem value="skip">{t('review.spec.skip')}</SegmentedItem>
              </Segmented>
            </div>
          );
        }}
      />
    </section>
  );
}

/** Whether every delta the floor's spec moved past has a pick, here or from before. */
export function allSpecPicked(change: SpecChangeView | undefined, picks: SpecPicks): boolean {
  if (!change) return true;
  return change.outdated.every((deltaId) => pickOf(change, picks, deltaId) !== undefined);
}
