import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Why a script cannot be kept, or a change to one cannot be made. */
export type KeptScriptWhy =
  | 'backslash'
  | 'path'
  | 'extension'
  | 'name'
  | 'description'
  | 'usage'
  | 'saves'
  | 'uses'
  | 'notText'
  | 'tooLarge'
  | 'notUtf8'
  | 'nul'
  | 'proposals'
  | 'unreadable'
  | 'link'
  | 'dropKept'
  | 'taken'
  | 'clash'
  | 'floorGone'
  | 'missing';

/** The script and the floor a refusal is about, when it names them. */
export type KeptScriptSubject = { readonly script?: string; readonly floor?: string };

/**
 * A script the office cannot keep, or a change to one it cannot make. The message says why to the agent; `why`, with the
 * script and floor it names, lets the console say it in the reader's language.
 */
export class InvalidKeptScriptFailure extends Failure {
  readonly script?: string;
  readonly floor?: string;

  constructor(
    public readonly message: string,
    public readonly why: KeptScriptWhy,
    subject: KeptScriptSubject = {},
  ) {
    super();
    if (subject.script !== undefined) this.script = subject.script;
    if (subject.floor !== undefined) this.floor = subject.floor;
  }
}
