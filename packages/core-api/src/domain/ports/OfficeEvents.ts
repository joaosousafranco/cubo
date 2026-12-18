import type { NoticeBody } from '@cubo/contract/contract/Notices';
import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';

import type { BrowserFrame } from '../models/Browser';
import type { Task } from '../models/Task';

export type OfficeEvent =
  | { readonly type: 'office.changed' }
  /** Something the user hears about: a toast now and a line in the notifications list. */
  | { readonly type: 'notice'; readonly notice: NoticeBody }
  | { readonly type: 'task.changed'; readonly task: Task }
  /** Entries added or changed; `replace` when they are the whole conversation, written anew. */
  | {
      readonly type: 'transcript.changed';
      readonly taskId: string;
      readonly entries: readonly TranscriptEntry[];
      readonly replace?: true;
    }
  /** A terminal's newest output, numbered; it goes out at once, already batched. */
  | {
      readonly type: 'terminal.output';
      readonly tabId: string;
      readonly seq: number;
      readonly data: string;
    }
  /** The newest picture of a browser tab someone watches; it goes out at once, already throttled. */
  | { readonly type: 'browser.frame'; readonly tabId: string; readonly frame: BrowserFrame };

export abstract class OfficeEvents {
  abstract publish(event: OfficeEvent): void;
}
