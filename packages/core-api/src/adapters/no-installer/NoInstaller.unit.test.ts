import { ToolCatalogue } from '../../domain/models/ToolCatalogue';
import { NoInstaller } from './NoInstaller';

describe('NoInstaller', () => {
  it('lists the package ids of a catalogue tool and builds no command', async () => {
    // Arrange
    const jq = new ToolCatalogue().find('jq')!;

    // Act
    const [plan, failure] = await new NoInstaller().resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(plan).toBeUndefined();
    expect(failure?.why).toBe('unsupported-system');
    expect(failure?.ids).toEqual({ brew: 'jq', apt: 'jq', winget: 'jqlang.jq' });
  });

  it('runs nothing and records nothing installed', async () => {
    // Arrange
    const subject = new NoInstaller();

    // Act
    const [, failure] = await subject.install();
    const [version, versionFailure] = await subject.installedVersion();

    // Assert
    expect(failure?.why).toBe('you-run-it');
    expect(versionFailure).toBeUndefined();
    expect(version).toBeUndefined();
  });

  it('lists the ids an agent named for another tool', async () => {
    // Act
    const [, failure] = await new NoInstaller().resolve({ tool: 'foo', ids: { apt: 'foo-bin' } });

    // Assert
    expect(failure?.ids).toEqual({ apt: 'foo-bin' });
  });
});
