import { TestModels } from '../../../test/TestModels';

const { installPlans } = new TestModels();

describe('InstallPlans', () => {
  describe('build', () => {
    it('builds the brew argv from the id; the version is only shown', () => {
      // Act
      const [plan, failure] = installPlans.build({
        method: 'brew',
        packageId: 'jq',
        version: '1.7.1',
      });

      // Assert
      expect(failure).toBeUndefined();
      expect(plan).toEqual({
        method: 'brew',
        program: 'brew',
        argv: ['install', '--formula', 'homebrew/core/jq'],
        packageId: 'jq',
        version: '1.7.1',
        display: 'brew install --formula homebrew/core/jq',
      });
    });

    it('builds the winget argv for the machine, without a scope, when asked', () => {
      // Act
      const [plan] = installPlans.build({
        method: 'winget',
        packageId: 'jqlang.jq',
        version: '1.7.1',
        scope: 'machine',
      });

      // Assert
      expect(plan?.argv).not.toContain('--scope');
      expect(plan?.display).toBe(
        'winget install --id jqlang.jq --exact --source winget --version 1.7.1 --no-upgrade --accept-package-agreements --accept-source-agreements --disable-interactivity',
      );
    });

    it('builds the apt argv with the exact version, upgrading and removing nothing and keeping configuration files', () => {
      // Act
      const [plan] = installPlans.build({ method: 'apt', packageId: 'jq', version: '1.7.1-3' });

      // Assert
      expect(plan?.program).toBe('apt-get');
      expect(plan?.argv).toEqual([
        'install',
        '--yes',
        '--no-install-recommends',
        '--no-remove',
        '--no-upgrade',
        '-o',
        'Dpkg::Options::=--force-confdef',
        '-o',
        'Dpkg::Options::=--force-confold',
        'jq=1.7.1-3',
      ]);
      expect(plan?.display).toBe(
        'apt-get install --yes --no-install-recommends --no-remove --no-upgrade -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold jq=1.7.1-3',
      );
    });

    it('builds the winget argv: exact id, the winget source, user scope and no questions', () => {
      // Act
      const [plan] = installPlans.build({
        method: 'winget',
        packageId: 'jqlang.jq',
        version: '1.7.1',
      });

      // Assert
      expect(plan?.argv).toEqual([
        'install',
        '--id',
        'jqlang.jq',
        '--exact',
        '--source',
        'winget',
        '--scope',
        'user',
        '--version',
        '1.7.1',
        '--no-upgrade',
        '--accept-package-agreements',
        '--accept-source-agreements',
        '--disable-interactivity',
      ]);
    });

    it('refuses an id that is not a package id, and builds nothing', () => {
      // Act
      const [plan, failure] = installPlans.build({
        method: 'brew',
        packageId: 'jq;rm -rf ~',
        version: '1.7.1',
      });

      // Assert
      expect(plan).toBeUndefined();
      expect(failure?.why).toBe('packageId');
    });

    it('refuses a version that is not a version, and builds nothing', () => {
      // Act
      const [plan, failure] = installPlans.build({
        method: 'apt',
        packageId: 'jq',
        version: '1; reboot',
      });

      // Assert
      expect(plan).toBeUndefined();
      expect(failure?.why).toBe('version');
    });

    it('holds nothing of an agent’s free text: a plan is only the method, id and version', () => {
      // Arrange
      const why = 'because; do it now';

      // Act
      const [plan] = installPlans.build({ method: 'brew', packageId: 'jq', version: '1.7.1' });

      // Assert
      expect(JSON.stringify(plan)).not.toContain(why);
      expect(plan?.argv.every((part) => !/[\s;|&$`]/.test(part))).toBe(true);
    });
  });

  describe('display', () => {
    it('quotes each part that is not plain, and a quote inside it', () => {
      // Act
      const line = installPlans.display(['echo', 'a b', "it's", 'x;y']);

      // Assert
      expect(line).toBe(`echo 'a b' 'it'\\''s' 'x;y'`);
    });
  });
});
