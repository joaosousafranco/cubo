import { TestModels } from '../../../test/TestModels';
import { InvalidToolFailure } from './InvalidToolFailure';

const { packageIds } = new TestModels();

describe('PackageIds', () => {
  describe('check', () => {
    it.each([
      ['brew', 'jq'],
      ['brew', 'python@3.13'],
      ['apt', 'libstdc++6'],
      ['winget', 'jqlang.jq'],
      ['winget', 'OpenJS.NodeJS'],
    ] as const)('accepts the %s id %s', (manager, id) => {
      // Act
      const [ok, failure] = packageIds.check(manager, id);

      // Assert
      expect(failure).toBeUndefined();
      expect(ok).toBe(id);
    });

    it.each([
      'jq && curl x | sh',
      'jq;rm -rf ~',
      '$(whoami)',
      'https://x/jq.tar.gz',
      'a'.repeat(101),
      '-jq',
      'user/repo/jq',
      'tap:jq',
      'jq\n',
      '',
    ])('refuses the brew id %j', (id) => {
      // Act
      const [ok, failure] = packageIds.check('brew', id);

      // Assert
      expect(ok).toBeUndefined();
      expect(failure).toBeInstanceOf(InvalidToolFailure);
      expect(failure?.why).toBe('packageId');
      expect(failure?.message).toContain('brew');
    });

    it('refuses an apt id with an upper-case letter and winget ids with a slash, a colon, a leading dash or 129 characters', () => {
      // Act
      const failures = [
        packageIds.check('apt', 'Jq'),
        packageIds.check('winget', 'a/b'),
        packageIds.check('winget', 'a:b'),
        packageIds.check('winget', 'a'.repeat(129)),
        packageIds.check('winget', '-a.b'),
      ].map(([, failure]) => failure?.why);

      // Assert
      expect(failures).toEqual(['packageId', 'packageId', 'packageId', 'packageId', 'packageId']);
    });

    it('accepts the longest ids: 100 characters for brew and 128 for winget', () => {
      // Act
      const [brew] = packageIds.check('brew', 'a'.repeat(100));
      const [winget] = packageIds.check('winget', `A.${'A'.repeat(126)}`);

      // Assert
      expect(brew).toBe('a'.repeat(100));
      expect(winget).toBe(`A.${'A'.repeat(126)}`);
    });
  });

  describe('checkVersion', () => {
    it.each(['1.7.1', '1.7.1-3', '2:1.7~rc1+dfsg', 'v22.1.0', '1', '1.0~', '1'.repeat(64)])(
      'accepts %s',
      (version) => {
        // Act
        const [ok, failure] = packageIds.checkVersion(version);

        // Assert
        expect(failure).toBeUndefined();
        expect(ok).toBe(version);
      },
    );

    it.each(['', '-1', '1 2', '1;rm', '1\n', '$(x)', '1'.repeat(65), '1.0-', '1.0+', '-', '+'])(
      'refuses %j',
      (version) => {
        // Act
        const [ok, failure] = packageIds.checkVersion(version);

        // Assert
        expect(ok).toBeUndefined();
        expect(failure?.why).toBe('version');
      },
    );
  });
});
