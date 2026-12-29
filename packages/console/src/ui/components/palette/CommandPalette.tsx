import { useInjection } from '@jsfsi-core/ts-react';
import { CornerDownLeft, type LucideIcon, Pin, Search } from 'lucide-react';
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Palette, type PaletteEntry, type PaletteMemory } from '../../../domain/models/Palette';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { PreferencesService } from '../../../domain/services/preferences-service/PreferencesService';
import { useSnapshot } from '../../app/OfficeHooks';
import { useCurrentFloor } from '../../app/useCurrentFloor';
import type { Theme } from '../../app/useTheme';
import { STILL_DELAY_MS } from '../apps/useStillness';
import { Button } from '../primitives/button';
import { Dialog, DialogContent, DialogTitle } from '../primitives/dialog';
import { cn } from '../primitives/utils';
import {
  type PaletteAction,
  type PaletteCommand,
  type PaletteItem,
  usePaletteItems,
} from './usePaletteItems';

/** The name the palette's memory is kept under in this browser. */
const PALETTE = 'palette';

/** The fewest letters a search needs before it looks through a floor's files. */
const FILE_SEARCH_MIN = 2;

/** How long typing pauses before the files are searched. */
const FILE_SEARCH_DELAY_MS = 150;

type Group = 'pinned' | 'recent' | 'commands' | 'start' | 'results' | 'files';

type Row = { readonly item: PaletteItem; readonly group: Group };

type Found = { readonly query: string; readonly paths: readonly string[] };

/** An option of the list: an item and what Enter does with it. */
type Pick = { readonly item: PaletteItem; readonly action: PaletteAction };

const onMac = () => /Mac|iPhone|iPad/.test(navigator.userAgent);

function Key({ children }: { children: string }) {
  return (
    <kbd className="rounded border bg-muted px-1.5 py-0.5 font-sans text-[11px] text-foreground">
      {children}
    </kbd>
  );
}

type OptionProps = {
  readonly index: number;
  readonly active: boolean;
  readonly icon: LucideIcon;
  readonly title: string;
  readonly detail?: string | undefined;
  readonly warn?: boolean | undefined;
  /** A command line to read in full before it is started: the title and it wrap, never cut. */
  readonly line?: string | undefined;
  readonly onPick: () => void;
  readonly onHover: () => void;
  readonly children?: ReactNode;
};

/**
 * One option of the list; the search field keeps the focus and moves through the options with the arrow keys. The
 * chosen option scrolls into view, so Enter never acts on a row out of sight; the first scrolls the list to its top,
 * so its group's heading shows too.
 */
function Option({
  index,
  active,
  icon: Icon,
  title,
  detail,
  warn,
  line,
  onPick,
  onHover,
  children,
}: OptionProps) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active) return;
    const list = row.current?.closest('[role="listbox"]');
    if (index === 0 && list) list.scrollTop = 0;
    else row.current?.scrollIntoView?.({ block: 'nearest' });
  }, [active, index]);
  // It grows as it shows the line: brought back into sight.
  useEffect(() => {
    if (line !== undefined) row.current?.scrollIntoView?.({ block: 'nearest' });
  }, [line]);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the combobox above handles the keys for every option
    <div
      ref={row}
      id={`palette-option-${index}`}
      role="option"
      tabIndex={-1}
      aria-selected={active}
      onMouseMove={onHover}
      // The search field keeps the focus through a click, so the keys still answer.
      onMouseDown={(event) => event.preventDefault()}
      // The second click of a double click is no answer to what the first one showed.
      onClick={(event) => {
        if (line === undefined || event.detail < 2) onPick();
      }}
      className={cn(
        'flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2 text-sm',
        active && 'bg-accent text-accent-foreground',
      )}
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            'block',
            line === undefined ? 'truncate' : 'break-words',
            warn && 'font-medium text-warning',
          )}
        >
          {title}
        </span>
        {line === undefined ? (
          detail && <span className="block truncate text-xs text-muted-foreground">{detail}</span>
        ) : (
          <code data-asked-line className="mt-1 block text-xs break-all whitespace-pre-wrap">
            {line}
          </code>
        )}
      </span>
      {children}
      {active && <CornerDownLeft className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
    </div>
  );
}

