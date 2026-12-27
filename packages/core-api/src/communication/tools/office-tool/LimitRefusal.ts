import { ToolRefusal } from './OfficeTool';

/** What an office tool says when a limit refused it: the user was not asked, so it does not blame them. */
export class LimitRefusal extends ToolRefusal {
  constructor(limit: string) {
    super(
      `The office refused this, not the user: the limit “${limit}” stops it. Do not try to get around it.`,
    );
  }
}
