import { z } from 'zod';

/** The workspace id of a floor's own folder; a task's worktree or copy goes by the task's id. */
export const FLOOR_WORKSPACE = 'floor';

export const workspaceSchema = z.object({
  id: z.string(),
  kind: z.enum(['floor', 'worktree', 'copy']),
  name: z.string(),
  path: z.string(),
  branch: z.string().optional(),
});

export const listingSchema = z.object({
  entries: z.array(
    z.object({
      name: z.string(),
      path: z.string(),
      kind: z.enum(['file', 'folder']),
      size: z.number().optional(),
    }),
  ),
  truncated: z.boolean(),
});

export const fileContentSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), text: z.string(), size: z.number() }),
  z.object({ kind: z.literal('binary'), size: z.number() }),
  z.object({ kind: z.literal('tooLarge'), size: z.number() }),
]);

export const CHANGE_KINDS = ['modified', 'added', 'deleted', 'untracked', 'renamed'] as const;

export const fileChangeSchema = z.object({
  path: z.string(),
  change: z.enum(CHANGE_KINDS),
  /** The old path of a rename or a copy. */
  from: z.string().optional(),
});

export const fileDiffSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), before: z.string(), after: z.string() }),
  z.object({ kind: z.literal('binary') }),
  z.object({ kind: z.literal('tooLarge') }),
  z.object({ kind: z.literal('none') }),
]);

/** The files a search found in a floor's folder, shortest paths first. */
export const foundFilesSchema = z.object({ paths: z.array(z.string()), truncated: z.boolean() });

export const ARTIFACT_CHANGES = ['new', 'changed', 'deleted'] as const;

export const taskArtifactsSchema = z.object({
  workspaceId: z.string().optional(),
  files: z.array(z.object({ path: z.string(), change: z.enum(ARTIFACT_CHANGES) })),
  truncated: z.boolean(),
  /** The list could not be read: it is empty, and says nothing about what the work changed. */
  known: z.literal(false).optional(),
});

export type WorkspaceView = z.infer<typeof workspaceSchema>;
export type ListingView = z.infer<typeof listingSchema>;
export type FileEntryView = ListingView['entries'][number];
export type FileContentView = z.infer<typeof fileContentSchema>;
export type ChangeKind = (typeof CHANGE_KINDS)[number];
export type FileChangeView = z.infer<typeof fileChangeSchema>;
export type FileDiffView = z.infer<typeof fileDiffSchema>;
export type FoundFilesView = z.infer<typeof foundFilesSchema>;
export type ArtifactChange = (typeof ARTIFACT_CHANGES)[number];
export type TaskArtifactsView = z.infer<typeof taskArtifactsSchema>;
