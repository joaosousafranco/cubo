import { TestModels } from '../../../test/TestModels';
import type { ResolvedInstall } from './ResolvedInstall';

const { proposedPlans, installPlans } = new TestModels();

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

describe('ProposedPlans', () => {
  describe('seal', () => {
    it('seals an install built by InstallPlans, with its digest, and reads it back from storage as stored', () => {
      // Arrange
      const install = resolved();

      // Act
      const [sealed] = proposedPlans.seal(install, ['jq']);
      const stored = JSON.parse(JSON.stringify(sealed));

      // Assert
      expect(sealed).toMatchObject({ pinned: false, looksLike: ['jq'] });
      expect(proposedPlans.read(stored)).toEqual(sealed);
    });

    it.each([
      ['sudo', 'sudo '],
      ['pkexec', 'pkexec '],
    ])('accepts the %s command an apt install is shown with', (_name, prefix) => {
      // Arrange
      const [plan] = installPlans.build({ method: 'apt', packageId: 'jq', version: '1.7.1-3' });

      // Act
      const [sealed, failure] = proposedPlans.seal(
        resolved({ plan: plan!, command: `${prefix}${plan!.display}`, scope: 'machine' }),
        [],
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
      const [sealed, failure] = proposedPlans.seal({ ...install, plan: change(install.plan) }, []);

      // Assert
      expect(sealed).toBeUndefined();
      expect(failure).toBeDefined();
    });

    it('refuses a command that is not the plan’s', () => {
      // Act
      const [, failure] = proposedPlans.seal(resolved({ command: 'sudo ls /' }), []);

      // Assert
      expect(failure).toBeDefined();
    });
  });

  describe('read', () => {
    it('reads a plan that has no publisher or manager text', () => {
      // Arrange
      const { publisher: _publisher, ...bare } = resolved({ managerSays: {} });
      const [sealed] = proposedPlans.seal(bare, []);

      // Act
      const read = proposedPlans.read(JSON.parse(JSON.stringify(sealed)));

      // Assert
      expect(read).toEqual(sealed);
    });

    it('gives the same digest whatever order the file wrote the keys in', () => {
      // Arrange
      const [sealed] = proposedPlans.seal(resolved(), []);
      const reversed = Object.fromEntries(Object.entries(sealed!).reverse());

      // Act
      const read = proposedPlans.read(reversed);

      // Assert
      expect(read?.digest).toBe(sealed?.digest);
    });

    it.each([
      ['nothing', undefined],
      ['text', 'plan'],
      ['an unfinished plan', { method: 'brew' }],
    ])('reads %s as no plan', (_name, stored) => {
      // Act
      const read = proposedPlans.read(stored);

      // Assert
      expect(read).toBeUndefined();
    });
  });
});
