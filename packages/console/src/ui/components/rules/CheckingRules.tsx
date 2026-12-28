import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { LoaderCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { SentenceRules } from '../../../domain/models/SentenceRules';
import { useOfficeView } from '../../app/OfficeHooks';
import { useAnnounceChecking } from './CheckingRulesAnnouncer';

/**
 * Where a permission card would show: the rule reviewer is still reading a request of the task's. For the eye only;
 * it has `CheckingRulesAnnouncer` say it to a screen reader while it shows.
 */
export function CheckingRules({ task }: { task: TaskView }) {
  const { t } = useTranslation();
  const rules = useInjection(SentenceRules);
  const inForce = useOfficeView((snapshot) => rules.inForce(snapshot));
  const shown = inForce && task.checkingRules === true;
  useAnnounceChecking(shown);
  if (!shown) return null;
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
      {t('ruleReview.checking')}
    </p>
  );
}
