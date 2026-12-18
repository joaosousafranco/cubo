/** The desktop app itself: one running copy per user, told when the user starts another. */
export interface AppLifecycle {
  /** True when this is the only running copy; false when another copy already runs. */
  claimSingleInstance(): boolean;
  onSecondInstance(listener: () => void): void;
  quit(): void;
}
