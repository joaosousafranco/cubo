import { z } from 'zod';

/** The token stays in the path, so a page's relative links (its styles, scripts and pictures) reach their files too. */
export const RawFileParams = z.object({
  token: z.string(),
  floorId: z.string(),
  workspaceId: z.string(),
  /** The file's path, one segment each, as the router splits it. */
  path: z
    .array(z.string())
    .optional()
    .transform((segments) => (segments ?? []).join('/')),
});

export type RawFileParams = z.infer<typeof RawFileParams>;
