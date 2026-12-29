import {
  EVENT_ROUNDS_PER_HOUR,
  type EventTrigger,
  type EventTriggerProposalView,
} from '@cubo/contract/kernel/EventSources';
import { OfficeClock } from '@cubo/contract/kernel/OfficeClock';
import { PlainTexts } from '@cubo/contract/kernel/PlainTexts';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { useInjection } from '@jsfsi-core/ts-react';
import type { TFunction } from 'i18next';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Apps } from '../../../domain/models/Apps';
import { CommandTexts } from '../../../domain/models/CommandTexts';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useSnapshot } from '../../app/OfficeHooks';
import { Badge } from '../primitives/badge';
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

/** A proposal that took another's place cannot be approved for this long, so it is not approved in place of that one. */
export const UPDATED_APPROVE_DELAY_MS = 1500;

/**
 * The whole command, however long, left to right in the order it is written: right-to-left letters are not reordered, and
 * what would not show is named where it stands.
 */
function Command({ command }: { command: string }) {
  const { t } = useTranslation();
  const texts = useInjection(CommandTexts);
  return (
    <pre
      dir="ltr"
      className="rounded-md bg-muted p-2 font-mono text-xs break-all whitespace-pre-wrap [unicode-bidi:bidi-override]"
    >
      {texts.parts(command).map((part, at) =>
        part.kind === 'text' ? (
          part.text
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed text never move
          <mark key={at} className="rounded-sm bg-warning/30 text-foreground">
            {part.kind === 'char'
              ? `⟨${part.code}⟩`
              : t(`proposal.${part.kind}`, { n: part.count })}
          </mark>
        ),
      )}
    </pre>
  );
}

/** What approving a move to another source takes away: the source the automation has, and its conditions and fields. */
function Replaced({ proposal }: { proposal: EventTriggerProposalView }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const current = snapshot.tasks.find((one) => one.id === proposal.taskId)?.repeat?.onEvent;
  if (!current || current.sourceId === proposal.runs.onEvent?.sourceId) return null;
  const source = snapshot.eventSources.find((one) => one.id === current.sourceId);
  const conditions = conditionsText(current, t);
  const fields = (current.fields ?? []).join(', ');
  return (
    <div className="flex flex-col gap-0.5 text-xs break-words">
      <p className="font-medium">
        {t('proposal.replaces', { name: source?.name ?? t('proposal.removedSource') })}
      </p>
      {conditions && <p>{t('proposal.droppedConditions', { conditions })}</p>}
      {fields && <p>{t('proposal.droppedFields', { fields })}</p>}
    </div>
  );
}

function conditionsText(onEvent: EventTrigger | undefined, t: TFunction): string {
  return (onEvent?.conditions ?? [])
    .map(({ field, op, value }) =>
      t('proposal.condition', {
        field,
        op: t(`automations.condition.${op}`),
        value,
        interpolation: { escapeValue: false },
      }),
    )
    .join('; ');
}

/** Everything approving a proposal sets up: what runs, when, and which events start it. */
function ProposedPlan({ proposal }: { proposal: EventTriggerProposalView }) {
  const { t, i18n } = useTranslation();
  const officeClock = useInjection(OfficeClock);
  const floorApps = useInjection(Apps);
  const texts = useInjection(PlainTexts);
  const written = useInjection(WrittenOutTexts);
  const snapshot = useSnapshot();
  const { instruction, check, hours, onEvent } = proposal.runs;
  const task = snapshot.tasks.find((one) => one.id === proposal.taskId);
  const source = snapshot.eventSources.find((one) => one.id === onEvent?.sourceId);
  const trigger = proposal.kind === 'trigger';
  // A move, and a change that leaves the words alone, keep the instruction the automation has: the user may have written it.
  const kept = trigger
    ? task?.repeat?.onEvent !== undefined
    : task?.repeat?.instruction.trim() === instruction.trim();
  const label = kept
    ? 'proposal.eachRoundKept'
    : trigger
      ? 'proposal.eachRound'
      : 'proposal.agentAsks';
  const checkTitle = (ruleId: string) => snapshot.rules.find((rule) => rule.id === ruleId)?.title;
  const stepLabel = (appId: string, command: string) =>
    task &&
    floorApps
      .appSteps(snapshot, task.floorId, true)
      .find((step) => step.key === `${appId}/${command}`)?.label;
  const conditions = conditionsText(onEvent, t);
  const fields = (onEvent?.fields ?? []).join(', ');
  const lines = [
    scheduleText(proposal.runs, checkTitle, stepLabel, t, written),
    hours && t('proposal.hours', { hours: hoursText(hours, officeClock, i18n.language, t) }),
    t('proposal.source', { name: source?.name ?? t('proposal.removedSource') }),
    ...(trigger
      ? [
          onEvent?.roundsPerHour !== undefined &&
            t('proposal.roundsPerHour', { n: onEvent.roundsPerHour }),
        ]
      : [
          t('proposal.typesNow', { types: onEvent?.types.join(', ') }),
          conditions ? t('proposal.conditions', { conditions }) : t('proposal.noConditions'),
          fields ? t('proposal.fieldsNow', { fields }) : t('proposal.noFields'),
          t('proposal.roundsPerHour', { n: onEvent?.roundsPerHour ?? EVENT_ROUNDS_PER_HOUR }),
        ]),
  ];

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="text-xs text-muted-foreground">
        {t(check ? 'proposal.check' : 'proposal.noCheck')}
      </p>
      {check && <Command command={check} />}
      <fieldset className="min-w-0 rounded-md border border-dashed bg-muted/40 px-3 py-2">
        <legend className="px-1 text-xs font-medium text-muted-foreground">{t(label)}</legend>
        <p className="break-words whitespace-pre-wrap">{texts.clean(instruction)}</p>
      </fieldset>
      {texts.hidesInWords(instruction) && (
        <p className="text-xs text-warning">{t('proposal.hidden')}</p>
      )}
      <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground break-words">
        {lines.map((line) => line && <li key={line}>{line}</li>)}
      </ul>
      {trigger && <Replaced proposal={proposal} />}
    </div>
  );
}

/**
 * What an agent proposes for an automation, waiting for the user: to start on a source's events (they choose the types),
 * or to change what an automation that starts on events does. Nothing but these buttons decides it: Approve carries no
 * `data-action`, so no key of a list approves it.
 */
export function EventProposalCard({ proposal }: { proposal: EventTriggerProposalView }) {
  const { t } = useTranslation();
  const { approveEventProposal, declineEventProposal } = useInjection(OfficeStore);
  const taskTitle = useSnapshot().tasks.find((task) => task.id === proposal.taskId)?.title;
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  // Every list keys its cards by the proposal's id, so one that replaces another starts here anew.
  const [settling, setSettling] = useState(proposal.updated === true);
  useEffect(() => {
    if (!settling) return;
    const timer = setTimeout(() => setSettling(false), UPDATED_APPROVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [settling]);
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
      <p className="flex flex-wrap items-center gap-2 font-medium">
        {t(trigger ? 'proposal.startTitle' : 'proposal.changeTitle')}
        {proposal.updated && <Badge variant="warning">{t('proposal.updated')}</Badge>}
      </p>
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
          disabled={busy || settling || (trigger && types.length === 0)}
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
