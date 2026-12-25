import type { EntrySource } from './Notebook';

/** Where a kept script is: only on the floor it came from, or on every floor. */
export const SCRIPT_SCOPES = ['floor', 'global'] as const;

export type ScriptScope = (typeof SCRIPT_SCOPES)[number];

export const MAX_SCRIPT_NAME = 64;
export const MAX_SCRIPT_DESCRIPTION = 300;
export const MAX_SCRIPT_USAGE = 300;
/** What a proposal says it saves: one sentence. */
export const MAX_SCRIPT_SAVES = 200;
/** The most tools a proposal names as the ones its script uses. */
export const MAX_SCRIPT_USES = 10;
/** The longest name of a tool a script uses, such as `node` or `jq`. */
export const MAX_SCRIPT_TOOL_NAME = 40;
/** The largest script the office keeps, in bytes. */
export const MAX_SCRIPT_BYTES = 100 * 1024;
/** The most scripts one task proposes. */
export const MAX_SCRIPT_PROPOSALS = 3;
/** The most kept scripts a task's first prompt lists. */
export const MAX_LISTED_SCRIPTS = 30;
/** Where in its folder an agent writes a script it means to keep: ignored by git, like staged attachments. */
export const SCRIPT_STAGING = '.cubo/scripts';
/** What a script's usage line writes where the script's full path goes. */
export const SCRIPT_PATH_TOKEN = '{path}';

/** Where a script came from: the task and person that proposed it. */
export type ScriptSource = EntrySource;

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Names Windows keeps for devices: a file called so cannot be written there. */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/;

/** What a kept script may be called. */
export class KeptScriptNames {
  /** A kebab-case name of at most {@link MAX_SCRIPT_NAME} characters, and not one Windows keeps for a device. */
  isName(text: string): boolean {
    return text.length <= MAX_SCRIPT_NAME && NAME.test(text) && !RESERVED.test(text);
  }
}
