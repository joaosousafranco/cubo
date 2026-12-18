import type { FloorView, TerminalTabView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { Plus, SquareTerminal, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';

import { useSnapshot } from '../../app/OfficeHooks';
import { Button } from '../primitives/button';
import { cn } from '../primitives/utils';
import { terminalTabs } from './DockTabs';
import { OpenerTag } from './OpenerTag';
import { TerminalPane } from './TerminalPane';

function opener(tab: TerminalTabView, you: string): string {
  return tab.openedBy.kind === 'you' ? you : tab.openedBy.name;
}

/** The floor's terminal tabs, the user's and the agents', each saying who opened it. */
export function TerminalDock({ floor }: { floor: FloorView }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const tabs = terminalTabs(useSnapshot(), floor.id);
  const [chosen, setChosen] = useState<string>();
  const active = tabs.find((tab) => tab.id === chosen) ?? tabs.at(-1);

  const open = () => {
    // The new tab comes last, and the last tab shows until the reader picks another.
    setChosen(undefined);
    void run('terminals.open', { floorId: floor.id });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 border-b px-1.5 py-1">
        <div
          role="tablist"
          aria-label={t('dock.terminal.tabs')}
          className="flex min-w-0 flex-1 gap-1 overflow-x-auto"
        >
          {tabs.map((tab) => {
            const who = opener(tab, t('dock.terminal.you'));
            return (
              <div
                key={tab.id}
                className={cn(
                  'group flex shrink-0 items-center rounded-md text-xs hover:bg-accent/60',
                  tab.id === active?.id && 'bg-accent',
                )}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab.id === active?.id}
                  title={t('dock.terminal.openedBy', { name: who })}
                  onClick={() => setChosen(tab.id)}
                  className={cn(
                    'flex cursor-pointer items-center gap-1.5 py-1 pl-2 [&_svg]:size-3.5',
                    tab.status === 'exited' && 'text-muted-foreground line-through',
                  )}
                >
                  <OpenerTag origin={tab} />
                  <span className="max-w-40 truncate">
                    {tab.number}. {tab.title}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={t('dock.terminal.close', { number: tab.number })}
                  onClick={() => void run('terminals.close', { tabId: tab.id })}
                  className="cursor-pointer rounded p-1 opacity-60 hover:opacity-100 [&_svg]:size-3"
                >
                  <X />
                </button>
              </div>
            );
          })}
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('dock.terminal.new')}
          title={t('dock.terminal.new')}
          onClick={open}
        >
          <Plus />
        </Button>
      </div>
      {active ? (
        <TerminalPane key={active.id} tab={active} />
      ) : (
        <div className="grid flex-1 place-items-center p-6 text-center text-sm text-muted-foreground">
          <div className="flex flex-col items-center gap-3">
            <SquareTerminal className="size-8" />
            <p>{t('dock.terminal.none', { floor: floor.name })}</p>
            <Button variant="outline" onClick={open}>
              <Plus />
              {t('dock.terminal.new')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
