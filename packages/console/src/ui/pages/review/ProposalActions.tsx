import type { ProposalKind } from '@cubo/contract/kernel/LibraryProposals';
import { Check, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/primitives/button';
import { useSpecCommand } from '../rules/useSpecCommand';

/**
 * Keep or drop a proposal. A refusal (someone still works as the type, the name is taken) is told in place, and the
 * buttons are free again.
 */
export function ProposalActions({
  kind,
  id,
  name,
}: {
  kind: ProposalKind;
  id: string;
  name: string;
}) {
  const { t } = useTranslation();
  const { send, failure, clear } = useSpecCommand();
  const [busy, setBusy] = useState(false);

  const decide = async (command: 'libraryProposals.keep' | 'libraryProposals.drop') => {
    setBusy(true);
    clear();
    await send(command, { kind, id });
    setBusy(false);
  };

  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button
        size="sm"
        disabled={busy}
        aria-label={t('proposals.keepNamed', { name })}
        onClick={() => void decide('libraryProposals.keep')}
      >
        <Check aria-hidden />
        {t('proposals.keep')}
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        aria-label={t('proposals.dropNamed', { name })}
        onClick={() => void decide('libraryProposals.drop')}
      >
        <Trash2 aria-hidden />
        {t('proposals.drop')}
      </Button>
      {failure && (
        <p role="alert" className="basis-full text-xs text-destructive">
          {failure}
        </p>
      )}
    </div>
  );
}
