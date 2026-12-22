import { type Options, type UserEvent, userEvent } from '@testing-library/user-event';

// user-event waits a macrotask after every key and pointer action unless `delay` is null. Each test
// sets up its user here; the options it passes (`advanceTimers` under fake timers, a pointer-events
// check) are kept.
export const setupUser = (options?: Options): UserEvent =>
  userEvent.setup({ delay: null, ...options });
