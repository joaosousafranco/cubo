import { z } from 'zod';

export const FolderQuery = z.object({ path: z.string().optional() });

export type FolderQuery = z.infer<typeof FolderQuery>;
