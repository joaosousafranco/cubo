import { z } from 'zod';

export const NewFolderRequest = z.object({
  path: z.string().min(1).max(4000),
  name: z.string().max(4000),
});

export type NewFolderRequest = z.infer<typeof NewFolderRequest>;
