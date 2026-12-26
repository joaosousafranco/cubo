/** The office's access token: the file token the console sends with every request. */
export abstract class OfficeToken {
  abstract token(): Promise<string>;
}
