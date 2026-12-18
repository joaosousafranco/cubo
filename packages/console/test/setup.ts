import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';

import i18n from '../src/ui/i18n/i18n';

/** Every test starts in English, the language settled before anything renders. */
beforeEach(async () => {
  await i18n.changeLanguage('en');
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/** jsdom has no layout, so nothing ever resizes; Radix only needs the constructor to exist. */
class NoResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
globalThis.ResizeObserver ??= NoResizeObserver;
