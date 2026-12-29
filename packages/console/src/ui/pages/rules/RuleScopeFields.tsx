import type { FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { useTranslation } from 'react-i18next';

import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { useSnapshot } from '../../app/OfficeHooks';
import { NativeSelect } from '../../components/primitives/select';

/** The two choices of where a new or changed rule applies: the floor, and the agent type. */
export function RuleScopeFields({
  floor,
  everyFloor,
  agentTypeId,
  onChange,
}: {
  floor: FloorView;
  everyFloor: boolean;
  agentTypeId: string;
  onChange: (changes: { everyFloor?: boolean; agentTypeId?: string }) => void;
}) {
  const { t } = useTranslation();
  const selectors = useInjection(OfficeSelectors);
  const types = selectors.listedTypes(useSnapshot(), floor.id);
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        {t('rules.floorScope')}
        <NativeSelect
          value={everyFloor ? 'every' : 'this'}
          onChange={(event) => onChange({ everyFloor: event.target.value === 'every' })}
        >
          <option value="this">
            {t('rules.thisFloor')} · {floor.name}
          </option>
          <option value="every">{t('rules.everyFloor')}</option>
        </NativeSelect>
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        {t('rules.typeScope')}
        <NativeSelect
          value={agentTypeId}
          onChange={(event) => onChange({ agentTypeId: event.target.value })}
        >
          <option value="">{t('rules.everyType')}</option>
          {types.map((type) => (
            <option key={type.id} value={type.id}>
              {type.title}
            </option>
          ))}
        </NativeSelect>
      </label>
    </div>
  );
}
