import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import type { TestBrowsers } from '../../domain/ports/TestBrowsers';
import { defineTool, type OfficeTool, ToolRefusal } from './OfficeTool';
import type { TerminalAccess } from './TerminalTools';

/**
 * The project's own Playwright tests, run so the user can watch them: in the task's folder, one test at a time, in a
 * browser the task's Browser tab shows live while it runs.
 */
export function testRunTools(browsers: Pick<TestBrowsers, 'runTests'>, access: TerminalAccess): OfficeTool[] {
  return [
    defineTool({
      name: 'browser_run_tests',
      description:
        'Runs the project’s own Playwright tests (its playwright.config and its installed @playwright/test) in your ' +
        'working folder, one at a time in Chromium, so the user can watch them in your task’s Browser tab. Answers with ' +
        'how the run ended and the end of what it printed. The user also watches the run live in the side pane, as a tab ' +
        'of the floor browser tagged with your name. Name test files, or pass other Playwright options, in `args`.',
      input: z.object({
        args: z
          .array(z.string())
          .max(40)
          .default([])
          .describe(
            'Test files and Playwright test options, as on its command line: ["e2e/cart.spec.ts", "-g", "pays"].',
          ),
      }),
      run: async ({ taskId }, input) => {
        const seat = await access.seat(taskId);
        if (!seat) return Fail(new ToolRefusal('This task has no folder to run tests in.'));
        const command = ['playwright', 'test', ...input.args].join(' ');
        if (!(await access.approve(taskId, `Run the Playwright tests: ${command}`, seat.cwd))) {
          return Fail(new ToolRefusal('The user did not allow it. Do not try again unless they ask.'));
        }
        const [report, failure] = await browsers.runTests(taskId, seat.cwd, input.args);
        if (failure) return Fail(new ToolRefusal(failure.message));
        const verdict = report.exitCode === 0 ? 'The tests passed.' : `The tests failed (exit ${report.exitCode}).`;
        return Ok(`${verdict}\n\n${report.output.trim() || '(no output)'}`);
      },
    }),
  ];
}
