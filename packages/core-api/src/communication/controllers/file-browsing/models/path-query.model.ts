import { z } from 'zod';

export const PathQuery = z.object({ path: z.string().optional() });

export type PathQuery = z.infer<typeof PathQuery>;
