import type { OfficeSnapshot, StaffMemberView } from '@cubo/contract/contract/OfficeSnapshot';
import type { LeadEntry } from '@cubo/contract/kernel/Lead';
import { useInjection } from '@jsfsi-core/ts-react';
import type { TFunction } from 'i18next';
import { Crown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { FloorLeads } from '../../../domain/models/FloorLeads';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { useOfficeView } from '../../app/OfficeHooks';
import { cn } from '../primitives/utils';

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
function entryText(
  selectors: OfficeSelectors,
  snapshot: OfficeSnapshot,
  t: TFunction,
): (entry: LeadEntry) => string {
  return (entry: LeadEntry) => {
    // A task given out keeps the name of who got it; other entries keep what was said.
    const kept = entry.kind === 'gave' ? entry.text : undefined;
    const name = selectors.personById(snapshot, entry.staffId)?.name ?? kept ?? t('toast.someone');
    const values = { lead: entry.leadName, name, task: entry.taskTitle, text: entry.text };
    if (entry.kind === 'gave' && !entry.staffId) return t('lead.entry.queued', values);
    return t(`lead.entry.${entry.kind}`, values);
  };
}

/**
 * The floor's head desk as a person's card shows it: whether they lead the floor and since when, and what the seat did
 * lately, whoever sat there. A director is hired for the desk and stays until fired: nobody is seated or unseated here.
 */
export function LeadSeat({ person }: { person: StaffMemberView }) {
  const floorLeads = useInjection(FloorLeads);
  const { t, i18n } = useTranslation();
  const selectors = useInjection(OfficeSelectors);
  // The seat and its history in the reader's words, as plain data: drawn again only when they change.
  const { seat, history } = useOfficeView((snapshot) => {
    const text = entryText(selectors, snapshot, t);
    return {
      seat: floorLeads.seatOf(snapshot, person),
      history: floorLeads
        .seatHistory(snapshot, person.floorId)
        .map((entry) => ({ id: entry.id, text: text(entry) })),
    };
  });
  return (
    <section aria-label={t('lead.title')} className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Crown className="size-4 text-muted-foreground" aria-hidden />
        <h3 className="flex-1 text-sm font-medium">{t('lead.title')}</h3>
      </div>
      <p className="text-xs text-pretty text-muted-foreground">
        {seat
          ? t('lead.since', {
              floor: seat.floorName,
              date: new Date(seat.since).toLocaleDateString(i18n.language),
            })
          : t('lead.about')}
      </p>
      {history.length > 0 && (
        <ul aria-label={t('lead.history')} className="flex flex-col gap-1 border-l pl-3">
          {history.map((entry) => (
            <li key={entry.id} className="text-xs text-muted-foreground">
              {entry.text}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
