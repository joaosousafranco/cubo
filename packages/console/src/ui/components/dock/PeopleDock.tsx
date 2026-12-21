import type { FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import { Users, X } from 'lucide-react';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';

import { useOfficeView } from '../../app/OfficeHooks';
import { Avatar } from '../people/Avatar';
import { PersonCard } from '../people/PersonCard';
import { cn } from '../primitives/utils';
import { useDock } from './DockControl';
import { withoutPerson } from './DockState';
import { peopleTabs, useDockModels } from './DockTabs';

/**
 * The people the user follows on the floor, a tab each with the person's name: who they are, the task they are on and
 * what it is doing now. Clicking someone on the floor opens their tab here. Memoised: the pane around it draws again
 * when its tab counts change, which changes nothing here.
 */
export const PeopleDock = memo(function PeopleDock({ floor }: { floor: FloorView }) {
  const models = useDockModels();
  const { t } = useTranslation();
  const { dock, change } = useDock();
  const people = useOfficeView((snapshot) => peopleTabs(models, snapshot, dock, floor.id));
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
});
