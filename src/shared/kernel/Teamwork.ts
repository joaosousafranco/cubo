/**
 * How a task's person shares their task with colleagues. `share`: parts, checks and parallel work go to colleagues, and each
 * report comes back as it is ready. `lean`: only work their agent type does not or may not do goes out, and the reports
 * come back together, so the person picks the task up once. `alone`: nothing goes out; the person does it all.
 */
export const TEAMWORK_MODES = ['share', 'lean', 'alone'] as const;

export type TeamworkMode = (typeof TEAMWORK_MODES)[number];
