import { z } from 'zod';

/** Whatever the address carries: `UsageQueries` reads the period and floor itself and falls back to this week. */
export const UsageQuery = z.record(z.string(), z.unknown());

export type UsageQuery = z.infer<typeof UsageQuery>;
