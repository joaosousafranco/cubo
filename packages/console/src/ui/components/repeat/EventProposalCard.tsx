import type { EventTriggerProposalView } from '@cubo/contract/kernel/EventSources';
import { useInjection } from '@jsfsi-core/ts-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useOfficeView } from '../../app/OfficeHooks';
import { Button } from '../primitives/button';
import { Input } from '../primitives/input';
import { Label } from '../primitives/label';
import { everyText } from './repeatText';

/** The types typed: each trimmed, none empty. */
function typesOf(text: string): string[] {
  return text
    .split(',')
    .map((type) => type.trim())
    .filter((type) => type !== '');
}

/**
 * What an agent proposes for an automation, waiting for the user: to start on a source's events (they choose the types),
 * or to change what an automation that starts on events does. Nothing but these buttons decides it.
 */
export function EventProposalCard({ proposal }: { proposal: EventTriggerProposalView }) {
  const { t } = useTranslation();
  const { approveEventProposal, declineEventProposal } = useInjection(OfficeStore);
  const sourceName = useOfficeView(
    (snapshot) => snapshot.eventSources.find((source) => source.id === proposal.sourceId)?.name,
  );
  const taskTitle = useOfficeView(
    (snapshot) => snapshot.tasks.find((task) => task.id === proposal.taskId)?.title,
  );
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
      {trigger && (
        <p>{t('proposal.source', { name: sourceName ?? t('proposal.removedSource') })}</p>
      )}
      <div className="flex flex-col gap-1">
        <p className="text-xs text-muted-foreground">
          {t(trigger ? 'proposal.agentSays' : 'proposal.agentAsks')}
        </p>
        <p className="break-words whitespace-pre-wrap">{proposal.instruction}</p>
        {proposal.check && (
          <pre className="max-h-32 overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap">
            {proposal.check}
          </pre>
        )}
        {proposal.everySeconds !== undefined && (
          <p className="text-xs text-muted-foreground">
            {t('proposal.every', { every: everyText(proposal.everySeconds, t) })}
          </p>
        )}
      </div>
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
