import { useTranslation } from 'react-i18next';

import type { AgentTypeView } from '#shared/contract/OfficeSnapshot';

import { harnessById } from '../../../domain/models/Selectors';
import { useSnapshot } from '../../app/OfficeHooks';

/** The harness a type's people run on, by name; a type on any harness says so, with the office's it follows today. */
export function TypeHarness({ type }: { type: Pick<AgentTypeView, 'harnessId' | 'anyHarness'> }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const name = harnessById(snapshot, type.harnessId)?.name ?? type.harnessId;
  return <>{type.anyHarness ? t('agentTypes.anyHarness', { name }) : name}</>;
}
