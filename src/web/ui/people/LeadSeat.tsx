import { Crown } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { StaffMemberView } from '#shared/contract/OfficeSnapshot';
import type { LeadEntry } from '#shared/kernel/Lead';

import { leadOf, seatHistory, seatOf } from '../../domain/models/Lead';
import { personById } from '../../domain/models/Selectors';
import { useCommand, useSnapshot } from '../app/OfficeHooks';
import { Button } from '../components/primitives/button';
import { cn } from '../components/primitives/utils';

/** The mark of the person at the floor's head desk. */
export function LeadBadge({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full bg-warning/15 px-1.5 py-0.5 text-[11px] font-medium text-foreground',
        className,
      )}
    >
      <Crown className="size-3 text-warning" aria-hidden />
      {t('lead.badge')}
    </span>
  );
}

/** One line of the seat's history, in the reader's words. */
function useEntryText() {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  return (entry: LeadEntry) => {
    // A task given out keeps the name of who got it; other entries keep what was said.
    const kept = entry.kind === 'gave' ? entry.text : undefined;
    const name = personById(snapshot, entry.staffId)?.name ?? kept ?? t('toast.someone');
    const values = { lead: entry.leadName, name, task: entry.taskTitle, text: entry.text };
    if (entry.kind === 'gave' && !entry.staffId) return t('lead.entry.queued', values);
    return t(`lead.entry.${entry.kind}`, values);
  };
}

/**
 * The floor's head desk as a person's card shows it: whether they lead the floor and since when, a button to seat them or
 * have them step down, and what the seat did lately, whoever sat there.
 */
export function LeadSeat({ person }: { person: StaffMemberView }) {
  const { t, i18n } = useTranslation();
  const snapshot = useSnapshot();
  const run = useCommand();
  const text = useEntryText();
  const seat = seatOf(snapshot, person);
  const current = leadOf(snapshot, person.floorId);
  const history = seatHistory(snapshot, person.floorId);
  return (
    <section aria-label={t('lead.title')} className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Crown className="size-4 text-muted-foreground" aria-hidden />
        <h3 className="flex-1 text-sm font-medium">{t('lead.title')}</h3>
        <Button
          size="sm"
          variant="outline"
          onClick={() => void run('floors.setLead', { floorId: person.floorId, staffId: seat ? null : person.id })}
        >
          {seat ? t('lead.stepDown') : t('lead.make')}
        </Button>
      </div>
      <p className="text-xs text-pretty text-muted-foreground">
        {seat
          ? t('lead.since', {
              floor: seat.floorName,
              date: new Date(seat.since).toLocaleDateString(i18n.language),
            })
          : current
            ? t('lead.replaces', { name: current.name })
            : t('lead.about')}
      </p>
      {history.length > 0 && (
        <ul aria-label={t('lead.history')} className="flex flex-col gap-1 border-l pl-3">
          {history.map((entry) => (
            <li key={entry.id} className="text-xs text-muted-foreground">
              {text(entry)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
