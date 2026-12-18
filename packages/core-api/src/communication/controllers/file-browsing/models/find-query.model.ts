import { z } from 'zod';

export const FindQuery = z.object({ q: z.string().optional() });

export type FindQuery = z.infer<typeof FindQuery>;
