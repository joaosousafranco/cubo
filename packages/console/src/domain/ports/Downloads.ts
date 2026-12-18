import type { DesignFile } from '@cubo/contract/contract/OfficeSnapshot';

/** Saves a file the office made, as the browser saves a download. */
export type Downloads = {
  save(file: DesignFile): void;
};
