import type { Design } from './Design';

/** What makes a page answer the user: a script, an inline handler, or a link to another screen of its option. */
const RESPONDS = /<script[\s>]|\son[a-z]+\s*=|data-screen\s*=|href\s*=\s*["']?#screen-/i;

/**
 * The screens of a mock-up that are still pictures: nothing in them answers a click, so the user cannot try the
 * experience. Named by their option's letter and their title.
 */
export function stillScreens(design: Design): string[] {
  return design.options.flatMap((option) =>
    option.screens
      .filter((screen) => !RESPONDS.test(screen.html))
      .map((screen) => `${option.id.toUpperCase()} "${screen.title}"`),
  );
}
