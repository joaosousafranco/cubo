export const RUN_MODES = ['manual', 'plan', 'streamlined', 'yolo'] as const;

export type RunMode = (typeof RUN_MODES)[number];
