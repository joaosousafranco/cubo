import { createHash } from 'node:crypto';

import { Fail, mock } from '@jsfsi-core/ts-crossplatform';

import { FixedProposalKey } from '../../../test/FixedProposalKey';
import { TestModels } from '../../../test/TestModels';
import type { ProposalKey } from '../ports/ProposalKey';
import { InvalidToolFailure } from './InvalidToolFailure';
import { ProposedPlans } from './ProposedPlans';
import type { ResolvedInstall } from './ResolvedInstall';
import { StorageFailure } from './StorageFailure';

const { proposedPlans, installPlans, toolCatalogue } = new TestModels();

const JQ = { floorId: 'floor-1', tool: 'jq', ids: {} };

function resolved(overrides: Partial<ResolvedInstall> = {}): ResolvedInstall {
  const [plan] = installPlans.build({ method: 'brew', packageId: 'jq', version: '1.7.1' });
  return {
    plan: plan!,
    source: 'homebrew/core',
    publisherVerified: false,
    scope: 'user',
    elevation: 'none',
    command: plan!.display,
    known: true,
    managerSays: { homepage: 'https://jqlang.org' },
    publisher: 'Someone',
    ...overrides,
  };
}

type Plan = ResolvedInstall['plan'];

/** What a file gives back: the plan as JSON. */
const stored = (value: unknown): Record<string, unknown> => JSON.parse(JSON.stringify(value));

