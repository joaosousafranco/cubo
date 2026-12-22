import type { DesignView, FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import type { DesignKind, MockupLink } from '@cubo/contract/kernel/Designs';
import { useInjection } from '@jsfsi-core/ts-react';
import { LayoutTemplate, Plus, Presentation, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { type DesignFocus, Designs } from '../../../domain/models/Designs';
import { useSnapshot } from '../../app/OfficeHooks';
import { DeckView } from '../designs/DeckView';
import { MockupView } from '../designs/MockupView';
import { Button } from '../primitives/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../primitives/dropdown-menu';
import { cn } from '../primitives/utils';
import { useDock } from './DockControl';
import { DOCK_ICONS } from './DockIcons';
import { designIdsOn, designPane, withDesign, withoutDesign } from './DockState';
import { designTabs, useDockModels } from './DockTabs';

const KIND_ICONS = { mockup: LayoutTemplate, deck: Presentation } as const;

/**
 * The mock-ups (the Designs pane) or the slide decks (the Presentations pane) agents drew on the floor, a tab each with
 * who drew it and its title, as the browser's tabs show who opened them. A design an agent draws or draws again gets
 * its tab on its own; any other opens from the list.
 */
export function DesignsDock({
  floor,
  kind,
  focus,
  onFocus,
}: {
  floor: FloorView;
  kind: DesignKind;
  /** Where each design is: its option and screen, or its slide. Kept by the dock, so a pane switch keeps it. */
  focus: Readonly<Record<string, DesignFocus>>;
  onFocus: (designId: string, at: DesignFocus) => void;
}) {
  const designModel = useInjection(Designs);
  const models = useDockModels();
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const { dock, change } = useDock();
  const pane = designPane(kind);
  const tabs = designTabs(models, snapshot, dock, floor.id, kind);
  const shownId = kind === 'deck' ? dock.deck : dock.design;
  const shown = tabs.find((design) => design.id === shownId) ?? tabs.at(-1);
  const closed = designModel
    .designsOn(snapshot, floor.id)
    .filter((design) => design.kind === kind && !tabs.includes(design));
  const open = (design: DesignView) =>
    change((now) =>
      withDesign(now, design.id, design.kind, designIdsOn(snapshot.designs, design.floorId)),
    );
  const show = (design: DesignView) =>
    change((now) =>
      kind === 'deck' ? { ...now, deck: design.id } : { ...now, design: design.id },
    );
  const close = (design: DesignView) =>
    change((now) =>
      withoutDesign(
        now,
        design.id,
        tabs.map((each) => each.id),
      ),
    );
  const Empty = DOCK_ICONS[pane];
  const focusOn = onFocus;
  const openMockup = (link: MockupLink) => {
    focusOn(link.designId, {
      ...(link.optionId ? { optionId: link.optionId } : {}),
      ...(link.screenId ? { screenId: link.screenId } : {}),
    });
    change((now) =>
      withDesign(now, link.designId, 'mockup', designIdsOn(snapshot.designs, floor.id)),
    );
  };

  const picker = closed.length > 0 && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t(`dock.${pane}.more`)}
          title={t(`dock.${pane}.more`)}
        >
          <Plus />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {closed.map((design) => {
          const Icon = KIND_ICONS[design.kind];
          return (
            <DropdownMenuItem key={design.id} onSelect={() => open(design)}>
              <Icon />
              {t('dock.designs.tab', { name: design.by, title: design.title })}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  if (!shown) {
    return (
      <div className="flex flex-1 flex-col">
        {picker && <div className="flex justify-end border-b px-1.5 py-1">{picker}</div>}
        <div className="grid flex-1 place-items-center p-6 text-center text-sm text-muted-foreground">
          <div className="flex max-w-sm flex-col items-center gap-3">
            <Empty className="size-8" />
            <p>{t(`dock.${pane}.none`)}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 border-b px-1.5 py-1">
        <div
          role="tablist"
          aria-label={t(`dock.${pane}.tabs`)}
          className="flex min-w-0 flex-1 gap-1 overflow-x-auto"
        >
          {tabs.map((design) => {
            const Icon = KIND_ICONS[design.kind];
            const name = t('dock.designs.tab', { name: design.by, title: design.title });
            return (
              <div
                key={design.id}
                className={cn(
                  'flex shrink-0 items-center rounded-md text-xs hover:bg-accent/60',
                  design.id === shown.id && 'bg-accent',
                )}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={design.id === shown.id}
                  title={name}
                  onClick={() => show(design)}
                  className="flex max-w-56 cursor-pointer items-center gap-1.5 py-1 pl-1.5 font-medium whitespace-nowrap [&_svg]:size-3.5"
                >
                  <Icon aria-hidden />
                  <span className="truncate">{name}</span>
                </button>
                <button
                  type="button"
                  aria-label={t('dock.designs.close', { title: design.title })}
                  title={t('dock.designs.close', { title: design.title })}
                  onClick={() => close(design)}
                  className="grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground hover:text-foreground [&_svg]:size-3"
                >
                  <X />
                </button>
              </div>
            );
          })}
        </div>
        {picker}
      </div>
      {shown.kind === 'mockup' ? (
        <MockupView
          key={shown.id}
          design={shown}
          focus={focus[shown.id] ?? {}}
          onFocus={(at) => focusOn(shown.id, at)}
        />
      ) : (
        <DeckView
          key={shown.id}
          design={shown}
          focus={focus[shown.id] ?? {}}
          onFocus={(at) => focusOn(shown.id, at)}
          onOpenMockup={openMockup}
        />
      )}
    </div>
  );
}
