import { FakePrograms } from '../../../../test/FakePrograms';
import { INSTALL_OUTPUT_KEPT, INSTALL_TIMEOUT_MS, PackageInstalls } from './PackageInstalls';

const installs = (answers: ConstructorParameters<typeof FakePrograms>[0]) => {
  const runner = new FakePrograms(answers);
  return { subject: new PackageInstalls(runner), runner };
};

describe('PackageInstalls', () => {
  it('runs the program with the arguments given, the install’s time limit and the output kept', async () => {
    // Arrange
    const { subject, runner } = installs({ 'brew a b': {} });

    // Act
    const [, failure] = await subject.run({ program: 'brew', args: ['a', 'b'], canStop: true });

    // Assert
    expect(failure).toBeUndefined();
    expect(runner.changes).toEqual([
      {
        program: 'brew',
        args: ['a', 'b'],
        limits: { timeoutMs: INSTALL_TIMEOUT_MS, maxBytes: INSTALL_OUTPUT_KEPT, canStop: true },
      },
    ]);
  });

  it.each([
    ['exits with an error', { code: 1, stdout: 'out', stderr: 'err' }, 'exited', 'out\nerr'],
    ['exits with a code that says the person said no', { code: 126 }, 'cancelled', ''],
    ['took too long and was stopped', 'timeout', 'timed-out', ''],
    ['took too long and runs on', 'still-running', 'still-running', ''],
    ['is not there', 'missing', 'could-not-start', ''],
  ] as const)('fails when the program %s', async (_case, answer, why, output) => {
    // Arrange
    const { subject } = installs({ 'brew x': answer });

    // Act
    const [, failure] = await subject.run({
      program: 'brew',
      args: ['x'],
      canStop: true,
      cancelCodes: [126],
    });

    // Assert
    expect(failure).toMatchObject({ why, output });
  });
});
