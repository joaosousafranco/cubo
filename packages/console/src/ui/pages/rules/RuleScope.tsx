import type { RuleView } from '@cubo/contract/contract/OfficeSnapshot';
import { useTranslation } from 'react-i18next';

import { useSnapshot } from '../../app/OfficeHooks';
import { Badge } from '../../components/primitives/badge';

/** Where a rule applies and who made it, in a few words. */
export function RuleScope({ rule }: { rule: RuleView }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const type = rule.agentTypeId
    ? snapshot.agentTypes.find((each) => each.id === rule.agentTypeId)
    : undefined;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Badge variant="outline">{rule.floorId ? t('rules.thisFloor') : t('rules.everyFloor')}</Badge>
      <Badge variant="outline">{type?.title ?? rule.agentTypeId ?? t('rules.everyType')}</Badge>
      <span className="text-xs text-muted-foreground">
        {rule.builtIn
          ? t('rules.builtIn')
          : rule.proposedBy
            ? t('rules.proposedBy', { name: rule.proposedBy.name })
            : t('rules.byYou')}
      </span>
    </span>
  );
}
