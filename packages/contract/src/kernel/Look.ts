export const LOOK_RANGES = { skin: 6, hair: 8, hairStyle: 6, shirt: 8, accessory: 4 } as const;

export type Look = { readonly [K in keyof typeof LOOK_RANGES]: number };
