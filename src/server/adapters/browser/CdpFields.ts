/** Reading what the DevTools protocol answers, which is untyped JSON, without casts. */
export type Fields = Record<string, unknown>;

export const text = (fields: Fields, key: string): string => {
  const value = fields[key];
  return typeof value === 'string' ? value : '';
};

export const number = (fields: Fields, key: string): number => {
  const value = fields[key];
  return typeof value === 'number' ? value : 0;
};

export const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const record = (fields: Fields, key: string): Fields => {
  const value = fields[key];
  return isFields(value) ? value : {};
};

export const list = (fields: Fields, key: string): Fields[] => {
  const value = fields[key];
  return Array.isArray(value) ? value.filter(isFields) : [];
};
