/** Which build of the console the office serves: a tab that loaded another one is out of date. */
export abstract class ConsoleBuild {
  /** The served build's id; none when no built console is served (as in dev, where the dev server serves it). */
  abstract id(): string | undefined;
}
