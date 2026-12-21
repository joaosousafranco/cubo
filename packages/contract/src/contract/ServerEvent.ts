import type { TranscriptEntry } from '../kernel/Transcript';
import type { Notice } from './Notices';
import type { OfficeSnapshot, TaskView } from './OfficeSnapshot';

export type ServerEvent =
  | { readonly type: 'snapshot'; readonly snapshot: OfficeSnapshot }
  | { readonly type: 'notice'; readonly notice: Notice }
  | { readonly type: 'tasks'; readonly tasks: readonly TaskView[] }
  /** Entries added or changed; `replace` when they are the whole conversation, written anew after a rewind. */
  | {
      readonly type: 'transcript';
      readonly taskId: string;
      readonly entries: readonly TranscriptEntry[];
      readonly replace?: true;
    }
  | {
      readonly type: 'terminal';
      readonly tabId: string;
      readonly seq: number;
      readonly data: string;
    };
