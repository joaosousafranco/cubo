import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { FakeTestBrowsers } from '../../../../test/FakeTestBrowsers';
import { BrowserFailure } from '../../../domain/models/BrowserFailure';
import type { SidePaneTestBrowsers } from '../../../domain/services/side-pane-test-browsers/SidePaneTestBrowsers';
import type { TaskTerminalAccess } from '../../../domain/services/task-terminal-access/TaskTerminalAccess';
import { TestRunTools } from './TestRunTools';

const SEAT = { floorId: 'floor-1', name: 'Ada', cwd: '/work/shop.worktrees/cart' };
const CALLER = { taskId: 'task-1' };

function setup({ seated = true, allow = true, unasked = '' } = {}) {
  const browsers = new FakeTestBrowsers();
  const asked: string[] = [];
  const access = mock<TaskTerminalAccess>({
    seat: async () => (seated ? SEAT : undefined),
    decide: async (_taskId: string, title: string) => {
      asked.push(title);
      return { allowed: allow, ...(unasked ? { unasked } : {}) };
    },
  });
  const sidePane = mock<SidePaneTestBrowsers>({
    runTests: (taskId: string, cwd: string, args: readonly string[]) =>
      browsers.runTests(taskId, cwd, args),
  });
  const [tool] = new TestRunTools(sidePane, access).tools();
  return { browsers, asked, tool: tool! };
}

describe('TestRunTools', () => {
  it('runs the project’s Playwright tests in the task’s folder, once the user allows it', async () => {
    // Arrange
    const { browsers, asked, tool } = setup();

    // Act
    const reply = await tool.call(CALLER, { args: ['e2e/cart.spec.ts'] });

    // Assert
    expect({ reply, asked, runs: browsers.runs }).toEqual({
      reply: { text: 'The tests passed.\n\n3 passed (2.1s)', isError: false },
      asked: ['Run the Playwright tests: playwright test e2e/cart.spec.ts'],
      runs: [{ taskId: 'task-1', cwd: '/work/shop.worktrees/cart', args: ['e2e/cart.spec.ts'] }],
    });
  });

  it('says how a failed run ended, and when it printed nothing', async () => {
    // Arrange
    const { browsers, tool } = setup();
    browsers.runResult = Ok({ exitCode: 1, output: '  ' });

    // Act
    const reply = await tool.call(CALLER, {});

    // Assert
    expect(reply).toEqual({ text: 'The tests failed (exit 1).\n\n(no output)', isError: false });
  });

  it('says why nobody was asked, when that is why nothing ran', async () => {
    // Arrange
    const { browsers, tool } = setup({ allow: false, unasked: 'Too many already wait.' });

    // Act
    const reply = await tool.call(CALLER, {});

    // Assert
    expect({ reply, runs: browsers.runs }).toEqual({
      reply: { text: 'Too many already wait.', isError: true },
      runs: [],
    });
  });

  it('refuses without a folder, without the user’s leave, or when the run cannot start', async () => {
    // Arrange
    const unseated = setup({ seated: false });
    const refused = setup({ allow: false });
    const failing = setup();
    failing.browsers.runResult = Fail(
      new BrowserFailure('This project does not have Playwright installed.'),
    );

    // Act
    const replies = [
      await unseated.tool.call(CALLER, {}),
      await refused.tool.call(CALLER, {}),
      await failing.tool.call(CALLER, {}),
    ];

    // Assert
    expect(replies).toEqual([
      { text: 'This task has no folder to run tests in.', isError: true },
      { text: 'The user did not allow it. Do not try again unless they ask.', isError: true },
      { text: 'This project does not have Playwright installed.', isError: true },
    ]);
  });

  it('asks under a title that shows where one argument ends and the next begins', async () => {
    // Arrange
    const { asked, tool } = setup();

    // Act
    await tool.call(CALLER, { args: ['-g', 'pays refunds'] });
    await tool.call(CALLER, { args: ['-g', 'pays', 'refunds'] });
    await tool.call(CALLER, { args: ['-g', '"pays', 'refunds"', ''] });

    // Assert
    expect(asked).toEqual([
      'Run the Playwright tests: playwright test -g "pays refunds"',
      'Run the Playwright tests: playwright test -g pays refunds',
      'Run the Playwright tests: playwright test -g "\\"pays" "refunds\\"" ""',
    ]);
  });
});
