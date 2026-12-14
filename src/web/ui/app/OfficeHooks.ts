import type { Result } from '@jsfsi-core/ts-crossplatform';
import { useCallback, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import type { CommandInput, CommandName } from '#shared/contract/Commands';
import type { OfficeSnapshot } from '#shared/contract/OfficeSnapshot';

import type { OfficeFailure } from '../../domain/models/OfficeFailure';
import type { OfficeState } from '../../domain/models/OfficeState';
import { OfficeStore } from '../../domain/services/OfficeStore';
import { failureMessage } from '../failures/failureMessage';
import { useInjection } from '../ioc/IoC';

export function useOfficeStore(): OfficeStore {
  return useInjection(OfficeStore);
}

export function useOfficeState(): OfficeState {
  const store = useOfficeStore();
  return useSyncExternalStore(store.subscribe, store.getState);
}

/** The office snapshot; only used below the shell, which waits for the first one. */
export function useSnapshot(): OfficeSnapshot {
  const { snapshot } = useOfficeState();
  if (!snapshot) throw new Error('useSnapshot needs the office to be loaded.');
  return snapshot;
}

export type RunCommand = <N extends CommandName>(
  name: N,
  input: CommandInput<N>,
) => Promise<Result<unknown, OfficeFailure>>;

/** Runs a command and tells the reader, in their words, when the office refuses it. */
export function useCommand(): RunCommand {
  const store = useOfficeStore();
  const { t } = useTranslation();
  return useCallback(
    async (name, input) => {
      const result = await store.command(name, input);
      const [, failure] = result;
      if (failure) toast.error(failureMessage(failure.view, t));
      return result;
    },
    [store, t],
  );
}
