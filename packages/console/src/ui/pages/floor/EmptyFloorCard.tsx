import type { FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import { MessagesSquare } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useDialogs } from '../../components/dialogs/DialogsContext';
import { useChatSuggestionActions } from '../../components/dock/ChatSuggestion';
import { useDock } from '../../components/dock/DockControl';
import { Button } from '../../components/primitives/button';

/**
 * In a narrow column (a wide side pane leaves it 260px or less) a button takes at most the card's width and wraps its
 * label, growing in height to hold it but never below its usual height, so it never spills past the card's edges. Its
 * padding is small enough that a one-line label, border included, still measures that usual height.
 */
const wrapping =
  'h-auto min-h-9 max-w-full py-1.5 whitespace-normal pointer-coarse:h-auto pointer-coarse:min-h-10';

/**
 * What an empty floor says while nobody works on it: brainstorm in the floor chat first, or give a task. It takes its own
 * row below the floor instead of floating over it, so it never covers a floor control (a Hire button, the zoom, the
 * door) at any size, zoom or scroll, and it takes no focus. Its layout follows the floor's column (an `@container`), not
 * the window, so it stays compact beside an open chat, and its row takes at most two fifths of the column. On a short
 * window in a wide column it is one line: its title, with a real starting width, and its buttons; in a narrow column it
 * stays stacked, so the title is never squeezed beside the buttons.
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
    <div
      data-floor-row
      className="max-h-2/5 shrink-0 scroll-pt-3 scroll-pb-3 overflow-y-auto px-3 pb-3 @2xl:px-4 @2xl:pb-4 short:pb-2"
    >
      <section
        aria-labelledby={title}
        aria-describedby={body}
        className="mx-auto flex max-w-3xl flex-col items-center gap-2 rounded-2xl border bg-card p-3 text-center text-card-foreground shadow-sm @2xl:flex-row @2xl:gap-4 @2xl:p-4 @2xl:text-left short:py-2 short:@2xl:flex-row short:@2xl:flex-wrap short:@2xl:justify-center"
      >
        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary @max-2xl:hidden short:hidden">
          <MessagesSquare aria-hidden className="size-5" />
        </div>
        <div className="min-w-0 flex-1 short:@2xl:basis-48">
          <h2 id={title} className="font-display text-base font-semibold text-balance">
            {t('floor.empty.title', { floor: floor.name })}
          </h2>
          <p id={body} className="mt-1 text-sm text-muted-foreground @max-2xl:hidden short:hidden">
            {t('floor.empty.body')}
          </p>
          <p className="mt-1 text-xs text-muted-foreground short:@2xl:hidden">
            {/* Unlike the rest of the card, the hint follows the window, not the column, on purpose: it names where the
                window puts the chat (in the menu, on the rail or at the side), and that depends on the window's width. */}
            <span className="md:hidden">{t('floor.empty.whereMenu')}</span>
            <span className="max-md:hidden lg:hidden">{t('floor.empty.whereRail')}</span>
            <span className="max-lg:hidden">{t('floor.empty.whereSide')}</span>
          </p>
        </div>
        <div className="flex max-w-full shrink-0 flex-wrap justify-center gap-2">
          <Button disabled={chatOpen} onClick={brainstorm} className={wrapping}>
            <MessagesSquare aria-hidden className="shrink-0" />
            {chatOpen ? t('floor.empty.chatOpen') : t('floor.empty.brainstorm')}
          </Button>
          <Button
            variant="outline"
            onClick={() => openDialog({ kind: 'newTask', floorId: floor.id })}
            className={wrapping}
          >
            {t('floor.empty.giveTask')}
          </Button>
        </div>
      </section>
    </div>
  );
}
