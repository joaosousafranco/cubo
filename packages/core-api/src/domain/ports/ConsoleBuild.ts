/** The console build the office serves: a tab that loaded another one is out of date. */
export abstract class ConsoleBuild {
  /** The served build's id; none when no built console is served (as in dev, where the dev server serves it). */
  abstract id(): string | undefined;

  /** The folder the served build's files are in; none when no built console is served. */
  abstract folder(): string | undefined;

  /**
   * The served build's page, naming its build in `<meta name="cubo-build" content="…">`, so a tab knows which build it
   * loaded; none when no built console is served.
   */
  abstract page(): string | undefined;
}
