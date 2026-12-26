const PREFIX = 'cubo';

export type SessionStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** What one browser tab keeps for the office: it survives a reload and is gone when the tab closes. */
export class SessionStore {
  constructor(private readonly storage: SessionStorage) {}

  read(name: string): string | null {
    return this.storage.getItem(`${PREFIX}.${name}`);
  }

  write(name: string, value: string): void {
    this.storage.setItem(`${PREFIX}.${name}`, value);
  }

  remove(name: string): void {
    this.storage.removeItem(`${PREFIX}.${name}`);
  }
}