/** What the palette lists before anything is typed: pinned, then recent, then every command. */
function startRows(
  palette: Palette,
  entries: readonly PaletteEntry<PaletteCommand>[],
  commands: readonly PaletteEntry<PaletteCommand>[],
  memory: PaletteMemory,
): Row[] {
  const pinned = palette.rememberedEntries(entries, memory.pinned);
  const recent = palette
    .rememberedEntries(entries, memory.recent)
    .filter((entry) => !memory.pinned.includes(entry.key));
  const shown = new Set([...pinned, ...recent].map((entry) => entry.key));
  return [
    ...pinned.map((item): Row => ({ item, group: 'pinned' })),
    ...recent.map((item): Row => ({ item, group: 'recent' })),
    ...commands
      .filter((item) => !shown.has(item.key))
      .map((item): Row => ({ item, group: 'commands' })),
  ];
}

function PalettePanel({
  chooseTheme,
  close,
  onCloseAutoFocus,
}: {
  chooseTheme: (theme: Theme) => void;
  close: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const palette = useInjection(Palette);
  const { t } = useTranslation();
  const snapshot = useSnapshot();
  const store = useInjection(OfficeStore);
  const floor = useCurrentFloor() ?? snapshot.floors[0];
  const preferences = useInjection(PreferencesService);
  const [memory, setMemory] = useState(() => palette.readMemory(preferences.recall(PALETTE)));
  const keep = (next: PaletteMemory) => {
    preferences.remember(PALETTE, JSON.stringify(next));
    setMemory(next);
  };
  const { commandEntries, view, actions } = usePaletteItems({
    floor,
    memory,
    pin: (key) => keep(palette.togglePin(memory, key)),
    chooseTheme,
  });
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [acting, setActing] = useState<PaletteItem | undefined>(undefined);
  const [confirming, setConfirming] = useState<string | undefined>(undefined);
  const [found, setFound] = useState<Found | undefined>(undefined);
  const listbox = useRef<HTMLDivElement>(null);
  const typed = query.trim();
  const fileFloor = floor?.id;

  useEffect(() => {
    if (!fileFloor || typed.replace(/\s/g, '').length < FILE_SEARCH_MIN) return;
    const timer = setTimeout(() => {
      void store.files.findFiles(fileFloor, typed).then(([files]) => {
        setFound({ query: typed, paths: files?.paths ?? [] });
      });
    }, FILE_SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [store, fileFloor, typed]);

  const entries = [
    ...commandEntries,
    ...palette.officeEntries(snapshot),
    ...palette.rememberedFiles(snapshot, memory),
  ];
  const results = palette.search(entries, typed, memory);
  const newTask: PaletteItem[] = floor
    ? [{ kind: 'newTask', key: 'new-task', text: typed, floor }]
    : [];
  const shownKeys = new Set(results.map((entry) => entry.key));
  const files =
    floor && found?.query === typed
      ? found.paths
          .map((path) => palette.fileEntry(floor.id, path))
          .filter((entry) => !shownKeys.has(entry.key))
      : [];
  // A sentence offers itself as a task first; a word or two finds things first, and the task comes last.
  const hits: Row[] = [
    ...results.map((item): Row => ({ item, group: 'results' })),
    ...files.map((item): Row => ({ item, group: 'files' })),
  ];
  const start = newTask.map((item): Row => ({ item, group: 'start' }));
  const rows: Row[] = !typed
    ? startRows(palette, entries, commandEntries, memory)
    : palette.newTaskFirst(typed, results)
      ? [...start, ...hits]
      : [...hits, ...start];
  const listed = rows.map((row) => ({ ...row, action: actions(row.item)[0] }));
  const picks: readonly Pick[] = acting
    ? actions(acting).map((action) => ({ item: acting, action }))
    : listed;
  const count = picks.length;

  // The asked line's end: whether it has been shown, and which question's is still out of sight below.
  const readToEnd = useRef<string>(undefined);
  const [unread, setUnread] = useState<string>();

  // Set while a question about a command line is too new for Enter to have been meant as its answer.
  const tooSoon = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(tooSoon.current), []);

  const select = (index: number) => {
    setActive(index);
    setConfirming(undefined);
    readToEnd.current = undefined;
    setUnread(undefined);
  };

  // The line is part of it: a command changed since it was shown is asked about again.
  const askKey = ({ item, action }: Pick) => `${item.key}|${action.id}|${action.line ?? ''}`;
  const asking = (pick: Pick) => confirming === askKey(pick);
  const shownPick = picks[active];
  const askedLine = shownPick && asking(shownPick) ? shownPick.action.line : undefined;

  const askedKey = askedLine === undefined ? undefined : askKey(shownPick!);
  const moreBelow = askedKey !== undefined && unread === askedKey;

  const endInSight = () => {
    const list = listbox.current!;
    const line = list.querySelector('[data-asked-line]');
    // A pixel of rounding is no line out of sight.
    return !line || line.getBoundingClientRect().bottom <= list.getBoundingClientRect().bottom + 1;
  };

  const lookForEnd = () => {
    if (askedKey === undefined) return;
    if (endInSight()) {
      readToEnd.current = askedKey;
      setUnread(undefined);
    } else if (readToEnd.current !== askedKey) setUnread(askedKey);
  };

  // After the chosen option has scrolled into view: its own effects run before this one.
  useEffect(lookForEnd);

  const perform = (pick: Pick) => {
    const { item, action } = pick;
    const key = askKey(pick);
    if (action.confirm && confirming !== key) {
      setConfirming(key);
      clearTimeout(tooSoon.current);
      tooSoon.current = setTimeout(() => {
        tooSoon.current = undefined;
      }, STILL_DELAY_MS);
      return;
    }
    // A line not yet shown to its end has not been read.
    if (action.line !== undefined && readToEnd.current !== key && !endInSight()) return;
    action.run();
    if (action.stay) return;
    if (item.kind !== 'newTask') keep(palette.remember(memory, item.key));
    close();
  };

  const back = (from: PaletteItem) => {
    setActing(undefined);
    select(
      Math.max(
        0,
        rows.findIndex((row) => row.item.key === from.key),
      ),
    );
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const pick = picks[active];
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (count > 0) select((active + (event.key === 'ArrowDown' ? 1 : count - 1)) % count);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      // A key held down, or pressed again at once, is no answer to what its first press showed.
      const early = event.repeat || (tooSoon.current !== undefined && pick && asking(pick));
      if (pick && !(early && pick.action.line !== undefined)) perform(pick);
    } else if ((event.key === 'PageDown' || event.key === 'PageUp') && askedLine !== undefined) {
      // The field keeps the focus, so a line taller than the list is read with these keys.
      event.preventDefault();
      const list = listbox.current!;
      list.scrollTop += (event.key === 'PageDown' ? 1 : -1) * list.clientHeight * 0.8;
      lookForEnd();
    } else if (event.key === 'Tab') {
      event.preventDefault();
      if (acting && event.shiftKey) back(acting);
      else if (!acting && pick) {
        setActing(pick.item);
        select(0);
      }
    }
  };

  const heading = (group: Group) =>
    group === 'files'
      ? t('palette.groups.files', { floor: floor?.name })
      : t(`palette.groups.${group}`);

  const hover = (index: number) => () => {
    if (index !== active) select(index);
  };

  const groups = [...new Set(rows.map((row) => row.group))];

  return (
    <DialogContent
      aria-describedby={undefined}
      className="top-[12vh] max-w-[calc(100%-2rem)] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl"
      onCloseAutoFocus={onCloseAutoFocus}
      onEscapeKeyDown={(event) => {
        if (!acting) return;
        event.preventDefault();
        back(acting);
      }}
    >
      <DialogTitle className="sr-only">{t('palette.title')}</DialogTitle>
      <div className="flex items-center gap-2 border-b py-1 pr-10 pl-3">
        {acting ? (
          <span className="max-w-[45%] shrink-0 truncate rounded-md bg-muted px-2 py-0.5 text-xs font-medium">
            {view(acting).title}
          </span>
        ) : (
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        )}
        {/* The dialog puts the focus here when it opens: it is the first thing that takes it. */}
        <input
          role="combobox"
          aria-label={
            acting ? t('palette.actionsFor', { name: view(acting).title }) : t('palette.title')
          }
          aria-expanded
          aria-controls="palette-list"
          aria-autocomplete="list"
          aria-activedescendant={count > 0 ? `palette-option-${active}` : undefined}
          placeholder={t('palette.placeholder')}
          value={query}
          maxLength={500}
          onChange={(event) => {
            setQuery(event.target.value);
            setActing(undefined);
            select(0);
          }}
          onKeyDown={onKeyDown}
          className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
      </div>
      <div
        ref={listbox}
        onScroll={lookForEnd}
        id="palette-list"
        role="listbox"
        aria-label={
          acting ? t('palette.actionsFor', { name: view(acting).title }) : t('palette.title')
        }
        className="max-h-[min(60vh,28rem)] overflow-y-auto p-1.5"
      >
        {acting
          ? picks.map((pick, index) => {
              const asked = asking(pick);
              return (
                <Option
                  key={pick.action.id}
                  index={index}
                  active={index === active}
                  icon={pick.action.icon}
                  title={
                    asked ? t('palette.confirm', { action: pick.action.label }) : pick.action.label
                  }
                  warn={asked}
                  line={asked ? pick.action.line : undefined}
                  onPick={() => perform(pick)}
                  onHover={hover(index)}
                />
              );
            })
          : groups.map((group) => (
              // biome-ignore lint/a11y/useSemanticElements: a listbox groups its options with role="group"; a fieldset is for form fields
              <div key={group} role="group" aria-label={heading(group)} className="py-1">
                <div aria-hidden className="px-2.5 pb-1 text-xs font-medium text-muted-foreground">
                  {heading(group)}
                </div>
                {listed.map((pick, index) => {
                  if (pick.group !== group) return null;
                  const shown = view(pick.item);
                  const asked = asking(pick);
                  return (
                    <Option
                      key={pick.item.key}
                      index={index}
                      active={index === active}
                      icon={shown.icon}
                      title={asked ? t('palette.confirm', { action: shown.title }) : shown.title}
                      detail={shown.detail}
                      warn={asked}
                      line={asked ? pick.action.line : undefined}
                      onPick={() => perform(pick)}
                      onHover={hover(index)}
                    >
                      {memory.pinned.includes(pick.item.key) && (
                        <Pin
                          className="size-3.5 shrink-0 text-muted-foreground"
                          aria-label={t('palette.pinned')}
                        />
                      )}
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {t(`palette.kind.${pick.item.kind}`)}
                      </span>
                    </Option>
                  );
                })}
              </div>
            ))}
        {count === 0 && (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">
            {t('palette.nothing')}
          </p>
        )}
      </div>
      {/* The field keeps the focus, so what Enter now asks is said from here. */}
      <p role="status" className="sr-only">
        {shownPick &&
          askedLine !== undefined &&
          `${t('palette.confirm', { action: view(shownPick.item).title })}. ${askedLine}`}
      </p>
      {/* Apart from the question, so that reading to the end does not say the whole line again. */}
      <p role="status" className="sr-only">
        {moreBelow && t('palette.moreBelow')}
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-3 py-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <Key>Enter</Key>
          {t('palette.keys.go')}
        </span>
        {moreBelow && <span className="font-medium text-warning">{t('palette.moreBelow')}</span>}
        {!acting && (
          <span className="flex items-center gap-1.5">
            <Key>Tab</Key>
            {t('palette.keys.actions')}
          </span>
        )}
        <span className="flex items-center gap-1.5">
          <Key>Esc</Key>
          {acting ? t('palette.keys.back') : t('palette.keys.close')}
        </span>
      </div>
    </DialogContent>
  );
}

/**
 * Ctrl K (⌘K on a Mac) finds anything and does most things: tasks, people, floors, rules, files and the office's
 * commands. A sentence offers to start it as a task; Tab shows what else can be done with a result.
 *
 * Dismissed, it gives the focus back to what had it when it opened: its button, or where the reader was before Ctrl K.
 * When that has left the page, sits in a dialog that is closing (a menu sliding out) or is hidden, the focus goes to
 * `returnFocusTo`. The focus is given back only while it is on the body or inside the closing palette: an action that
 * moves it elsewhere (into a dialog it opens, say) keeps it there; one that moves none, such as choosing a theme, gives
 * it back as a dismiss does.
 */
export function CommandPalette({
  chooseTheme,
  open,
  onOpenChange: setOpen,
  returnFocusTo,
}: {
  chooseTheme: (theme: Theme) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusTo?: RefObject<HTMLElement | null> | undefined;
}) {
  const { t } = useTranslation();
  const opener = useRef<HTMLElement | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  // Before the dialog moves the focus in: its own effects come after this one.
  useLayoutEffect(() => {
    if (!open) return;
    if (document.activeElement instanceof HTMLElement) opener.current = document.activeElement;
  }, [open]);
  const giveFocusBack = (event: Event) => {
    event.preventDefault();
    const from = opener.current;
    opener.current = null;
    // The palette has left the page by now, which drops the focus on the body, unless an action put it somewhere: in a
    // dialog it opened, say. That stays where it is.
    const now = document.activeElement;
    const moved =
      now !== null &&
      now !== document.body &&
      !(event.target instanceof Node && event.target.contains(now));
    if (moved) return;
    // A menu that closed may still be on the page while it slides out, or the opener may be hidden now.
    const gone =
      !from?.isConnected ||
      from.closest('[role="dialog"][data-state="closed"]') !== null ||
      ('checkVisibility' in from && !from.checkVisibility());
    // The menu button is hidden from lg up, and focusing a hidden element does nothing: the focus stays on the body.
    (gone ? returnFocusTo?.current : from)?.focus();
  };
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      // A terminal has its own use for the keys.
      if (event.target instanceof Element && event.target.closest('.xterm')) return;
      event.preventDefault();
      setOpen(!open);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);
  const shortcut = onMac() ? '⌘K' : 'Ctrl K';
  return (
    <>
      <Button
        ref={button}
        variant="outline"
        size="sm"
        aria-keyshortcuts="Control+K Meta+K"
        aria-label={t('palette.open')}
        title={`${t('palette.open')} (${shortcut})`}
        onClick={() => setOpen(true)}
        className="mr-1 gap-2 text-muted-foreground max-sm:hidden"
      >
        <Search />
        <span className="hidden md:inline">{t('palette.search')}</span>
        <kbd className="hidden rounded border bg-muted px-1 font-sans text-[10px] md:inline">
          {shortcut}
        </kbd>
      </Button>
      {/* Opened with Ctrl K from something that has since gone, what the palette opened gives the focus to its button. */}
      <Dialog open={open} onOpenChange={setOpen} fallbackFocus={button}>
        {open && (
          <PalettePanel
            chooseTheme={chooseTheme}
            close={() => setOpen(false)}
            onCloseAutoFocus={giveFocusBack}
          />
        )}
      </Dialog>
    </>
  );
}
