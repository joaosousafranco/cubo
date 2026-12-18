import type { ColleagueOrigin } from '@cubo/contract/kernel/Transcript';

const BRIEF_FROM = '\n\nA sub-task from ';
const REPORT_HEADER = /^.+? finished the sub-task ".*?" and reports:\n\n/s;

/** A colleague's brief or report, as its card shows it: who sent it and what they wrote, without the office's wording. */
export type ColleagueMessage = {
  readonly kind: ColleagueOrigin['kind'];
  readonly name: string;
  /** Nothing for a report of a sub-task that ended without a reply. */
  readonly body?: string;
};

/** Colleagues' briefs and reports, as their cards show them. */
export class ColleagueMessages {
  colleagueMessage(text: string, from: ColleagueOrigin): ColleagueMessage {
    if (from.kind === 'brief') {
      const at = text.lastIndexOf(BRIEF_FROM);
      return { kind: 'brief', name: from.name, body: (at < 0 ? text : text.slice(0, at)).trim() };
    }
    const header = REPORT_HEADER.exec(text);
    return {
      kind: 'report',
      name: from.name,
      ...(header ? { body: text.slice(header[0].length).trim() } : {}),
    };
  }
}
