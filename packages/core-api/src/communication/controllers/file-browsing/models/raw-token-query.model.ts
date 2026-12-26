import { z } from 'zod';

/** The workspace a raw file token is asked for. */
export const RawTokenQuery = z.object({
  floorId: z.string().min(1),
  workspaceId: z.string().min(1),
});

export type RawTokenQuery = z.infer<typeof RawTokenQuery>;
