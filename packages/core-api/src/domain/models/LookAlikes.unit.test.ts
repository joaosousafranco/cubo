import { TestModels } from '../../../test/TestModels';

const { lookAlikes } = new TestModels();

describe('LookAlikes', () => {
  it.each([
    ['jqq', 'jq'],
    ['ripgrep-cli', 'rg'],
    ['py-jq', 'jq'],
    ['jq_', 'jq'],
    ['j-q', 'jq'],
    ['qj', 'jq'],
    ['Pandox', 'pandoc'],
  ])('says %s looks like %s', (name, tool) => {
    // Act
    const found = lookAlikes.of(name, []);

    // Assert
    expect(found).toContain(tool);
  });

  it('compares each package id too, with the catalogue names and ids', () => {
    // Act
    const found = lookAlikes.of('mytool', ['jqlang.jqq']);

    // Assert
    expect(found).toEqual(['jq']);
  });

  it('says nothing of a catalogue tool or its own ids', () => {
    // Act
    const found = lookAlikes.of('jq', ['jq', 'jqlang.jq']);

    // Assert
    expect(found).toEqual([]);
  });

  it.each([
    ['brew', 'jqq'],
    ['apt', 'jq-evil'],
    ['winget', 'evil.jq'],
  ])('flags a catalogue name whose %s id is not the catalogue one (%s)', (_manager, id) => {
    // Act
    const found = lookAlikes.of('jq', [id]);

    // Assert
    expect(found).toEqual(['jq']);
  });

  it('flags a catalogue name when one id of several differs', () => {
    // Act
    const found = lookAlikes.of('jq', ['jq', 'evil.jq']);

    // Assert
    expect(found).toEqual(['jq']);
  });

  it('says nothing of a name far from every entry', () => {
    // Act
    const found = lookAlikes.of('terraform', []);

    // Assert
    expect(found).toEqual([]);
  });

  it('lists each catalogue tool once however many names look like it', () => {
    // Act
    const found = lookAlikes.of('jqq', ['jq_']);

    // Assert
    expect(found.filter((tool) => tool === 'jq')).toHaveLength(1);
  });
});
