/** The secrets of the office, which no outside text may carry into an agent's conversation: its token and its connections' sign-ins. */
export abstract class OfficeSecrets {
  abstract list(): Promise<readonly string[]>;
}
