export const DEPARTMENT_COLORS = [
  'violet',
  'emerald',
  'sky',
  'amber',
  'rose',
  'teal',
  'orange',
  'slate',
] as const;

export type DepartmentColor = (typeof DEPARTMENT_COLORS)[number];
