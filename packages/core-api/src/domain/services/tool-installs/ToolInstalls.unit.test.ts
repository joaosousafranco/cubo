import { Fail, mock, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { FakeInstaller } from '../../../../test/FakeInstaller';
import { FixedOfficeSecrets } from '../../../../test/FixedOfficeSecrets';
import { TestModels } from '../../../../test/TestModels';
import { InstallFailure, type InstallWhy } from '../../models/InstallFailure';
import { StorageFailure } from '../../models/StorageFailure';
import type { ProposedInstall } from '../../models/ToolProposal';
import type { AccountDetails } from '../../ports/AccountDetails';
import type { InstallDone } from '../package-installs/PackageInstalls';
import type { ToolsService } from '../tools-service/ToolsService';
import { ToolInstalls } from './ToolInstalls';

const models = new TestModels();

const [PLAN] = models.installPlans.build({ method: 'brew', packageId: 'jq', version: '1.7.1' });
const JQ: ProposedInstall = {
  plan: PLAN!,
  source: 'homebrew/core',
  publisherVerified: false,
  scope: 'user',
  elevation: 'none',
  command: PLAN!.display,
  known: true,
  managerSays: {},
  pinned: false,
  looksLike: [],
  digest: 'd'.repeat(64),
};

function installs() {
  const installer = new FakeInstaller(models.installPlans);
  installer.record = Ok('1.7.1');
  const rechecks: string[] = [];
  const broken = { check: false };
  const tools = mock<ToolsService>({
    checkAfterInstall: async () => {
      if (broken.check) throw new Error('broken');
      rechecks.push('checked');
    },
  });
  const account = mock<AccountDetails>({ account: () => ({ home: '/Users/ada', user: 'ada' }) });
  const secrets = new FixedOfficeSecrets();
  const subject = new ToolInstalls(
    installer,
    tools,
    models.installerOutput,
    models.toolVersionTexts,
    account,
    secrets,
  );
  return { subject, installer, rechecks, secrets, broken };
}

const failed = (why: InstallWhy, output = ''): Result<InstallDone, InstallFailure> =>
  Fail(new InstallFailure(why, output));
/** The record that could not be read. */
const unread = () => Fail(new InstallFailure('unchecked'));
/** A promise a test ends by hand. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve: (value: T) => resolve(value) };
}

describe('ToolInstalls', () => {
  it('runs the approved plan, says the version brew records and looks for the tools again', async () => {
    // Arrange
    const built = installs();

    // Act
    const outcome = await built.subject.run(JQ);

    // Assert
    expect(outcome).toEqual({ state: 'installed', installedVersion: '1.7.1' });
    expect(built.installer.installed).toEqual([JQ]);
    expect(built.rechecks).toEqual(['checked']);
  });

  it('says the version recorded when it is not the approved one', async () => {
    // Arrange
    const built = installs();
    built.installer.record = Ok('1.8.0');

    // Act
    const outcome = await built.subject.run(JQ);

    // Assert
    expect(outcome).toEqual({ state: 'installed', installedVersion: '1.8.0' });
  });

  it('says the package is missing when the manager ended well and records none', async () => {
    // Arrange
    const built = installs();
    built.installer.record = Ok(undefined);

    // Act
    const outcome = await built.subject.run(JQ);

    // Assert
    expect(outcome).toEqual({ state: 'failed', why: 'missing-after' });
  });

  it('gives no version, and does not call it missing, when the record cannot be read', async () => {
    // Arrange
    const built = installs();
    built.installer.record = unread();

    // Act
    const outcome = await built.subject.run(JQ);

    // Assert
    expect(outcome).toEqual({ state: 'installed', unconfirmed: true });
  });

  it('leaves out a recorded version that is no version', async () => {
    // Arrange
    const built = installs();
    built.installer.record = Ok('1.7.1; rm');

    // Act
    const outcome = await built.subject.run(JQ);

    // Assert
    expect(outcome).toEqual({ state: 'installed' });
  });

  it('says a restart is pending, and does not call the package missing before it', async () => {
    // Arrange
    const built = installs();
    built.installer.result = Ok('restart-pending');
    built.installer.record = Ok(undefined);

    // Act
    const outcome = await built.subject.run(JQ);

    // Assert
    expect(outcome).toEqual({ state: 'installed', restartPending: true });
  });

  it('cleans what a failed installer printed before it is kept', async () => {
    // Arrange
    const built = installs();
    built.secrets.secrets = ['office-own-value'];
    built.installer.record = Ok(undefined);
    built.installer.result = failed('exited', '\u001b[1m/Users/ada/x office-own-value\u202e');

    // Act
    const outcome = await built.subject.run(JQ);

    // Assert
    expect(outcome).toEqual({ state: 'failed', why: 'exited', detail: '~/x [hidden]' });
    expect(built.rechecks).toEqual(['checked']);
  });

  it('shows nothing of a cause when the office cannot read the secrets it has to hide', async () => {
    // Arrange
    const built = installs();
    vi.spyOn(built.secrets, 'list').mockResolvedValue(Fail(new StorageFailure('disk')));

    // Act
    const cause = await built.subject.cause(new Error('token=abc'));

    // Assert
    expect(cause).toBe('not shown');
  });

  it('keeps no output when the office cannot read the secrets it has to hide', async () => {
    // Arrange
    const built = installs();
    vi.spyOn(built.secrets, 'list').mockResolvedValue(Fail(new StorageFailure('disk')));
    built.installer.record = Ok(undefined);
    built.installer.result = failed('exited', 'office-own-value');

    // Act
    const outcome = await built.subject.run(JQ);

    // Assert
    expect(outcome).toEqual({ state: 'failed', why: 'exited' });
  });

  it('is cancelled when the person said no to the system’s dialog', async () => {
    // Arrange
    const built = installs();
    built.installer.result = failed('cancelled');

    // Act
    const outcome = await built.subject.run(JQ);

    // Assert
    expect(outcome).toEqual({ state: 'cancelled', why: 'cancelled' });
  });

  it('says which version is there when it is not the approved one and the manager says so', async () => {
    // Arrange
    const built = installs();
    built.installer.result = failed('other-version');
    built.installer.record = Ok('1.6');

    // Act
    const outcome = await built.subject.run(JQ);

    // Assert
    expect(outcome).toEqual({ state: 'failed', why: 'other-version', installedVersion: '1.6' });
  });

  it('says no version when another one is there and the manager cannot say which', async () => {
    // Arrange
    const built = installs();
    built.installer.result = failed('other-version');
    built.installer.record = Ok(undefined);

    // Act
    const outcome = await built.subject.run(JQ);

    // Assert
    expect(outcome).toEqual({ state: 'failed', why: 'other-version' });
  });

  it('waits for the real end of a run still going at the time limit', async () => {
    // Arrange
    const built = installs();
    const end = deferred<Result<InstallDone, InstallFailure>>();
    built.installer.result = Fail(new InstallFailure('still-running', '', end.promise));
    let outcome: unknown;
    const run = built.subject.run(JQ).then((done) => {
      outcome = done;
    });
    await vi.waitFor(() => expect(built.installer.installed).toHaveLength(1));
    const before = outcome;

    // Act
    end.resolve(Ok(true));
    await run;

    // Assert
    expect(before).toBeUndefined();
    expect(outcome).toEqual({ state: 'installed', installedVersion: '1.7.1' });
  });

  it('says it is still running when there is no end to wait for', async () => {
    // Arrange
    const built = installs();
    built.installer.result = failed('still-running');

    // Act
    const outcome = await built.subject.run(JQ);

    // Assert
    expect(outcome).toEqual({ state: 'failed', why: 'still-running' });
  });

  it('runs one queued job at a time, and goes on after one that throws', async () => {
    // Arrange
    const built = installs();
    const first = deferred<void>();
    const ran: string[] = [];
    built.subject.queue(async () => {
      ran.push('first');
      await first.promise;
      throw new Error('broken');
    });
    built.subject.queue(async () => void ran.push('second'));
    await vi.waitFor(() => expect(ran).toEqual(['first']));
    const whileHeld = [...ran];

    // Act
    first.resolve(undefined);
    await built.subject.idle();

    // Assert
    expect([whileHeld, ran]).toEqual([['first'], ['first', 'second']]);
  });

  it.each<InstallWhy>(['exited', 'timed-out'])(
    'reads what the manager records after a run that ended %s, which may have left the package there',
    async (why) => {
      // Arrange
      const built = installs();
      built.installer.result = failed(why);

      // Act
      const outcome = await built.subject.run(JQ);

      // Assert
      expect(outcome).toEqual({ state: 'failed', why, installedVersion: '1.7.1' });
    },
  );

  it('marks as unconfirmed a run that ended well when the record cannot be read', async () => {
    // Arrange
    const built = installs();
    built.installer.record = unread();

    // Act
    const outcome = await built.subject.run(JQ);

    // Assert
    expect(outcome).toEqual({ state: 'installed', unconfirmed: true });
  });

  it('keeps the outcome when looking for the tools afterwards throws', async () => {
    // Arrange
    const built = installs();
    built.broken.check = true;

    // Act
    const outcome = await built.subject.run(JQ);

    // Assert
    expect(outcome).toEqual({ state: 'installed', installedVersion: '1.7.1' });
  });

  it('says a run is past its limit before it waits for it to end', async () => {
    // Arrange
    const built = installs();
    const end = deferred<Result<InstallDone, InstallFailure>>();
    built.installer.result = Fail(new InstallFailure('still-running', '', end.promise));
    let overdue = 0;
    const running = built.subject.run(JQ, async () => {
      overdue += 1;
    });
    await vi.waitFor(() => expect(overdue).toBe(1));

    // Act
    end.resolve(Ok(true));
    const outcome = await running;

    // Assert
    expect(outcome.state).toBe('installed');
  });

  it('says it is past its limit each time a run is still going', async () => {
    // Arrange
    const built = installs();
    const end = deferred<Result<InstallDone, InstallFailure>>();
    const again: Result<InstallDone, InstallFailure> = Fail(
      new InstallFailure('still-running', '', end.promise),
    );
    built.installer.result = Fail(new InstallFailure('still-running', '', Promise.resolve(again)));
    let overdue = 0;
    const running = built.subject.run(JQ, async () => {
      overdue += 1;
    });
    await vi.waitFor(() => expect(overdue).toBe(2));

    // Act
    end.resolve(Ok(true));

    // Assert
    expect((await running).state).toBe('installed');
  });

  it('tells a cause in one line', async () => {
    // Arrange
    const built = installs();

    // Act
    const cause = await built.subject.cause(new Error('first\r\n\tsecond\nthird\nfourth'));

    // Assert
    expect(cause).toBe('Error: first second third fourth');
  });
});
