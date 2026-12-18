import type { PlanItem } from '@cubo/contract/kernel/AgentActivity';
import { CircleCheck, CircleDashed, CircleDot } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { cn } from '../primitives/utils';

const ICON = { completed: CircleCheck, in_progress: CircleDot, pending: CircleDashed } as const;

export function PlanList({ items }: { items: readonly PlanItem[] }) {
  const { t } = useTranslation();
  if (items.length === 0) return null;
  return (
    <details open className="rounded-lg border bg-muted/40 px-3 py-2">
      <summary className="cursor-pointer text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {t('drawer.plan')} · {items.filter((item) => item.status === 'completed').length}/
        {items.length}
      </summary>
      <ol className="mt-2 flex flex-col gap-1">
        {items.map((item, index) => {
          const Icon = ICON[item.status];
          return (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: plan entries are replaced as a whole and have no ids
              key={index}
              data-status={item.status}
              className={cn(
                'flex items-start gap-2 text-sm',
                item.status === 'completed' && 'text-muted-foreground line-through',
              )}
            >
              <Icon
                className={cn(
                  'mt-0.5 size-4 shrink-0',
                  item.status === 'in_progress' && 'text-brand',
                )}
              />
              {item.content}
            </li>
          );
        })}
      </ol>
    </details>
  );
}
