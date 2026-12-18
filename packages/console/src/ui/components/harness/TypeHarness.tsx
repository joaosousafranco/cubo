import type { AgentTypeView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { useTranslation } from 'react-i18next';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { useSnapshot } from '../../app/OfficeHooks';

/** The harness a type's people run on, by name; a type on any harness says so, with the office's it follows today. */
export function TypeHarness({ type }: { type: Pick<AgentTypeView, 'harnessId' | 'anyHarness'> }) {
  const selectors = useInjection(OfficeSelectors);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const name = selectors.harnessById(snapshot, type.harnessId)?.name ?? type.harnessId;
  return <>{type.anyHarness ? t('agentTypes.anyHarness', { name }) : name}</>;
}
