import { Injectable } from '@nestjs/common';

/**
 * What the office tells a task's agent about a proposed tool once it is decided or installed. Only the tool's name, which
 * was checked as a short word, and a version checked the same way are in it: the agent's own `why`, `instead` and
 * `evidence` are never repeated, because another task that joined the proposal reads these messages too, and nothing an
 * installer printed is.
 */
@Injectable()
export class ToolDecisionMessages {
  /**
   * *Use what's installed*: the person may have run the command themselves, so this says nothing about an install and has
   * the agent look for the tool first. A later task may propose it.
   */
  skipped(tool: string): string {
    return `[From the office] The user answered "use what’s installed" for ${tool}. It may be on this computer now, so check for it before using it, and if it is not there carry on with what you said you would do instead, or without it. You may propose ${tool} again in a later task.`;
  }

  /** *Decline*: no one proposes the tool on this floor again until the user allows it. */
  declined(tool: string): string {
    return `[From the office] The user declined ${tool} on this floor. Do not propose it again here. Carry on with what you said you would do instead, or without it.`;
  }

  /** The office installed it; `version` is what the package manager records. */
  installed(tool: string, version?: string, restartPending?: boolean): string {
    const named = version ? `${tool} ${version}` : tool;
    const restart = restartPending ? ' It may work only after the computer restarts.' : '';
    return `[From the office] ${named} is installed; use it.${restart} Do not install anything by hand or with sudo.`;
  }

  /** The install ended without error, and nothing confirms it. */
  unconfirmed(tool: string): string {
    return `[From the office] The install of ${tool} ended without an error, but the office could not confirm it. Check that ${tool} runs before using it. Do not install anything by hand or with sudo.`;
  }

  /** The approved install did not end installed; the package may still be partly or wholly there. */
  notInstalled(tool: string): string {
    return `[From the office] The install of ${tool} did not finish. Check whether ${tool} runs before using it. Do not install it by hand or with sudo. If it is not there, carry on with what you said you would do instead, or without it.`;
  }
}
