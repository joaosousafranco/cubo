/** The open tab itself: the build its page came from, whether the person is busy in it, and reloading it. */
export type BrowserTab = {
  /** The console build the page names, as the office served it; none when the page names none (as in dev). */
  loadedBuild(): string | undefined;
  /** Whether the person is writing in a box: a text field, a text area or editable text has the focus. */
  typing(): boolean;
  /** Whether a dialog is open in the tab. */
  dialogOpen(): boolean;
  reload(): void;
};
