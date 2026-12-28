import { Failure } from '@jsfsi-core/ts-crossplatform';
import type { ResolveWhy } from './ResolveFailure';
import type { PackageManager } from './ToolCatalogue';

/**
 * Why a tool proposal is not taken:
 * - `task-gone`: the task is not there;
 * - `text`: `why`, `instead` or `evidence` is missing or too long;
 * - `tool-name`, `package`: a name or id is not shaped like one;
 * - `id-differs`: an id is not the catalogue's for a tool the catalogue knows;
 * - `declined`: the user declined the tool on this floor;
 * - `skipped`: the user answered *Use what's installed* for this task;
 * - `in-progress`: the user approved it, and it is not installed yet;
 * - `system`: the office does not run installs on this system;
 * - `elevation`: the person runs the plan's command themselves, so the office has nothing to approve;
 * - `limit`: the task has proposed its share;
 * - `ids-differ`: a pending proposal for the tool names other ids;
 * - `plan`: what the manager found cannot be turned into a plan the office builds itself;
 * - `state`: the proposal is not where the move needs it to be;
 * - `digest`: the plan the user approved is not the one stored;
 * - `stale`: the proposal was approved again, or ran, since the card the user approved from was shown;
 * - `key`: the office's proposal key cannot be read, so no digest can be checked;
 * or why the manager's own answer refused it.
 */
export type RefusalWhy =
  | 'task-gone'
  | 'text'
  | 'tool-name'
  | 'package'
  | 'id-differs'
  | 'declined'
  | 'skipped'
  | 'in-progress'
  | 'system'
  | 'elevation'
  | 'limit'
  | 'ids-differ'
  | 'plan'
  | 'state'
  | 'digest'
  | 'stale'
  | 'key'
  | ResolveWhy;

/** A proposal or a decision the office refuses, with a reason an agent and a person can read. */
export class ProposalRefusal extends Failure {
  constructor(
    public readonly why: RefusalWhy,
    public readonly message: string,
    /** Names the manager's own search gave, for the agent to propose again with one. */
    public readonly nearNames: readonly string[] = [],
    public readonly manager?: PackageManager,
  ) {
    super();
  }
}
