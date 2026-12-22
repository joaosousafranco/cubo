import { act } from '@testing-library/react';
import type { ColorSchemeQuery, ThemeEnvironment } from '../src/ui/theme/Theme';

/** A page and computer whose light or dark preference tests can flip. */
export class FakeThemeEnvironment implements ThemeEnvironment {
  readonly classes = new Set<string>();
  systemDark = false;
  private listeners = new Set<() => void>();

  readonly root = {
    classList: {
      toggle: (name: string, force?: boolean) => {
        if (force) this.classes.add(name);
        else this.classes.delete(name);
        return this.classes.has(name);
      },
    },
  };

  readonly media = (_query: string): ColorSchemeQuery => {
    const listeners = this.listeners;
    const matches = () => this.systemDark;
    return {
      get matches() {
        return matches();
      },
      addEventListener: (_type, listener) => void listeners.add(listener),
      removeEventListener: (_type, listener) => void listeners.delete(listener),
    };
  };

  get listening(): number {
    return this.listeners.size;
  }

  switchSystem(dark: boolean): void {
    this.systemDark = dark;
    // The listeners set React state: inside act, as the browser's own change would land.
    act(() => {
      for (const listener of this.listeners) listener();
    });
  }
}
