import { aStaffMember } from '../../../test/builders';
import { testOffice } from '../../../test/TestOffice';
import { SequentialIds } from '../../../test/TestSystem';
import { AgentTypeInUseFailure } from '../../models/agent-type/failures/AgentTypeInUseFailure';
import { InvalidSkillFailure } from '../../models/library/failures/InvalidSkillFailure';
import { InvalidSkillSourceFailure } from '../../models/library/failures/InvalidSkillSourceFailure';
import { SkillSourceFailure } from '../../models/library/failures/SkillSourceFailure';
import { SkillSourceNotFoundFailure } from '../../models/library/failures/SkillSourceNotFoundFailure';
import { StorageFailure } from '../../models/shared/failures/StorageFailure';
import { SkillSources } from './SkillSources';

const REGISTRY = 'https://skills.example/';
const REPO = 'https://git.example/team/skills';
const skill = (name: string) => `---\nname: ${name}\ndescription: Does ${name}\n---\n\nBody of ${name}`;

/** An office with a registry that lists two skills of team/skills, whose repository keeps lint and design. */
function office() {
  const made = testOffice();
  const reader = made.sourceReader;
  reader.pages.set(REGISTRY, '<a href="/team/skills/lint">lint</a><a href="/team/skills/missing">m</a>');
  reader.pages.set(`${REGISTRY}team/skills/lint`, `<a href="${REPO}">repo</a>`);
  reader.pages.set(`${REGISTRY}team/skills/missing`, `<a href="${REPO}">repo</a>`);
  reader.pages.set(`${REGISTRY}team/skills/norepo`, '<p>nothing</p>');
  reader.pages.set(`${REGISTRY}team/down/lint`, '<a href="https://git.example/team/down">repo</a>');
  reader.repositories.set(REPO, [
    { path: 'skills/lint/SKILL.md', text: skill('lint'), files: 3 },
    { path: 'skills/design/SKILL.md', text: skill('design'), files: 0 },
    { path: 'skills/broken/SKILL.md', text: skill('broken'), files: 1 },
  ]);
  reader.folders.set(`${REPO}#skills/lint`, [
    { path: 'scripts/run.sh', text: 'echo lint' },
    { path: '../outside.sh', text: 'rm -rf /' },
  ]);
  return made;
}

