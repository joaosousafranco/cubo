import {
  EVENT_ROUNDS_PER_HOUR,
  type EventTriggerProposalView,
} from '@cubo/contract/kernel/EventSources';
import { OfficeClock } from '@cubo/contract/kernel/OfficeClock';
import { useInjection } from '@jsfsi-core/ts-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Apps } from '../../../domain/models/Apps';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { Button } from '../primitives/button';
import { Input } from '../primitives/input';
import { Label } from '../primitives/label';
import { hoursText, scheduleText } from './repeatText';

/** The types typed: each trimmed, none empty. */
function typesOf(text: string): string[] {
  return text
    .split(',')
    .map((type) => type.trim())
    .filter((type) => type !== '');
}

/** Everything approving a proposal sets up: what runs, when, and which events start it. */
function ProposedPlan({ proposal }: { proposal: EventTriggerProposalView }) {
  const { t, i18n } = useTranslation();
  const officeClock = useInjection(OfficeClock);
  const floorApps = useInjection(Apps);
  const snapshot = useSnapshot();
  const { instruction, check, hours, onEvent } = proposal.runs;
  const task = snapshot.tasks.find((one) => one.id === proposal.taskId);
  const source = snapshot.eventSources.find((one) => one.id === onEvent?.sourceId);
  const trigger = proposal.kind === 'trigger';
  const checkTitle = (ruleId: string) => snapshot.rules.find((rule) => rule.id === ruleId)?.title;
  const stepLabel = (appId: string, command: string) =>
    task &&
    floorApps
      .appSteps(snapshot, task.floorId, true)
      .find((step) => step.key === `${appId}/${command}`)?.label;
  const conditions = (onEvent?.conditions ?? [])
    .map(({ field, op, value }) =>
      t('proposal.condition', {
        field,
        op: t(`automations.condition.${op}`),
        value,
        interpolation: { escapeValue: false },
      }),
    )
    .join('; ');
  const fields = (onEvent?.fields ?? []).join(', ');
  const lines = [
    scheduleText(proposal.runs, checkTitle, stepLabel, t),
    hours && t('proposal.hours', { hours: hoursText(hours, officeClock, i18n.language, t) }),
    t('proposal.source', { name: source?.name ?? t('proposal.removedSource') }),
    ...(trigger
      ? []
      : [
          t('proposal.typesNow', { types: onEvent?.types.join(', ') }),
          conditions ? t('proposal.conditions', { conditions }) : t('proposal.noConditions'),
          fields ? t('proposal.fieldsNow', { fields }) : t('proposal.noFields'),
          t('proposal.roundsPerHour', { n: onEvent?.roundsPerHour ?? EVENT_ROUNDS_PER_HOUR }),
        ]),
  ];

  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs text-muted-foreground">
        {t(trigger ? 'proposal.eachRound' : 'proposal.agentAsks')}
      </p>
      <p className="break-words whitespace-pre-wrap">{instruction}</p>
      <p className="text-xs text-muted-foreground">
        {t(check ? 'proposal.check' : 'proposal.noCheck')}
      </p>
      {check && (
        <pre className="max-h-32 overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap">
          {check}
        </pre>
      )}
      <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground break-words">
        {lines.map((line) => line && <li key={line}>{line}</li>)}
      </ul>
    </div>
  );
}

/**
 * What an agent proposes for an automation, waiting for the user: to start on a source's events (they choose the types),
 * or to change what an automation that starts on events does. Nothing but these buttons decides it.
 */
export function EventProposalCard({ proposal }: { proposal: EventTriggerProposalView }) {
  const { t } = useTranslation();
  const { approveEventProposal, declineEventProposal } = useInjection(OfficeStore);
  const taskTitle = useSnapshot().tasks.find((task) => task.id === proposal.taskId)?.title;
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const typesId = useId();
  const trigger = proposal.kind === 'trigger';
  const types = typesOf(typed);

  const decide = async (decision: () => Promise<unknown>) => {
    setBusy(true);
    await decision();
    setBusy(false);
  };

  return (
    <section
      aria-label={t(trigger ? 'proposal.startTitle' : 'proposal.changeTitle')}
      className="flex flex-col gap-2 text-sm"
    >
      <p className="font-medium">{t(trigger ? 'proposal.startTitle' : 'proposal.changeTitle')}</p>
      {taskTitle && <p className="text-xs text-muted-foreground break-words">{taskTitle}</p>}
      <ProposedPlan proposal={proposal} />
      {trigger && (
        <div className="flex flex-col gap-1">
          <Label htmlFor={typesId}>{t('proposal.types')}</Label>
          <Input
            id={typesId}
            value={typed}
            placeholder={t('proposal.typesHint')}
            onChange={(event) => setTyped(event.target.value)}
            className="h-8 text-sm"
          />
          <p className="text-xs text-muted-foreground">{t('proposal.fields')}</p>
          <p className="text-xs text-muted-foreground">{t('proposal.careful')}</p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          data-action="allow"
          disabled={busy || (trigger && types.length === 0)}
          onClick={() => void decide(() => approveEventProposal(proposal.id, trigger ? types : []))}
        >
          {t('proposal.approve')}
        </Button>
        <Button
          size="sm"
          variant="outline"
          data-action="deny"
          disabled={busy}
          onClick={() => void decide(() => declineEventProposal(proposal.id))}
        >
          {t('proposal.decline')}
        </Button>
      </div>
    </section>
  );
}
