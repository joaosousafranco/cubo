import { AlertTriangle, Check, Clock, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { FailureView } from '#shared/contract/Commands';
import type { StaffingCheckView } from '#shared/contract/OfficeSnapshot';

import { useOfficeStore } from '../app/OfficeHooks';
import { cn } from '../components/primitives/utils';
import { failureMessage } from '../failures/failureMessage';
import type { Dictionary } from '../i18n/en';

export type CheckTarget =
  | { readonly kind: 'person'; readonly staffId: string }
  | { readonly kind: 'agentType'; readonly agentTypeId: string };

export type CheckState =
  | { readonly kind: 'checking' }
  | { readonly kind: 'ready'; readonly check: StaffingCheckView }
  | { readonly kind: 'failed'; readonly failure: FailureView };

type Text = {
  readonly key: `check.${keyof Dictionary['check']}`;
  readonly params: Readonly<Record<string, string | number>>;
};

export type CheckText = {
  readonly tone: 'assign' | 'hire' | 'queue';
  readonly title: Text;
  readonly detail?: Text;
  readonly submit: Text;
};

/** What the dialog says about staffing, and what its button says. */
export function describeCheck(check: StaffingCheckView, type: string): CheckText {
  const counts = { working: check.ofTypeWorking, total: check.ofType, type };
  const { decision } = check;
  switch (decision.kind) {
    case 'assign': {
      // Everyone who could take it already works: they take this one too, in a session of its own.
      const alongside = check.ofType > 0 && check.ofTypeWorking === check.ofType;
      return {
        tone: 'assign',
        title: { key: alongside ? 'check.assignAlongside' : 'check.assign', params: { name: decision.staffName } },
        ...(check.ofType > 1 ? { detail: { key: 'check.typeCount', params: counts } } : {}),
        submit: { key: 'check.submitAssign', params: { name: decision.staffName } },
      };
    }
    case 'hire':
      return {
        tone: 'hire',
        title:
          check.ofType === 0
            ? { key: 'check.hireNoneYet', params: { type } }
            : { key: check.ofType === 1 ? 'check.hireOneWorking' : 'check.hireAllWorking', params: counts },
        detail: {
          key: decision.newDepartment ? 'check.hireWhoNewDepartment' : 'check.hireWho',
          params: { name: decision.name, type, department: decision.departmentName },
        },
        submit: { key: 'check.submitHire', params: { name: decision.name } },
      };
    case 'queue':
      return {
        tone: 'queue',
        title: { key: 'check.queueLimit', params: { working: check.peopleWorking, limit: check.limit } },
        detail: decision.staffName
          ? { key: 'check.queueWaitsFor', params: { name: decision.staffName } }
          : { key: 'check.queueWaitsForType', params: { type } },
        submit: { key: 'check.submitQueue', params: {} },
      };
  }
}

/**
 * Asks the office, while the dialog is open, who would take the task: someone free, a new hire or the queue. Asks again when
 * the choice changes or the office does.
 */
export function useStaffingCheck(floorId: string, target: CheckTarget | undefined, version: unknown): CheckState {
  const store = useOfficeStore();
  const [state, setState] = useState<CheckState>({ kind: 'checking' });
  const kind = target?.kind;
  const id = target?.kind === 'person' ? target.staffId : target?.agentTypeId;
  useEffect(() => {
    if (!kind || !id) return;
    let current = true;
    setState((previous) => (previous.kind === 'ready' ? previous : { kind: 'checking' }));
    const asked = kind === 'person' ? { kind, staffId: id } : { kind, agentTypeId: id };
    void store.checkStaffing({ floorId, target: asked }).then(([check, failure]) => {
      if (!current) return;
      setState(failure ? { kind: 'failed', failure: failure.view } : { kind: 'ready', check });
    });
    return () => {
      current = false;
    };
  }, [store, floorId, kind, id, version]);
  return state;
}

const TONES = {
  assign: { icon: Check, className: 'border-emerald-500/40 bg-emerald-500/10' },
  hire: { icon: UserPlus, className: 'border-sky-500/40 bg-sky-500/10' },
  queue: { icon: Clock, className: 'border-amber-500/40 bg-amber-500/10' },
} as const;

export function StaffingCheckPanel({ state, type }: { state: CheckState; type: string }) {
  const { t } = useTranslation();
  if (state.kind === 'checking') {
    return (
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {t('check.checking')}
      </p>
    );
  }
  if (state.kind === 'failed') {
    return (
      <div role="alert" className="flex gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
        <AlertTriangle className="size-4 shrink-0 text-destructive" />
        <p>{failureMessage(state.failure, t)}</p>
      </div>
    );
  }
  const text = describeCheck(state.check, type);
  const tone = TONES[text.tone];
  const Icon = tone.icon;
  return (
    <div
      aria-live="polite"
      data-outcome={state.check.decision.kind}
      className={cn('flex gap-3 rounded-lg border p-3 text-sm', tone.className)}
    >
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="flex flex-col gap-1">
        <p className="font-medium">{t(text.title.key, text.title.params)}</p>
        {text.detail && <p className="text-muted-foreground">{t(text.detail.key, text.detail.params)}</p>}
      </div>
    </div>
  );
}
