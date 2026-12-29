import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SidePaneTestBrowsers } from '../../../domain/services/side-pane-test-browsers/SidePaneTestBrowsers';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskTerminalAccess } from '../../../domain/services/task-terminal-access/TaskTerminalAccess';
import { type OfficeTool, ToolRefusal } from '../office-tool/OfficeTool';
import { ToolFamily } from '../tool-family/ToolFamily';

/**
 * The project's own Playwright tests, run so the user can watch them: in the task's folder, one test at a time, in a
 * browser the task's Browser tab shows live while it runs.
 */
@Injectable()
export class TestRunTools extends ToolFamily {
  constructor(
    private readonly browsers: SidePaneTestBrowsers,
    private readonly access: TaskTerminalAccess,
  ) {
    super();
  }

  tools(): OfficeTool[] {
    return [
      this.define({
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
          const seat = await this.access.seat(taskId);
          if (!seat) return Fail(new ToolRefusal('This task has no folder to run tests in.'));
          // An argument holding a space or a quote is quoted, so that the card and “Always” tell where each ends.
          const words = input.args.map((arg) =>
            /^[^\s"]+$/.test(arg) ? arg : JSON.stringify(arg),
          );
          const command = ['playwright', 'test', ...words].join(' ');
          const { allowed, unasked } = await this.access.decide(
            taskId,
            `Run the Playwright tests: ${command}`,
            seat.cwd,
          );
          if (!allowed) {
            return Fail(
              new ToolRefusal(
                unasked ?? 'The user did not allow it. Do not try again unless they ask.',
              ),
            );
          }
          const [report, failure] = await this.browsers.runTests(taskId, seat.cwd, input.args);
          if (failure) return Fail(new ToolRefusal(failure.message));
          const verdict =
            report.exitCode === 0
              ? 'The tests passed.'
              : `The tests failed (exit ${report.exitCode}).`;
          return Ok(`${verdict}\n\n${report.output.trim() || '(no output)'}`);
        },
      }),
    ];
  }
}