describe('ProposedPlans', () => {
  describe('seal', () => {
    it('seals an install built by InstallPlans, with its digest, and reads it back from storage as stored', () => {
      // Arrange
      const install = resolved();

      // Act
      const [sealed] = proposedPlans.seal(install, ['jq'], JQ);
      const stored = JSON.parse(JSON.stringify(sealed));

      // Assert
      expect(sealed).toMatchObject({ pinned: false, looksLike: ['jq'] });
      expect(proposedPlans.read(stored, JQ)).toEqual(sealed);
    });

    it.each([
      ['with no `--no-remove`', (plan: Plan) => `sudo ${plan.display}`, true],
      ['shown as a bare pkexec', (plan: Plan) => `pkexec ${plan.display}`, false],
    ])('refuses an apt plan from before, %s', (_name, command, oldArguments) => {
      // Arrange
      const [built] = installPlans.build({ method: 'apt', packageId: 'jq', version: '1.7.1-3' });
      const argv = ['install', '--yes', '--no-install-recommends', 'jq=1.7.1-3'];
      const plan = oldArguments
        ? { ...built!, argv, display: `apt-get ${argv.join(' ')}` }
        : built!;

      // Act
      const [sealed, failure] = proposedPlans.seal(
        resolved({ plan, command: command(plan), scope: 'machine' }),
        [],
        JQ,
      );

      // Assert
      expect(sealed).toBeUndefined();
      expect(failure).toBeDefined();
    });

    it.each([
      ['sudo', (plan: Plan) => `sudo ${plan.display}`],
      [
        'pkexec',
        (plan: Plan) =>
          `/usr/bin/pkexec --disable-internal-agent /usr/bin/apt-get ${plan.argv.join(' ')}`,
      ],
    ])('accepts the %s command an apt install is shown with', (_name, command) => {
      // Arrange
      const [plan] = installPlans.build({ method: 'apt', packageId: 'jq', version: '1.7.1-3' });

      // Act
      const [sealed, failure] = proposedPlans.seal(
        resolved({ plan: plan!, command: command(plan!), scope: 'machine' }),
        [],
        { floorId: 'floor-1', tool: 'jq', ids: {} },
      );

      // Assert
      expect({ failure, pinned: sealed?.pinned }).toEqual({ failure: undefined, pinned: true });
    });

    it.each([
      ['another program', (plan: Plan) => ({ ...plan, program: 'sh' })],
      ['a longer argv', (plan: Plan) => ({ ...plan, argv: [...plan.argv, 'x'] })],
      ['another argument', (plan: Plan) => ({ ...plan, argv: plan.argv.map(() => 'x') })],
      ['another display', (plan: Plan) => ({ ...plan, display: 'x' })],
      ['a package id that is no id', (plan: Plan) => ({ ...plan, packageId: 'a b' })],
      ['a version that is none', (plan: Plan) => ({ ...plan, version: '1;2' })],
    ])('refuses a plan with %s', (_name, change) => {
      // Arrange
      const install = resolved();

      // Act
      const [sealed, failure] = proposedPlans.seal(
        { ...install, plan: change(install.plan) },
        [],
        JQ,
      );

      // Assert
      expect(sealed).toBeUndefined();
      expect(failure).toBeDefined();
    });

    it('refuses a command that is not the plan’s', () => {
      // Act
      const [, failure] = proposedPlans.seal(resolved({ command: 'sudo ls /' }), [], JQ);

      // Assert
      expect(failure).toBeDefined();
    });
  });

  describe('read', () => {
    it('reads a plan that has no publisher or manager text', () => {
      // Arrange
      const { publisher: _publisher, ...bare } = resolved({ managerSays: {} });
      const [sealed] = proposedPlans.seal(bare, [], JQ);

      // Act
      const read = proposedPlans.read(JSON.parse(JSON.stringify(sealed)), JQ);

      // Assert
      expect(read).toEqual(sealed);
    });

    it('gives the same digest whatever order the file wrote the keys in', () => {
      // Arrange
      const [sealed] = proposedPlans.seal(resolved(), [], JQ);
      const reversed = Object.fromEntries(Object.entries(sealed!).reverse());

      // Act
      const read = proposedPlans.read(reversed, JQ);

      // Assert
      expect(read?.digest).toBe(sealed?.digest);
    });

    it.each([
      ['nothing', undefined],
      ['text', 'plan'],
      ['an unfinished plan', { method: 'brew' }],
    ])('reads %s as no plan', (_name, stored) => {
      // Act
      const read = proposedPlans.read(stored, JQ);

      // Assert
      expect(read).toBeUndefined();
    });
  });
  describe('binding', () => {
    const plainHash = (value: unknown) =>
      createHash('sha256').update(JSON.stringify(value)).digest('hex');

    it('refuses to seal a valid plan for another package than the proposal names', () => {
      // Arrange
      const [other] = installPlans.build({
        method: 'brew',
        packageId: 'ripgrep',
        version: '14.1.0',
      });

      // Act
      const [sealed, failure] = proposedPlans.seal(
        resolved({ plan: other!, command: other!.display }),
        [],
        JQ,
      );

      // Assert
      expect({ sealed, failed: failure !== undefined }).toEqual({
        sealed: undefined,
        failed: true,
      });
    });

    it('drops a stored valid plan that now sits on a proposal for another package', () => {
      // Arrange
      const [other] = installPlans.build({
        method: 'brew',
        packageId: 'ripgrep',
        version: '14.1.0',
      });
      const stolen = JSON.parse(
        JSON.stringify(
          proposedPlans.seal(resolved({ plan: other!, command: other!.display }), [], {
            floorId: 'floor-1',
            tool: 'ripgrep',
            ids: {},
          })[0],
        ),
      );

      // Act
      const read = proposedPlans.read(stored(stolen), JQ);

      // Assert
      expect(read).toBeUndefined();
    });

    it('takes the package a non-catalogue proposal names, else the tool’s own name', () => {
      // Arrange
      const [named] = installPlans.build({ method: 'brew', packageId: 'rg-pkg', version: '1.0' });
      const [bare] = installPlans.build({ method: 'brew', packageId: 'zzz-tool', version: '1.0' });

      // Act
      const [byId] = proposedPlans.seal(resolved({ plan: named!, command: named!.display }), [], {
        floorId: 'floor-1',
        tool: 'rg-x',
        ids: { brew: 'rg-pkg' },
      });
      const [byName] = proposedPlans.seal(resolved({ plan: bare!, command: bare!.display }), [], {
        floorId: 'floor-1',
        tool: 'zzz-tool',
        ids: {},
      });

      // Assert
      expect({ byId: byId !== undefined, byName: byName !== undefined }).toEqual({
        byId: true,
        byName: true,
      });
    });

    it('drops a plan whose digest is the plain hash someone recomputed', () => {
      // Arrange
      const [sealed] = proposedPlans.seal(resolved(), [], JQ);
      const { digest: _digest, ...install } = sealed!;
      const forged = { ...install, digest: plainHash(install) };

      // Act
      const read = proposedPlans.read(stored(forged), JQ);

      // Assert
      expect(read).toBeUndefined();
    });

    it('drops a plan sealed with another key', () => {
      // Arrange
      const [sealed] = proposedPlans.seal(resolved(), [], JQ);
      const elsewhere = new ProposedPlans(
        installPlans,
        toolCatalogue,
        new FixedProposalKey('other'),
      );

      // Act
      const read = elsewhere.read(stored(sealed), JQ);

      // Assert
      expect(read).toBeUndefined();
    });

    it.each([
      ['another floor', { ...JQ, floorId: 'floor-2' }],
      ['other ids', { ...JQ, ids: { apt: 'jq' } }],
    ])('drops a plan read for %s', (_name, binding) => {
      // Arrange
      const [sealed] = proposedPlans.seal(resolved(), [], JQ);

      // Act
      const read = proposedPlans.read(stored(sealed), binding);

      // Assert
      expect(read).toBeUndefined();
    });

    it.each([
      ['the publisher is verified', { publisherVerified: true }],
      ['the source', { source: 'someone/tap' }],
      ['the elevation', { elevation: 'os-prompt' }],
      ['the known flag', { known: false }],
    ])('drops a plan whose trust signal changed: %s', (_name, change) => {
      // Arrange
      const [sealed] = proposedPlans.seal(resolved(), [], JQ);

      // Act
      const read = proposedPlans.read({ ...stored(sealed), ...change }, JQ);

      // Assert
      expect(read).toBeUndefined();
    });
  });

  describe('the digest', () => {
    it('does not depend on the locale’s order of the keys', () => {
      // Arrange
      const [before] = proposedPlans.seal(resolved(), [], JQ);
      const compare = vi.spyOn(String.prototype, 'localeCompare').mockReturnValue(1);

      // Act
      const [after] = proposedPlans.seal(resolved(), [], JQ);
      compare.mockRestore();

      // Assert
      expect(after?.digest).toBe(before?.digest);
    });
  });

  describe('check', () => {
    it('passes the digest of the stored plan, recomputed with the key', () => {
      // Arrange
      const [sealed] = proposedPlans.seal(resolved(), [], JQ);

      // Act
      const [, failure] = proposedPlans.check(sealed!, JQ, sealed!.digest);

      // Assert
      expect(failure).toBeUndefined();
    });

    it.each([
      ['another digest is shown', {}, JQ, '0'.repeat(64)],
      ['the plan is not the one the digest covers', { source: 'elsewhere' }, JQ, undefined],
      ['it is bound to another floor', {}, { ...JQ, floorId: 'floor-2' }, undefined],
      ['it is bound to another tool', {}, { ...JQ, tool: 'git' }, undefined],
      ['it is bound to other ids', {}, { ...JQ, ids: { brew: 'jq' } }, undefined],
    ])('refuses when %s', (_name, change, binding, shown) => {
      // Arrange
      const [sealed] = proposedPlans.seal(resolved(), [], JQ);

      // Act
      const [, failure] = proposedPlans.check(
        { ...sealed!, ...change },
        binding,
        shown ?? sealed!.digest,
      );

      // Assert
      expect(failure).toBeInstanceOf(InvalidToolFailure);
    });
  });

  describe('with no key', () => {
    const noKey = new StorageFailure('no key');
    const keyless = new ProposedPlans(
      installPlans,
      toolCatalogue,
      mock<ProposalKey>({ key: () => Fail(noKey) }),
    );

    it('cannot seal an install', () => {
      // Arrange
      const install = resolved();

      // Act
      const [sealed, failure] = keyless.seal(install, [], JQ);

      // Assert
      expect({ sealed, failure }).toEqual({ sealed: undefined, failure: noKey });
    });

    it('cannot prove a stored plan', () => {
      // Arrange
      const [sealed] = proposedPlans.seal(resolved(), [], JQ);

      // Act
      const read = keyless.read(stored(sealed), JQ);

      // Assert
      expect(read).toBeUndefined();
    });

    it('cannot check a plan', () => {
      // Arrange
      const [sealed] = proposedPlans.seal(resolved(), [], JQ);

      // Act
      const [, failure] = keyless.check(sealed!, JQ, sealed!.digest);

      // Assert
      expect(failure).toBe(noKey);
    });
  });
});
