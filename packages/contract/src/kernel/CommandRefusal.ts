/**
 * Why the office refused to start a command it would have run itself: a limit stops it, named by its title, or the
 * command names the office's own address. The console words it in the user's language.
 */
export type CommandRefusal =
  { readonly kind: 'limit'; readonly limit: string } | { readonly kind: 'officeAddress' };
