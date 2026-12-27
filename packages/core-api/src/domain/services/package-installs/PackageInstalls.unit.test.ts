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
      failureCodes: { 126: 'cancelled' },
    });

    // Assert
    expect(failure).toMatchObject({ why, output });
  });

  it.each([
    ['done', { code: 0 }, undefined],
    ['done by another of its codes', { code: 3 }, undefined],
    ['failed', { code: 1, stderr: 'no disk' }, 'exited'],
    ['refused', { code: 126 }, 'cancelled'],
    ['done once the computer restarts', { code: 7 }, undefined],
  ] as const)(
    'carries the real end of a run that was still going at the limit: %s',
    async (_case, end, why) => {
      // Arrange
      const { subject } = installs({ 'brew x': { laterEnds: end } });
      const [, failure] = await subject.run({
        program: 'brew',
        args: ['x'],
        canStop: false,
        doneCodes: [3],
        restartCodes: [7],
        failureCodes: { 126: 'cancelled' },
      });

      // Act
      const [done, endFailure] = (await failure?.ended) ?? [];

      // Assert
      expect(failure?.why).toBe('still-running');
      const succeeded = 'code' in end && end.code === 7 ? 'restart-pending' : true;
      expect(done).toBe(why === undefined ? succeeded : undefined);
      expect(endFailure?.why).toBe(why);
    },
  );
});
