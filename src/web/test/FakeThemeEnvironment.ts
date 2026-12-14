import type { ColorSchemeQuery, ThemeEnvironment } from '../ui/theme/Theme';

/** A page and computer whose light or dark preference tests can flip. */
export class FakeThemeEnvironment implements ThemeEnvironment {
  readonly values = new Map<string, string>();
  readonly classes = new Set<string>();
  systemDark = false;
  private listeners = new Set<() => void>();

  readonly storage = {
    getItem: (key: string) => this.values.get(key) ?? null,
    setItem: (key: string, value: string) => void this.values.set(key, value),
  };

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
    for (const listener of this.listeners) listener();
  }
}
