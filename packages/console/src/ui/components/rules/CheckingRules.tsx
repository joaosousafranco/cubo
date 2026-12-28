import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { LoaderCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { SentenceRules } from '../../../domain/models/SentenceRules';
import { useOfficeView } from '../../app/OfficeHooks';

/** Where a permission card would show: the rule reviewer is still reading a request of the task's. */
export function CheckingRules({ task }: { task: TaskView }) {
  const { t } = useTranslation();
  const rules = useInjection(SentenceRules);
  const inForce = useOfficeView((snapshot) => rules.inForce(snapshot));
  if (!inForce) return null;
  // There before it has anything to say, so that a screen reader hears it; out of the layout while empty.
  return (
    <p
      role="status"
      className="flex items-center gap-2 text-sm text-muted-foreground empty:sr-only"
    >
      {task.checkingRules && (
        <>
          <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
          {t('ruleReview.checking')}
        </>
      )}
    </p>
  );
}
