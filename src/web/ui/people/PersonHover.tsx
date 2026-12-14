import { PanelRightOpen } from 'lucide-react';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';

import type { StaffMemberView } from '#shared/contract/OfficeSnapshot';

import { Button } from '../components/primitives/button';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '../components/primitives/hover-card';
import { useDock } from '../dock/DockControl';
import { withPerson } from '../dock/DockState';
import { PersonMiniCard } from './PersonCard';

/** How long the pointer rests on a person before their card shows, so passing over the floor opens nothing. */
export const HOVER_DELAY_MS = 1000;

/**
 * Resting the pointer on a person shows, after a second, who they are and what they are on, with a way to follow them in
 * the side pane. The card stays while the pointer is on it.
 */
export function PersonHover({ person, children }: { person: StaffMemberView; children: ReactElement }) {
  const { t } = useTranslation();
  const { change } = useDock();
  return (
    <HoverCard openDelay={HOVER_DELAY_MS} closeDelay={200}>
      <HoverCardTrigger asChild>{children}</HoverCardTrigger>
      <HoverCardContent side="top" aria-label={person.name}>
        <PersonMiniCard person={person} />
        <div className="border-t p-2">
          <Button
            size="sm"
            variant="outline"
            className="w-full"
            onClick={() => change((now) => withPerson(now, person.id))}
          >
            <PanelRightOpen />
            {t('card.openInPane')}
          </Button>
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}
