/** What this browser keeps between visits, by name; null when it keeps nothing under that name. */
export type KeptValues = {
  read(name: string): string | null;
  write(name: string, value: string): void;
};
