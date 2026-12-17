import { MessagesSquare } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import type { FloorView } from '#shared/contract/OfficeSnapshot';

import { Button } from '../../components/primitives/button';
import { useDialogs } from '../../dialogs/DialogsContext';
import { useChatSuggestionActions } from '../../dock/ChatSuggestion';
import { useDock } from '../../dock/DockControl';

/**
 * What an empty floor says while nobody works on it: brainstorm in the floor chat first, or give a task. It sits in the
 * middle of the floor without blocking it: outside the card the floor still scrolls and zooms, and it takes no focus.
 */
export function EmptyFloorCard({ floor }: { floor: FloorView }) {
  const { t } = useTranslation();
  const { dock, change } = useDock();
  const { requestFocus } = useChatSuggestionActions();
  const { openDialog } = useDialogs();
  const title = useId();
  const body = useId();
  const chatOpen = dock.open && dock.pane === 'chat';

  const brainstorm = () => {
    requestFocus();
    change((now) => ({ ...now, open: true, pane: 'chat' }));
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center overflow-y-auto p-4">
      <section
        aria-labelledby={title}
        aria-describedby={body}
        className="pointer-events-auto w-full max-w-md rounded-2xl border bg-card p-5 text-center text-card-foreground shadow-lg sm:p-7"
      >
        <div className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-primary/10 text-primary">
          <MessagesSquare aria-hidden className="size-6" />
        </div>
        <h2 id={title} className="mb-2 font-display text-lg font-semibold text-balance">
          {t('floor.empty.title', { floor: floor.name })}
        </h2>
        <p id={body} className="mb-5 text-sm text-muted-foreground">
          {t('floor.empty.body')}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button disabled={chatOpen} onClick={brainstorm}>
            <MessagesSquare aria-hidden />
            {chatOpen ? t('floor.empty.chatOpen') : t('floor.empty.brainstorm')}
          </Button>
          <Button variant="outline" onClick={() => openDialog({ kind: 'newTask', floorId: floor.id })}>
            {t('floor.empty.giveTask')}
          </Button>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          <span className="md:hidden">{t('floor.empty.whereMenu')}</span>
          <span className="max-md:hidden lg:hidden">{t('floor.empty.whereRail')}</span>
          <span className="max-lg:hidden">{t('floor.empty.whereSide')}</span>
        </p>
      </section>
    </div>
  );
}
