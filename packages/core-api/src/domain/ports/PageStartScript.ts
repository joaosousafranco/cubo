/** What a browser the office started runs in every document, in the office's own world, before the page's scripts. */
export abstract class PageStartScript {
  abstract readonly atStart: string;
}
