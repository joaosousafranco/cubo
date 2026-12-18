/** Messages the app shows the user when it has no other way to tell them. */
export interface Dialog {
  error(title: string, message: string): void;
}
