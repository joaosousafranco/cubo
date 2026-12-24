import { anAgentType } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, TEST_NOW } from '../../../../test/TestSystem';
import type { AgentType } from '../../models/AgentType';
import { InvalidPlaybookFailure } from '../../models/InvalidPlaybookFailure';
import type { Playbook } from '../../models/Playbook';
import { PlaybookNotFoundFailure } from '../../models/PlaybookNotFoundFailure';
import { StorageFailure } from '../../models/StorageFailure';
import type { Identified } from '../../ports/Repository';
import { PlaybookLibrary } from './PlaybookLibrary';

const models = new TestModels();

const text = (name: string, title = name, who = 'software-engineer') =>
  `---\nname: ${name}\ntitle: ${title}\ndescription: Does ${name}.\n---\n## Do\nWho: ${who}\n`;

function library(playbooks: Playbook[] = []) {
  const repository = new InMemoryRepository<Playbook>(playbooks);
  const types = new InMemoryRepository<AgentType>([
    anAgentType(),
    anAgentType({ id: 'once', temporary: true }),
    anAgentType({ id: 'floor-director', hidden: true }),
    anAgentType({ id: 'proposed', proposal: { taskId: 'task-1', taskTitle: 'Grow' } }),
  ]);
  const events = new RecordingEvents();
  return {
    repository,
    types,
    events,
    library: new PlaybookLibrary(repository, types, events, new FixedClock(), models.playbookRules),
  };
}

describe('PlaybookLibrary', () => {
  it('seeds each built-in once, keeping one the user removed gone and one they had', async () => {
    // Arrange
    const { library: playbooks, repository } = library();
    const seeds = new InMemoryRepository<Identified>([{ id: 'removed' }]);
    await playbooks.load();
    await playbooks.add(text('mine', 'Mine'));

    // Act
    await playbooks.seed(
      [
        { id: 'fix', text: text('fix', 'Fix') },
        { id: 'removed', text: text('removed') },
        { id: 'mine', text: text('mine', 'Not mine') },
        { id: 'broken', text: 'not a playbook' },
      ],
      seeds,
    );

    // Assert
    expect({
      listed: playbooks.list().map((playbook) => [playbook.id, playbook.title, playbook.builtIn]),
      saved: repository.all().length,
      seeds: seeds.all().map((seed) => seed.id),
    }).toEqual({
      listed: [
        ['fix', 'Fix', true],
        ['mine', 'Mine', false],
      ],
      saved: 2,
      seeds: ['removed', 'fix', 'mine', 'broken'],
    });
  });

  it('loads what was kept, adds, changes and removes playbooks, telling the office each time', async () => {
    // Arrange
    const { library: playbooks, events } = library([
      {
        id: 'kept',
        title: 'Kept',
        description: 'x',
        floors: 'any',
        sendBack: 2,
        steps: [],
        text: '',
        builtIn: true,
        createdAt: 'then',
        updatedAt: 'then',
      },
    ]);
    await playbooks.load();

    // Act
    const [added] = await playbooks.add(text('new', 'New'));
    const [changed] = await playbooks.update('kept', text('kept', 'Kept again'));
    const [, removed] = await playbooks.remove('new');

    // Assert
    expect({
      added: added?.id,
      changed: [changed?.title, changed?.createdAt, changed?.updatedAt, changed?.builtIn],
      removed,
      left: playbooks.list().map((playbook) => playbook.id),
      found: playbooks.get('kept')?.title,
      changes: events.ofType('office.changed').length,
    }).toEqual({
      added: 'new',
      changed: ['Kept again', 'then', TEST_NOW, false],
      removed: undefined,
      left: ['kept'],
      found: 'Kept again',
      changes: 3,
    });
  });

  it('refuses a taken name, a renamed playbook, one for a type made for a single task or only proposed, and what is not there', async () => {
    // Arrange
    const { library: playbooks } = library();
    await playbooks.add(text('one'));

    // Act
    const failures = [
      (await playbooks.add(text('one')))[1],
      (await playbooks.update('one', text('two')))[1],
      (await playbooks.update('one', 'nonsense'))[1],
      (await playbooks.add(text('three', 'Three', 'once')))[1]?.constructor,
      (await playbooks.add(text('four', 'Four', 'floor-director')))[1]?.constructor,
      (await playbooks.add(text('five', 'Five', 'proposed')))[1]?.constructor,
      (await playbooks.update('nope', text('nope')))[1],
      (await playbooks.remove('nope'))[1],
    ];

    // Assert
    expect(failures).toEqual([
      new InvalidPlaybookFailure('The library already has a playbook called one.'),
      new InvalidPlaybookFailure("Keep the playbook's name one; add a new one for another name."),
      new InvalidPlaybookFailure(
        'A playbook starts with frontmatter between two "---" lines, with its name, title and description.',
      ),
      InvalidPlaybookFailure,
      InvalidPlaybookFailure,
      InvalidPlaybookFailure,
      new PlaybookNotFoundFailure('nope'),
      new PlaybookNotFoundFailure('nope'),
    ]);
  });

  it('fails when its records cannot be read or kept', async () => {
    // Arrange
    const disk = new StorageFailure('disk');
    const listing = library();
    listing.repository.failOn('list', disk);
    const typing = library();
    typing.types.failOn('list', disk);
    const saving = library();
    saving.repository.failOn('save', disk);
    const removing = library();
    await removing.library.add(text('one'));
    removing.repository.failOn('remove', disk);
    const seedsListing = new InMemoryRepository<Identified>();
    seedsListing.failOn('list', disk);
    const seedsSaving = new InMemoryRepository<Identified>();
    seedsSaving.failOn('save', disk);

    // Act
    const failures = [
      (await listing.library.load())[1],
      (await typing.library.add(text('one')))[1],
      (await saving.library.add(text('one')))[1],
      (await removing.library.remove('one'))[1],
      (
        await saving.library.seed(
          [{ id: 'one', text: text('one') }],
          new InMemoryRepository<Identified>(),
        )
      )[1],
      (await listing.library.seed([], seedsListing))[1],
      (await library().library.seed([{ id: 'one', text: text('one') }], seedsSaving))[1],
    ];

    // Assert
    expect(failures).toEqual(failures.map(() => disk));
  });
});
