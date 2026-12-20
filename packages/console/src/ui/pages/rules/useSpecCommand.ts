import type { CommandInput, CommandName } from '@cubo/contract/contract/Commands';
import { useInjection } from '@jsfsi-core/ts-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { failureMessage } from '../../components/failures/failureMessage';

/**
 * Runs a spec command and keeps why the office refused it, in the reader's words, for the place that asked to show it
 * there; a refusal shown in place is not also told as a toast.
 */
export function useSpecCommand() {
  const office = useInjection(OfficeStore);
  const { t } = useTranslation();
  const [failure, setFailure] = useState<string | undefined>(undefined);

  const send = async <N extends CommandName>(name: N, input: CommandInput<N>) => {
    const [, refused] = await office.command(name, input);
    setFailure(refused ? failureMessage(refused.view, t) : undefined);
    return !refused;
  };

  return { send, failure, clear: () => setFailure(undefined) };
}
