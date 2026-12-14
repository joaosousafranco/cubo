import { Users, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { FloorView } from '#shared/contract/OfficeSnapshot';

import { personById } from '../../domain/models/Selectors';
import { useSnapshot } from '../app/OfficeHooks';
import { Avatar } from '../components/people/Avatar';
import { cn } from '../components/primitives/utils';
import { PersonCard } from '../people/PersonCard';
import { useDock } from './DockControl';
import { withoutPerson } from './DockState';

/**
 * The people the user follows on the floor, a tab each with the person's name: who they are, the task they are on and
 * what it is doing now. Clicking someone on the floor opens their tab here.
 */
export function PeopleDock({ floor }: { floor: FloorView }) {
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const { dock, change } = useDock();
  const people = dock.people.flatMap((id) => {
    const person = personById(snapshot, id);
    return person?.floorId === floor.id ? [person] : [];
  });
  const shown = people.find((person) => person.id === dock.person) ?? people.at(-1);

  if (!shown) {
    return (
      <div className="grid flex-1 place-items-center p-6 text-center text-sm text-muted-foreground">
        <div className="flex max-w-sm flex-col items-center gap-3">
          <Users className="size-8" />
          <p>{t('dock.people.none')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        role="tablist"
        aria-label={t('dock.people.tabs')}
        className="flex gap-1 overflow-x-auto border-b px-1.5 py-1"
      >
        {people.map((person) => (
          <div
            key={person.id}
            className={cn(
              'flex shrink-0 items-center rounded-md text-xs hover:bg-accent/60',
              person.id === shown.id && 'bg-accent',
            )}
          >
            <button
              type="button"
              role="tab"
              aria-selected={person.id === shown.id}
              onClick={() => change((now) => ({ ...now, person: person.id }))}
              className="flex cursor-pointer items-center gap-1.5 py-1 pl-1.5 font-medium whitespace-nowrap"
            >
              <span aria-hidden className="contents">
                <Avatar look={person.look} name={person.name} size={18} />
              </span>
              {person.name}
            </button>
            <button
              type="button"
              aria-label={t('dock.people.close', { name: person.name })}
              title={t('dock.people.close', { name: person.name })}
              onClick={() => change((now) => withoutPerson(now, person.id))}
              className="grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground hover:text-foreground [&_svg]:size-3"
            >
              <X />
            </button>
          </div>
        ))}
      </div>
      <PersonCard key={shown.id} person={shown} />
    </div>
  );
}
