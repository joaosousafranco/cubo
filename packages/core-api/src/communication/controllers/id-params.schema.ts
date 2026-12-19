import { z } from 'zod';

/** The ids routes carry in their paths, shared by the controllers that read them. */
export const FloorParams = z.object({ floorId: z.string() });

export type FloorParams = z.infer<typeof FloorParams>;

export const WorkspaceParams = z.object({ floorId: z.string(), workspaceId: z.string() });

export type WorkspaceParams = z.infer<typeof WorkspaceParams>;

export const TaskParams = z.object({ taskId: z.string() });

export type TaskParams = z.infer<typeof TaskParams>;

export const TabParams = z.object({ tabId: z.string() });

export type TabParams = z.infer<typeof TabParams>;

export const CommandNameParams = z.object({ name: z.string() });

export type CommandNameParams = z.infer<typeof CommandNameParams>;

export const ScriptParams = z.object({ scriptId: z.string() });

export type ScriptParams = z.infer<typeof ScriptParams>;
