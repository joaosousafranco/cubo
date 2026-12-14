/**
 * The tools the office gives an agent type's people beyond their harness's own: a test browser of the task's own, the
 * floor's terminal tabs and the floor's browser tabs, the last two shared with the user.
 */
export const OFFICE_TOOLS = ['browser', 'terminal', 'web'] as const;

export type OfficeToolName = (typeof OFFICE_TOOLS)[number];

/** What an agent type decides about its office tools; none decided means the defaults. */
export type OfficeToolChoice = {
  readonly id: string;
  readonly builtIn: boolean;
  readonly tools?: readonly OfficeToolName[];
};

/**
 * The office tools an agent type uses: those it was given, or else the defaults: every type uses the floor's terminal
 * and browser, and the built-in QAs also test in a browser of their own.
 */
export function officeToolsOf(type: OfficeToolChoice): readonly OfficeToolName[] {
  if (type.tools) return type.tools;
  return type.builtIn && BROWSER_TESTERS.includes(type.id) ? OFFICE_TOOLS : ['terminal', 'web'];
}

/** The built-in types that test in a browser of their own. */
const BROWSER_TESTERS: readonly string[] = ['automation-qa', 'functional-qa'];

/** The tools chosen, each once, in their usual order. */
export function chosenTools(tools: readonly OfficeToolName[]): readonly OfficeToolName[] {
  return OFFICE_TOOLS.filter((tool) => tools.includes(tool));
}

/** The name a task's test browser's pictures go out under, as a floor browser tab's go out under the tab's id. */
export function testBrowserTabId(taskId: string): string {
  return `task:${taskId}`;
}
