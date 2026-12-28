import type { AppView } from '@cubo/contract/contract/OfficeSnapshot';
import { useInjection } from '@jsfsi-core/ts-react';
import { useEffect, useState } from 'react';

import { Apps } from '../../../domain/models/Apps';
import { OfficeStore } from '../../../domain/services/office-store/OfficeStore';

/** An app as it was when it was opened, with what runs and ran on it since. */
export type OpenApp = {
  readonly app: AppView;
  /** The page as it was opened. */
  readonly html: string | undefined;
  /** Whether Run, or the page, may start the command shown under this name. */
  runnable(command: string): boolean;
  /** Whether the command shown under this name is no longer the app's command of that name. */
  changed(command: string): boolean;
  /** Whether the app has a newer version than the one shown. */
  readonly updated: boolean;
  /** Shows the newer version. */
  load(): void;
};

/** What a new version of an app may change, and so what stays as it was while the app is open. */
function versionOf(app: AppView) {
  const { title, description, page, lead, leads, instructions, commands } = app;
  return { title, description, page, lead, leads, instructions, commands };
}

/**
 * Holds an app as it was opened, so that a new version never puts one command where another was: the person loads it when
 * they ask, or by opening the app again.
 */
export function useOpenApp(live: AppView): OpenApp {
  const { run } = useInjection(OfficeStore);
  const floorApps = useInjection(Apps);
  const [opened, setOpened] = useState(() => versionOf(live));
  const [page, setPage] = useState<{ readonly shown?: string; readonly latest?: string }>({});
  const showsPage = live.grants.page && opened.page !== undefined;

  // Read again whenever the app changes: a new version may change the page and nothing else.
  useEffect(() => {
    if (!showsPage) return;
    let current = true;
    void run('apps.page', { appId: live.id }).then(([answer]) => {
      const latest = floorApps.readPage(answer);
      if (current && latest !== undefined)
        setPage((now) => ({ shown: now.shown ?? latest, latest }));
    });
    return () => {
      current = false;
    };
  }, [run, floorApps, live.id, live.updatedAt, showsPage]);

  const changed = (name: string) => {
    const was = opened.commands.find((each) => each.name === name);
    const is = live.commands.find((each) => each.name === name);
    return !was || !is || was.run !== is.run || was.lead !== is.lead;
  };

  return {
    app: { ...live, ...opened },
    html: page.shown,
    changed,
    runnable: (name) => live.grants.commands.includes(name) && !changed(name),
    updated:
      JSON.stringify(versionOf(live)) !== JSON.stringify(opened) || page.shown !== page.latest,
    load: () => {
      setOpened(versionOf(live));
      setPage(({ latest }) => ({ shown: latest, latest }));
    },
  };
}
