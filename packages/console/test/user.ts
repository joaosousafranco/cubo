import { type Options, type UserEvent, userEvent } from '@testing-library/user-event';
import { flushPromises } from './flush';

// user-event waits a macrotask (a timer, at least a millisecond) after every key and pointer action
// unless `delay` is null, which is most of a test's time. What that wait also gave was room for the
// answers already on their way (a command's result, the render it sets off) to land before the next
// line reads the page; under load a test that reads right after an action fails without it. So each
// action turns the event loop once, inside act, which costs microseconds and keeps that room.
// Each test sets up its user here; the options it passes (`advanceTimers` under fake timers, a
// pointer-events check) are kept.
const settled = <Args extends unknown[], Result>(action: (...args: Args) => Promise<Result>) => {
  return async (...args: Args): Promise<Result> => {
    const result = await action(...args);
    await flushPromises();
    return result;
  };
};

export const setupUser = (options?: Options): UserEvent => {
  const user = userEvent.setup({ delay: null, ...options });

  return {
    setup: (setupOptions) => setupUser({ ...options, ...setupOptions }),
    click: settled(user.click),
    dblClick: settled(user.dblClick),
    tripleClick: settled(user.tripleClick),
    hover: settled(user.hover),
    unhover: settled(user.unhover),
    tab: settled(user.tab),
    keyboard: settled(user.keyboard),
    copy: settled(user.copy),
    cut: settled(user.cut),
    paste: settled(user.paste),
    pointer: settled(user.pointer),
    clear: settled(user.clear),
    deselectOptions: settled(user.deselectOptions),
    selectOptions: settled(user.selectOptions),
    type: settled(user.type),
    upload: settled(user.upload),
  };
};
