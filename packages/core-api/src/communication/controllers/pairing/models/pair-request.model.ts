import { z } from 'zod';

export const PairRequest = z.object({
  code: z.string().min(1).max(200),
});

export type PairRequest = z.infer<typeof PairRequest>;
