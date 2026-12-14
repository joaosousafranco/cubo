import { useEffect, useState } from 'react';

import type { DesignView } from '#shared/contract/OfficeSnapshot';

import { readPages } from '../../domain/models/Designs';
import { useCommand } from '../app/OfficeHooks';

/** A design's pages, read again each time it is drawn again; the last ones read stay until then. */
export function useDesignPages(design: DesignView): ReadonlyMap<string, string> | undefined {
  const run = useCommand();
  const [pages, setPages] = useState<ReadonlyMap<string, string>>();
  useEffect(() => {
    let live = true;
    void run('designs.pages', { designId: design.id }).then(([answer]) => {
      if (live) setPages(readPages(answer));
    });
    return () => {
      live = false;
    };
  }, [run, design.id, design.version]);
  return pages;
}
