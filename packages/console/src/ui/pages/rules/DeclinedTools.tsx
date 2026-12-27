import type { ToolProposalView } from '@cubo/contract/kernel/ToolsForScripts';
import { useInjection } from '@jsfsi-core/ts-react';
import { Ban } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { Button } from '../../components/primitives/button';

/** The tools the user declined on a floor: agents do not propose them there until the user allows them again. */
export function DeclinedTools({ declined }: { declined: readonly ToolProposalView[] }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  return (
    <section aria-label={t('toolProposals.declinedTitle')} className="flex flex-col gap-2">
      <h2 className="text-sm font-medium">{t('toolProposals.declinedTitle')}</h2>
      <ul className="flex flex-col gap-2">
        {declined.map((proposal) => (
          <li
            key={proposal.id}
            className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-4 py-2"
          >
            <Ban aria-hidden className="size-4 text-muted-foreground" />
            <span className="font-mono text-sm">{proposal.tool}</span>
            <Button
              size="sm"
              variant="outline"
              className="ml-auto"
              aria-label={t('toolProposals.allowAgainOf', { tool: proposal.tool })}
              onClick={() =>
                void run('tools.allowAgain', { floorId: proposal.floorId, tool: proposal.tool })
              }
            >
              {t('toolProposals.allowAgain')}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