describe('SkillSources', () => {
  it('adds sources, lists them oldest first and loads them again after a restart', async () => {
    // Arrange
    const made = office();

    // Act
    await made.skillSources.add('registry', REGISTRY);
    await made.skillSources.add('git', ` ${REPO} `);
    const again = testOffice();
    for (const source of made.skillSources.list()) await again.sourceRecords.save(source);
    await again.skillSources.load();

    // Assert
    expect({
      listed: made.skillSources.list().map(({ kind, url }) => ({ kind, url })),
      loaded: again.skillSources.list().length,
      told: made.events.ofType('office.changed').length,
    }).toEqual({
      listed: [
        { kind: 'registry', url: REGISTRY },
        { kind: 'git', url: REPO },
      ],
      loaded: 2,
      told: 2,
    });
  });

  it('refuses an address that is not a web one, or one the library already has', async () => {
    // Arrange
    const made = office();
    await made.skillSources.add('git', REPO);

    // Act
    const [, invalid] = await made.skillSources.add('git', 'nope');
    const [, twice] = await made.skillSources.add('registry', REPO);

    // Assert
    expect([invalid, twice].map((failure) => failure instanceof InvalidSkillSourceFailure)).toEqual([true, true]);
  });

  it('reports sources it cannot save, remove or load', async () => {
    // Arrange
    const made = office();
    const [source] = await made.skillSources.add('git', REPO);
    made.sourceRecords.failOn('save', new StorageFailure('disk'));
    made.sourceRecords.failOn('remove', new StorageFailure('disk'));
    made.sourceRecords.failOn('list', new StorageFailure('disk'));

    // Act
    const [, saving] = await made.skillSources.add('registry', REGISTRY);
    const [, removing] = await made.skillSources.remove(source!.id);
    const [, loading] = await made.skillSources.load();

    // Assert
    expect([saving, removing, loading].map((failure) => failure instanceof StorageFailure)).toEqual([true, true, true]);
  });

  it('removes a source, and knows no source it does not have', async () => {
    // Arrange
    const made = office();
    const [source] = await made.skillSources.add('git', REPO);

    // Act
    const [, removed] = await made.skillSources.remove(source!.id);
    const [, again] = await made.skillSources.remove(source!.id);
    const [, browsing] = await made.skillSources.browse('nope');
    const [, installing] = await made.skillSources.install('nope', 'x');

    // Assert
    expect({
      removed,
      left: made.skillSources.list(),
      unknown: [again, browsing, installing].map((failure) => failure instanceof SkillSourceNotFoundFailure),
    }).toEqual({ removed: undefined, left: [], unknown: [true, true, true] });
  });

  it("browses a repository's skills, saying which the library has and how many other files each folder has", async () => {
    // Arrange
    const made = office();
    made.skills.add(skill('design'));
    const [source] = await made.skillSources.add('git', REPO);

    // Act
    const [skills] = await made.skillSources.browse(source!.id);

    // Assert
    expect(skills).toEqual([
      {
        name: 'broken',
        description: 'Does broken',
        origin: 'skills/broken',
        ref: 'skills/broken/SKILL.md',
        files: 1,
        installed: false,
      },
      {
        name: 'design',
        description: 'Does design',
        origin: 'skills/design',
        ref: 'skills/design/SKILL.md',
        files: 0,
        installed: true,
      },
      {
        name: 'lint',
        description: 'Does lint',
        origin: 'skills/lint',
        ref: 'skills/lint/SKILL.md',
        files: 3,
        installed: false,
      },
    ]);
  });

  describe('agent types in a repository', () => {
    const TYPES = 'https://git.example/team/types';
    const manifest = (title: string) =>
      `---\ntitle: ${title}\ndescription: ${title} work\nharness: harness-1\nrun-mode: plan\n---\n\nWork.`;

    function withTypes() {
      const made = office();
      made.sourceReader.repositories.set(TYPES, [
        { path: 'AGENT.md', text: manifest('Software Engineer'), files: 0 },
        { path: 'agents/reviewer/AGENT.md', text: manifest('Reviewer'), files: 0 },
        { path: 'agents/untitled/AGENT.md', text: '---\nrun-mode: plan\n---\n', files: 0 },
        { path: 'agents/broken/AGENT.md', text: 'not a manifest', files: 0 },
        { path: 'lint/SKILL.md', text: skill('lint'), files: 0 },
      ]);
      return made;
    }

    it('lists the agent types beside the skills, saying which the office has, and installs one as an agent type', async () => {
      // Arrange
      const made = withTypes();
      const [source] = await made.skillSources.add('git', TYPES);

      // Act
      const [listed] = await made.skillSources.browse(source!.id);
      const [installed] = await made.skillSources.install(source!.id, 'agents/reviewer/AGENT.md');
      const [skillInstalled] = await made.skillSources.install(source!.id, 'lint/SKILL.md');

      // Assert
      expect({
        listed: listed?.map(({ name, ref, installed: has, kind }) => [name, ref, has, kind]),
        installed,
        type: made.agentTypes.find(installed!.id)?.title,
        skillInstalled,
      }).toEqual({
        listed: [
          ['lint', 'lint/SKILL.md', false, undefined],
          ['Reviewer', 'agents/reviewer/AGENT.md', false, 'agentType'],
          ['Software Engineer', 'AGENT.md', true, 'agentType'],
        ],
        installed: { id: 'type-1' },
        type: 'Reviewer',
        skillInstalled: { id: 'lint' },
      });
    });

    it('leaves agent types out where the office takes none, and reports a repository it cannot read', async () => {
      // Arrange
      const made = withTypes();
      const plain = new SkillSources(
        made.sourceRecords,
        made.sourceReader,
        made.skills,
        made.events,
        new SequentialIds('plain'),
        made.clock,
      );
      const [source] = await plain.add('git', TYPES);
      const [gone] = await made.skillSources.add('git', 'https://git.example/team/gone');
      const [plainGone] = await plain.add('git', 'https://git.example/team/away');

      // Act
      const [listed] = await plain.browse(source!.id);
      const [, missing] = await plain.install(source!.id, 'agents/reviewer/AGENT.md');
      const [, unreadable] = await made.skillSources.install(gone!.id, 'AGENT.md');
      const [, plainUnreadable] = await plain.install(plainGone!.id, 'SKILL.md');

      // Assert
      expect({
        listed: listed?.map((each) => each.name),
        missing,
        unreadable: [unreadable, plainUnreadable].map((failure) => failure instanceof SkillSourceFailure),
      }).toEqual({
        listed: ['lint'],
        missing: new SkillSourceFailure(`${TYPES} has no skill at agents/reviewer/AGENT.md.`),
        unreadable: [true, true],
      });
    });
  });

  it("browses a registry's page", async () => {
    // Arrange
    const made = office();
    made.skills.add(skill('lint'));
    const [source] = await made.skillSources.add('registry', REGISTRY);

    // Act
    const [skills] = await made.skillSources.browse(source!.id);

    // Assert
    expect(skills).toEqual([
      { name: 'lint', description: '', origin: 'team/skills', ref: 'team/skills/lint', files: 0, installed: true },
      {
        name: 'missing',
        description: '',
        origin: 'team/skills',
        ref: 'team/skills/missing',
        files: 0,
        installed: false,
      },
    ]);
  });

  it('reports a source it cannot read', async () => {
    // Arrange
    const made = office();
    const [registry] = await made.skillSources.add('registry', 'https://down.example/');
    const [repository] = await made.skillSources.add('git', 'https://down.example/repo');

    // Act
    const [, page] = await made.skillSources.browse(registry!.id);
    const [, repo] = await made.skillSources.browse(repository!.id);

    // Assert
    expect([page, repo].map((failure) => failure instanceof SkillSourceFailure)).toEqual([true, true]);
  });

  it("installs a repository's skill, reading the repository once in a while", async () => {
    // Arrange
    const made = office();
    const [source] = await made.skillSources.add('git', REPO);
    await made.skillSources.browse(source!.id);

    // Act
    const [installed] = await made.skillSources.install(source!.id, 'skills/lint/SKILL.md');
    made.clock.set('2026-12-11T11:00:00.000Z');
    await made.skillSources.browse(source!.id);

    // Assert
    const lint = made.skills.get('lint');
    expect({ installed, text: lint?.text, files: lint?.files, reads: made.sourceReader.reads.length }).toEqual({
      installed: { id: 'lint' },
      text: skill('lint'),
      files: [{ path: 'scripts/run.sh', text: 'echo lint' }],
      reads: 2,
    });
  });

  it("installs a registry's skill from the repository its page links to", async () => {
    // Arrange
    const made = office();
    const [source] = await made.skillSources.add('registry', REGISTRY);

    // Act
    const [installed] = await made.skillSources.install(source!.id, 'team/skills/lint');

    // Assert
    expect({ installed, has: made.skills.get('lint') !== undefined }).toEqual({ installed: { id: 'lint' }, has: true });
  });

  it.each([
    ['a ref that is not owner/repo/skill', 'team/lint'],
    ['a ref with an empty part', 'team//lint'],
    ['a skill page it cannot read', 'team/skills/gone'],
    ['a page with no repository', 'team/skills/norepo'],
    ['a repository without the skill', 'team/skills/missing'],
    ['a repository it cannot read', 'team/down/lint'],
  ])('refuses to install from a registry %s', async (_, ref) => {
    // Arrange
    const made = office();
    const [source] = await made.skillSources.add('registry', REGISTRY);

    // Act
    const [, failure] = await made.skillSources.install(source!.id, ref);

    // Assert
    expect(failure).toBeInstanceOf(SkillSourceFailure);
  });

  it('refuses to install a skill the repository does not have, one it cannot read, or one the library has', async () => {
    // Arrange
    const made = office();
    made.skills.add(skill('lint'));
    const [source] = await made.skillSources.add('git', REPO);
    const [down] = await made.skillSources.add('git', 'https://down.example/repo');

    // Act
    const [, missing] = await made.skillSources.install(source!.id, 'nope/SKILL.md');
    const [, unreadable] = await made.skillSources.install(down!.id, 'skills/lint/SKILL.md');
    const [, taken] = await made.skillSources.install(source!.id, 'skills/lint/SKILL.md');
    const [, folder] = await made.skillSources.install(source!.id, 'skills/broken/SKILL.md');

    // Assert
    expect({
      missing: missing instanceof SkillSourceFailure,
      unreadable: unreadable instanceof SkillSourceFailure,
      taken: taken instanceof InvalidSkillFailure,
      folder: folder instanceof SkillSourceFailure,
    }).toEqual({ missing: true, unreadable: true, taken: true, folder: true });
  });

  describe('registries', () => {
    const typeManifest = (title: string) =>
      `---\ntitle: ${title}\ndescription: ${title} work\nharness: harness-1\nrun-mode: plan\n---\n\nWork.`;
    const SNAPSHOT = {
      route: 'ssh' as const,
      commit: 'abc1234',
      skills: [
        { path: 'lint/SKILL.md', text: skill('lint'), files: [{ path: 'run.sh', text: 'echo' }] },
        { path: 'mine/SKILL.md', text: skill('mine'), files: [] },
        { path: 'bad/SKILL.md', text: 'nope', files: [] },
      ],
      agentTypes: [{ path: 'AGENT.md', text: typeManifest('Reviewer') }],
    };
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

    function registry() {
      const made = office();
      made.skills.add(skill('mine'));
      made.sourceReader.snapshots.set(`${REPO}@v1`, SNAPSHOT);
      return made;
    }

    it('adds a git source with a name, a pin, sync at start and the floor it is on, and refuses a bad name or pin', async () => {
      // Arrange
      const made = registry();

      // Act
      const [added] = await made.skillSources.add('git', REPO, {
        name: ' Team skills ',
        ref: 'v1',
        syncAtStart: true,
        floorId: 'floor-1',
      });
      const [site] = await made.skillSources.add('registry', REGISTRY, { ref: 'v1', syncAtStart: true });
      const [, badName] = await made.skillSources.add('git', 'https://git.example/a', { name: 'x'.repeat(81) });
      const [, badRef] = await made.skillSources.add('git', 'https://git.example/b', { ref: '--upload-pack=x' });

      // Assert
      expect({ added, site, badName, badRef }).toEqual({
        added: {
          id: 'src-1',
          kind: 'git',
          url: REPO,
          addedAt: made.clock.now(),
          name: 'Team skills',
          ref: 'v1',
          syncAtStart: true,
          floors: ['floor-1'],
        },
        site: { id: 'src-2', kind: 'registry', url: REGISTRY, addedAt: made.clock.now() },
        badName: new InvalidSkillSourceFailure("A source's name has at most 80 characters."),
        badRef: new InvalidSkillSourceFailure('--upload-pack=x is not a commit, a tag or a branch.'),
      });
    });

    it('syncs a registry: says it is syncing, then brings its skills and types read-only on its floors', async () => {
      // Arrange
      const made = registry();
      const [source] = await made.skillSources.add('git', REPO, { ref: 'v1', floorId: 'floor-1' });
      const release = made.sourceReader.hold();

      // Act
      const syncing = made.skillSources.sync(source!.id);
      await settle();
      const during = made.skillSources.list()[0]?.sync;
      const [, twice] = [undefined, await made.skillSources.sync(source!.id)];
      release();
      const [done] = await syncing;
      const [types] = await made.agentTypesService.list();

      // Assert
      expect({
        during,
        twice: twice[0],
        done,
        stored: (await made.sourceRecords.get(source!.id))[0]?.sync,
        read: made.sourceReader.synced,
        lint: [made.skills.get('lint')?.registry, made.skills.get('lint')?.floors, made.skills.get('lint')?.files],
        reviewer: types?.filter((type) => type.registry).map(({ title, floors }) => ({ title, floors })),
      }).toEqual({
        during: { state: 'syncing', at: made.clock.now() },
        twice: { state: 'syncing', at: made.clock.now() },
        done: {
          state: 'synced',
          at: made.clock.now(),
          route: 'ssh',
          commit: 'abc1234',
          skills: 1,
          agentTypes: 1,
          taken: ['mine'],
          unreadable: 1,
        },
        stored: done,
        read: [[REPO, 'v1']],
        lint: ['src-1', ['floor-1'], [{ path: 'run.sh', text: 'echo' }]],
        reviewer: [{ title: 'Reviewer', floors: ['floor-1'] }],
      });
    });

    it('keeps what the last sync brought when the next one fails, and refuses what it cannot sync', async () => {
      // Arrange
      const made = registry();
      const [source] = await made.skillSources.add('git', REPO, { ref: 'v1' });
      const [site] = await made.skillSources.add('registry', REGISTRY);
      await made.skillSources.sync(source!.id);
      made.sourceReader.snapshots.clear();

      // Act
      const [failed] = await made.skillSources.sync(source!.id);
      const [, notGit] = await made.skillSources.sync(site!.id);
      const [, unknown] = await made.skillSources.sync('nope');

      // Assert
      expect({ failed, notGit, unknown, lint: made.skills.get('lint')?.registry }).toEqual({
        failed: {
          state: 'failed',
          at: made.clock.now(),
          route: 'ssh',
          commit: 'abc1234',
          skills: 1,
          agentTypes: 1,
          taken: ['mine'],
          unreadable: 1,
          message: `${REPO} could not be cloned.`,
        },
        notGit: new InvalidSkillSourceFailure(`${REGISTRY} is not a git repository.`),
        unknown: new SkillSourceNotFoundFailure('nope'),
        lint: 'src-1',
      });
    });

    it('fails a sync whose types it cannot save, and drops one whose source went while it synced', async () => {
      // Arrange
      const broken = registry();
      const [first] = await broken.skillSources.add('git', REPO, { ref: 'v1' });
      broken.agentTypes.failOn('list', new StorageFailure('disk'));
      const made = registry();
      const [source] = await made.skillSources.add('git', REPO, { ref: 'v1' });
      const release = made.sourceReader.hold();

      // Act
      const [failed] = await broken.skillSources.sync(first!.id);
      const syncing = made.skillSources.sync(source!.id);
      await settle();
      await made.skillSources.remove(source!.id);
      release();
      const [, gone] = await syncing;

      // Assert
      expect({ message: failed?.message, gone }).toEqual({
        message: 'The office could not save the agent types it brought.',
        gone: new SkillSourceNotFoundFailure(source!.id),
      });
    });

    it('syncs every git source oldest first, or only those set to sync at start', async () => {
      // Arrange
      const made = registry();
      const other = 'https://git.example/team/other';
      made.sourceReader.snapshots.set(other, { ...SNAPSHOT, skills: [], agentTypes: [] });
      await made.skillSources.add('git', REPO, { ref: 'v1', syncAtStart: true });
      await made.skillSources.add('registry', REGISTRY);
      await made.skillSources.add('git', other);

      // Act
      const atStart = await made.skillSources.syncAtStart();
      const all = await made.skillSources.syncAll();

      // Assert
      expect({ atStart: atStart.length, all: all.map((sync) => sync.state), read: made.sourceReader.synced }).toEqual({
        atStart: 1,
        all: ['synced', 'synced'],
        read: [
          [REPO, 'v1'],
          [REPO, 'v1'],
          [other, undefined],
        ],
      });
    });

    it('skips a source removed while syncing every source', async () => {
      // Arrange
      const made = registry();
      const other = 'https://git.example/team/other';
      made.sourceReader.snapshots.set(other, { ...SNAPSHOT, skills: [], agentTypes: [] });
      await made.skillSources.add('git', REPO, { ref: 'v1' });
      const [second] = await made.skillSources.add('git', other);
      const release = made.sourceReader.hold();

      // Act
      const syncing = made.skillSources.syncAll();
      await settle();
      await made.skillSources.remove(second!.id);
      release();
      const done = await syncing;

      // Assert
      expect({ done: done.length, read: made.sourceReader.synced }).toEqual({ done: 1, read: [[REPO, 'v1']] });
    });

    it('changes a name, a pin, sync at start and floors, moving what its registry brought', async () => {
      // Arrange
      const made = registry();
      const [source] = await made.skillSources.add('git', REPO, { name: 'Team', ref: 'v1', floorId: 'floor-1' });
      const [site] = await made.skillSources.add('registry', REGISTRY);
      await made.skillSources.sync(source!.id);

      // Act
      const [moved] = await made.skillSources.update(source!.id, {
        name: 'Ours',
        ref: 'main',
        syncAtStart: true,
        floors: ['floor-2', 'floor-2'],
      });
      const [cleared] = await made.skillSources.update(source!.id, { name: null, ref: null, floors: null });
      const [kept] = await made.skillSources.update(source!.id, { syncAtStart: false });
      const [siteChanged] = await made.skillSources.update(site!.id, { ref: 'v2', syncAtStart: true });
      const [types] = await made.agentTypesService.list();

      // Assert
      expect({
        moved: [moved?.name, moved?.ref, moved?.syncAtStart, moved?.floors],
        cleared: [cleared?.name, cleared?.ref, cleared?.syncAtStart, cleared?.floors],
        kept: [kept?.syncAtStart, kept?.sync?.state],
        siteChanged: [siteChanged?.ref, siteChanged?.syncAtStart],
        lint: made.skills.get('lint')?.floors,
        type: types?.find((type) => type.registry)?.floors,
      }).toEqual({
        moved: ['Ours', 'main', true, ['floor-2']],
        cleared: [undefined, undefined, true, undefined],
        kept: [undefined, 'synced'],
        siteChanged: [undefined, undefined],
        lint: undefined,
        type: undefined,
      });
    });

    it('refuses to change a source it does not have, a bad name or pin, or floors it cannot save', async () => {
      // Arrange
      const made = registry();
      const [source] = await made.skillSources.add('git', REPO);
      made.agentTypes.failOn('list', new StorageFailure('disk'));

      // Act
      const [, unknown] = await made.skillSources.update('nope', { name: 'x' });
      const [, badName] = await made.skillSources.update(source!.id, { name: 'x'.repeat(81) });
      const [, badRef] = await made.skillSources.update(source!.id, { ref: '-x' });
      const [, floors] = await made.skillSources.update(source!.id, { floors: ['floor-1'] });

      // Assert
      expect({
        unknown,
        failures: [badName, badRef].map((failure) => failure instanceof InvalidSkillSourceFailure),
        floors,
      }).toEqual({
        unknown: new SkillSourceNotFoundFailure('nope'),
        failures: [true, true],
        floors: new StorageFailure('disk'),
      });
    });

    it('removes a registry with what it brought, refused while someone works as one of its types', async () => {
      // Arrange
      const made = registry();
      const [source] = await made.skillSources.add('git', REPO, { ref: 'v1' });
      await made.skillSources.sync(source!.id);
      await made.staff.save(aStaffMember({ id: 'staff-9', agentTypeId: 'type-1' }));

      // Act
      const [, busy] = await made.skillSources.remove(source!.id);
      await made.staff.remove('staff-9');
      const [, removed] = await made.skillSources.remove(source!.id);

      // Assert
      expect({ busy, removed, lint: made.skills.get('lint'), left: made.skillSources.list() }).toEqual({
        busy: new AgentTypeInUseFailure('type-1', 1),
        removed: undefined,
        lint: undefined,
        left: [],
      });
    });

    it('loads a sync the office stopped in the middle of as failed', async () => {
      // Arrange
      const made = testOffice();
      await made.sourceRecords.save({
        id: 'src-1',
        kind: 'git',
        url: REPO,
        addedAt: made.clock.now(),
        sync: { state: 'syncing', at: made.clock.now(), commit: 'abc1234' },
      });

      // Act
      await made.skillSources.load();

      // Assert
      expect(made.skillSources.list()[0]?.sync).toEqual({
        state: 'failed',
        at: made.clock.now(),
        commit: 'abc1234',
        message: 'The office stopped while it synced.',
      });
    });

    it('syncs, changes and removes a registry where the office takes no agent types', async () => {
      // Arrange
      const made = registry();
      const plain = new SkillSources(
        made.sourceRecords,
        made.sourceReader,
        made.skills,
        made.events,
        new SequentialIds('plain'),
        made.clock,
      );
      const [source] = await plain.add('git', REPO, { ref: 'v1' });

      // Act
      const [synced] = await plain.sync(source!.id);
      const [moved] = await plain.update(source!.id, { floors: ['floor-1'] });
      const [, removed] = await plain.remove(source!.id);

      // Assert
      expect({ synced: [synced?.skills, synced?.agentTypes], moved: moved?.floors, removed }).toEqual({
        synced: [1, 0],
        moved: ['floor-1'],
        removed: undefined,
      });
    });
  });
});
