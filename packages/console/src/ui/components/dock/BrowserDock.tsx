import type { BrowserTabView, FloorView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { ArrowLeft, ArrowRight, Globe, Plus, RotateCw, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';

import { useSnapshot } from '../../app/OfficeHooks';
import { Button } from '../primitives/button';
import { Input } from '../primitives/input';
import { cn } from '../primitives/utils';
import { BrowserView } from './BrowserView';
import { useDock } from './DockControl';
import { browserTabs } from './DockTabs';
import { OpenerTag } from './OpenerTag';

function AddressBar({ tab }: { tab: BrowserTabView }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const [typed, setTyped] = useState(tab.url);

  useEffect(() => setTyped(tab.url), [tab.url]);

  const go = (event: FormEvent) => {
    event.preventDefault();
    void run('browser.navigate', { tabId: tab.id, url: typed });
  };

  const tool = (
    label: string,
    Icon: typeof ArrowLeft,
    command: 'browser.back' | 'browser.forward' | 'browser.reload',
  ) => (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      onClick={() => void run(command, { tabId: tab.id })}
    >
      <Icon />
    </Button>
  );

  return (
    <form onSubmit={go} className="flex items-center gap-1 border-b px-1.5 py-1">
      {tool(t('dock.browser.back'), ArrowLeft, 'browser.back')}
      {tool(t('dock.browser.forward'), ArrowRight, 'browser.forward')}
      {tool(t('dock.browser.reload'), RotateCw, 'browser.reload')}
      <Input
        aria-label={t('dock.browser.address')}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        onFocus={(event) => event.target.select()}
        className="h-8 flex-1 font-mono text-xs"
      />
    </form>
  );
}

/** The floor's browser tabs, the user's and the agents', each saying who opened it. */
export function BrowserDock({ floor }: { floor: FloorView }) {
  const { t } = useTranslation();
  const { run } = useInjection(OfficeStore);
  const tabs = browserTabs(useSnapshot(), floor.id);
  const { browserTab: chosen, chooseBrowserTab: setChosen } = useDock();
  const active = tabs.find((tab) => tab.id === chosen) ?? tabs.at(-1);

  const open = () => {
    setChosen(undefined);
    void run('browser.open', { floorId: floor.id });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 border-b px-1.5 py-1">
        <div
          role="tablist"
          aria-label={t('dock.browser.tabs')}
          className="flex min-w-0 flex-1 gap-1 overflow-x-auto"
        >
          {tabs.map((tab) => {
            const who = tab.openedBy.kind === 'you' ? t('dock.terminal.you') : tab.openedBy.name;
            return (
              <div
                key={tab.id}
                className={cn(
                  'flex shrink-0 items-center rounded-md text-xs hover:bg-accent/60',
                  tab.id === active?.id && 'bg-accent',
                )}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab.id === active?.id}
                  title={`${tab.url} · ${t('dock.terminal.openedBy', { name: who })}`}
                  onClick={() => setChosen(tab.id)}
                  className="flex cursor-pointer items-center gap-1.5 py-1 pl-2 [&_svg]:size-3.5"
                >
                  <OpenerTag origin={tab} />
                  <span className="max-w-40 truncate">
                    {tab.number}. {tab.title}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={t('dock.browser.close', { number: tab.number })}
                  onClick={() => void run('browser.close', { tabId: tab.id })}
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
          aria-label={t('dock.browser.new')}
          title={t('dock.browser.new')}
          onClick={open}
        >
          <Plus />
        </Button>
      </div>
      {active ? (
        // One keyed box per tab: siblings sharing a key would leave the last tab's address bar behind on each switch.
        <div key={active.id} className="flex min-h-0 flex-1 flex-col">
          <AddressBar tab={active} />
          <BrowserView tab={active} />
        </div>
      ) : (
        <div className="grid flex-1 place-items-center p-6 text-center text-sm text-muted-foreground">
          <div className="flex flex-col items-center gap-3">
            <Globe className="size-8" />
            <p>{t('dock.browser.none', { floor: floor.name })}</p>
            <Button variant="outline" onClick={open}>
              <Plus />
              {t('dock.browser.new')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
