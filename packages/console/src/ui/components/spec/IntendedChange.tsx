import type { SpecChangeView, SpecDelta, SpecScenario } from '@cubo/contract/kernel/Spec';
import { useInjection } from '@jsfsi-core/ts-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { Review } from '../../../domain/models/Review';
import { useSnapshot } from '../../app/OfficeHooks';
import { Badge } from '../primitives/badge';

const BADGE = {
  add: { variant: 'success', label: 'spec.change.added' },
  change: { variant: 'warning', label: 'spec.change.changed' },
  remove: { variant: 'destructive', label: 'spec.change.removed' },
} as const;

const OUTCOME = {
  verified: { variant: 'success', label: 'spec.change.verified' },
  failed: { variant: 'destructive', label: 'spec.change.failed' },
} as const;

/** One scenario of a delta, with what the latest check found and its evidence when marks are shown. */
function ScenarioItem({
  change,
  scenario,
  marks,
}: {
  change: SpecChangeView;
  scenario: SpecScenario;
  marks: boolean;
}) {
  const { t } = useTranslation();
  const review = useInjection(Review);
  const mark = marks ? review.scenarioMark(change, scenario.id) : undefined;
  return (
    <li className="flex flex-col gap-1 rounded bg-muted px-2 py-1 text-xs">
      <span>
        <span className="font-medium">{t('spec.whenLabel')}</span> {scenario.when}{' '}
        <span className="font-medium">{t('spec.thenLabel')}</span> {scenario.then}
      </span>
      {marks &&
        (mark ? (
          <>
            <Badge variant={OUTCOME[mark.outcome].variant} className="self-start">
              {t(OUTCOME[mark.outcome].label)}
            </Badge>
            <span className="font-mono whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
              {mark.evidence}
            </span>
          </>
        ) : (
          <Badge variant="outline" className="self-start">
            {t('spec.change.unchecked')}
          </Badge>
        ))}
    </li>
  );
}

/** What a caller puts under a delta, such as what to do with it. */
type DeltaExtra = (delta: SpecDelta) => ReactNode;

/** One delta: what it does to which requirement, in which capability, with its scenarios. */
function DeltaItem({
  change,
  delta,
  marks,
  extra,
}: {
  change: SpecChangeView;
  delta: SpecDelta;
  marks: boolean;
  extra?: DeltaExtra;
}) {
  const { t } = useTranslation();
  const selectors = useInjection(OfficeSelectors);
  const snapshot = useSnapshot();
  const capability =
    delta.kind === 'add'
      ? delta.capability
      : selectors.capabilityById(snapshot, delta.capabilityId)?.name;
  const title = delta.kind === 'remove' ? delta.base.title : delta.title;
  const badge = BADGE[delta.kind];
  return (
    <li aria-label={title} className="flex flex-col gap-1 rounded-md border bg-card px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={badge.variant}>{t(badge.label)}</Badge>
        {capability && <span className="text-xs text-muted-foreground">{capability}</span>}
      </div>
      <p className="text-sm font-medium">{title}</p>
      {delta.kind === 'add' && <p className="text-sm text-muted-foreground">{delta.statement}</p>}
      {delta.kind === 'change' && delta.statement === delta.base.statement && (
        <p className="text-sm text-muted-foreground">{delta.statement}</p>
      )}
      {delta.kind === 'change' && delta.statement !== delta.base.statement && (
        <p className="text-sm">
          <del className="text-muted-foreground">{delta.base.statement}</del>{' '}
          <span aria-hidden="true">→</span> <ins className="no-underline">{delta.statement}</ins>
        </p>
      )}
      {delta.kind === 'remove' ? (
        <p className="text-sm text-muted-foreground">{t('spec.change.why', { why: delta.why })}</p>
      ) : (
        delta.scenarios.length > 0 && (
          <ul className="flex flex-col gap-1">
            {delta.scenarios.map((scenario) => (
              <ScenarioItem key={scenario.id} change={change} scenario={scenario} marks={marks} />
            ))}
          </ul>
        )
      )}
      {extra?.(delta)}
    </li>
  );
}

/**
 * A task's intended change to its floor's spec: each delta with its badge, capability, title and statement (a change's
 * old one struck through when it differs), a removal's reason, the scenarios (with their marks and evidence when
 * `marks`), and, unless `summary` is off for a caller that shows them itself, *changed after approval* and how many
 * scenarios checks verified. `deltaExtra` puts what the caller adds under each delta.
 */
export function IntendedChange({
  change,
  marks = false,
  summary = true,
  deltaExtra,
}: {
  change: SpecChangeView;
  marks?: boolean;
  summary?: boolean;
  deltaExtra?: DeltaExtra;
}) {
  const { t } = useTranslation();
  const review = useInjection(Review);
  const tally = review.scenarioTally(change);
  return (
    <div className="flex flex-col gap-2">
      {summary && change.changedAfterApproval && (
        <Badge variant="warning" className="self-start">
          {t('spec.change.changedAfterApproval')}
        </Badge>
      )}
      <ul className="flex flex-col gap-2">
        {change.deltas.map((delta) => (
          <DeltaItem
            key={delta.id}
            change={change}
            delta={delta}
            marks={marks}
            extra={deltaExtra}
          />
        ))}
      </ul>
      {summary && tally.total > 0 && (
        <p className="text-xs text-muted-foreground">
          {t('spec.change.tally', { verified: tally.verified, count: tally.total })}
        </p>
      )}
    </div>
  );
}
