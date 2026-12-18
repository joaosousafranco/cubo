import type { TerminalTabView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { TerminalOutput } from '../../../domain/services/office-store/OfficeStore';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';
import { useOfficeState } from '../../app/OfficeHooks';
import { openScreen } from './TerminalScreen';

/**
 * One terminal tab, drawn with xterm.js: what it printed before the pane opened, then its output live. What the reader
 * types goes to the shell, and the shell takes the pane's size.
 */
export function TerminalPane({ tab }: { tab: TerminalTabView }) {
  const { t } = useTranslation();
  const store = useInjection(OfficeStore);
  const online = useOfficeState().connection === 'online';
  const host = useRef<HTMLDivElement>(null);
  const tabId = tab.id;

  useEffect(() => {
    const element = host.current;
    if (!element || !online) return;
    const screen = openScreen(element);
    let disposed = false;
    // Until the history arrives, live output waits; afterwards only what is newer than what was shown goes on screen.
    let shown: number | undefined;
    const early: TerminalOutput[] = [];
    const show = (output: TerminalOutput) => {
      if (shown !== undefined && output.seq <= shown) return;
      screen.write(output.data);
      shown = output.seq;
    };
    const stop = store.subscribeTerminal(tabId, (output) =>
      shown === undefined ? early.push(output) : show(output),
    );
    void store.terminalHistory(tabId).then(([history]) => {
      if (disposed) return;
      screen.write(history?.text ?? '');
      shown = history?.seq ?? 0;
      for (const output of early) show(output);
    });
    screen.onInput((data) => void store.command('terminals.write', { tabId, data }));
    let size = '';
    const resize = () => {
      const fitted = screen.fit();
      if (!fitted || `${fitted.cols}x${fitted.rows}` === size) return;
      size = `${fitted.cols}x${fitted.rows}`;
      void store.command('terminals.resize', { tabId, ...fitted });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    screen.focus();
    return () => {
      disposed = true;
      stop();
      observer.disconnect();
      screen.dispose();
    };
  }, [store, tabId, online]);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#09090b]">
      {tab.status === 'exited' && (
        <p role="status" className="border-b border-zinc-800 px-3 py-1 text-xs text-zinc-400">
          {t('dock.terminal.exited', { code: tab.exitCode ?? '?' })}
        </p>
      )}
      <div ref={host} data-testid="terminal-screen" className="min-h-0 flex-1 p-1.5" />
    </div>
  );
}
