/** The open tab itself: whether the person is typing in it, and reloading it. */
export type BrowserTab = {
  /** Whether the person is writing in a box: a text field, a text area or editable text has the focus. */
  typing(): boolean;
  reload(): void;
};
