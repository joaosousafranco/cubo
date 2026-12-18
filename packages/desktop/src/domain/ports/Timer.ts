/** Runs something later, unless cancelled first. */
export type Timer = (ms: number, action: () => void) => () => void;
