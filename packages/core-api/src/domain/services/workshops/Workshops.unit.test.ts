import type { WorkshopKind, WorkshopSecretField } from '@cubo/contract/kernel/Workshops';
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { Fail, type Failure, mock, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { aHarness } from '../../../../test/builders';
import { FakeAgentRuntime } from '../../../../test/FakeAgentRuntime';
import { FakeWorkshopFolders } from '../../../../test/FakeWorkshopFolders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { InMemoryTranscriptStore } from '../../../../test/InMemoryTranscriptStore';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import type { Harness } from '../../models/Harness';
import { HarnessNotFoundFailure } from '../../models/HarnessNotFoundFailure';
import { HarnessUnavailableFailure } from '../../models/HarnessUnavailableFailure';
import { InvalidChatMessageFailure } from '../../models/InvalidChatMessageFailure';
import { InvalidSkillFailure } from '../../models/InvalidSkillFailure';
import { DEFAULT_SETTINGS } from '../../models/OfficeSettings';
import { SkillNotFoundFailure } from '../../models/SkillNotFoundFailure';
import { StorageFailure } from '../../models/StorageFailure';
import type { WorkshopSaveOptions } from '../../models/Workshop';
import { WorkshopBusyFailure } from '../../models/WorkshopBusyFailure';
import { WorkshopDraftFailure } from '../../models/WorkshopDraftFailure';
import { WorkshopNotFoundFailure } from '../../models/WorkshopNotFoundFailure';
import { WorkshopQuestionFailure } from '../../models/WorkshopQuestionFailure';
import { OfficeWorkshopLibrary } from '../office-workshop-library/OfficeWorkshopLibrary';
import { WorkshopContexts } from '../session-contexts/WorkshopContexts';
import type { SettingsService } from '../settings-service/SettingsService';
import { TaskPrompts } from '../task-prompts/TaskPrompts';
import { WorkshopTranscriptBook } from '../workshop-transcript-book/WorkshopTranscriptBook';
import { Workshops } from './Workshops';

const models = new TestModels();

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const SKILL = '---\nname: lint\ndescription: Lints\n---\nRun the linter.';

class FakeLibrary extends OfficeWorkshopLibrary {
  readonly saved: [WorkshopKind, string, WorkshopSaveOptions | undefined][] = [];
  refusal: Failure | undefined;

  constructor() {
    super(
      mock(),
      mock(),
      mock(),
      mock(),
      mock(),
      mock(),
      mock(),
      models.workshopRules,
      models.connectorRules,
      models.harnessRules,
      models.manifestText,
      models.officeTools,
    );
  }

  override async read(_kind: WorkshopKind, targetId: string): Promise<Result<string, Failure>> {
    if (targetId === 'harness-1') return Ok('---\nname: A\n---');
    return targetId === 'lint' ? Ok(SKILL) : Fail(new SkillNotFoundFailure(targetId));
  }

  override async save(
    kind: WorkshopKind,
    text: string,
    options?: WorkshopSaveOptions,
  ): Promise<Result<{ id: string }, Failure>> {
    if (this.refusal) return Fail(this.refusal);
    this.saved.push([kind, text, options]);
    return Ok({ id: 'saved-1' });
  }

  override async secretFields(
    kind: WorkshopKind,
    draft: string | undefined,
    targetId?: string,
  ): Promise<readonly WorkshopSecretField[]> {
    return kind === 'harness' && draft ? [{ name: 'API_KEY', kept: targetId === 'harness-1' }] : [];
  }

  override async context(kind: WorkshopKind): Promise<string | undefined> {
    return kind === 'playbook' ? 'Agent types: software-engineer' : undefined;
  }
}

function setup() {
  const folders = new FakeWorkshopFolders();
  const library = new FakeLibrary();
  const harnesses = new InMemoryRepository<Harness>([aHarness()]);
  const runtime = new FakeAgentRuntime();
  const events = new RecordingEvents();
  const transcripts = new InMemoryTranscriptStore();
  const clock = new FixedClock();
  const workshops = new Workshops(
    folders,
    library,
    harnesses,
    runtime,
    mock<SettingsService>({
      current: () => ({ ...DEFAULT_SETTINGS, officeHarnessId: 'harness-1' }),
    }),
    new WorkshopTranscriptBook(transcripts, events, clock, new SequentialIds(), models.transcript),
    events,
    new SequentialIds(),
    clock,
    new TaskPrompts(models.playbookRules),
    models.floorChatText,
    models.workshopRules,
    new WorkshopContexts(models.compaction),
    new WrittenOutTexts(),
  );
  const said = async (id: string) => {
    const [entries] = await workshops.transcript(id);
    return entries?.map((entry) =>
      entry.kind === 'notice' ? `${entry.severity}: ${entry.text}` : entry.kind,
    );
  };
  return { workshops, folders, library, harnesses, runtime, clock, said, events, transcripts };
}

describe('Workshops', () => {
  it('marks a workshop’s conversation as not from the console, and ignores one that is not there', async () => {
    // Arrange
    const { workshops, said } = setup();
    await workshops.sweep();
    await workshops.start('agentType', 'A reviewer for SQL', { floorId: 'floor-1' });

    // Act
    workshops.markNotFromConsole('workshop-1');
    workshops.markNotFromConsole('nope');

    // Assert
    expect(await said('workshop-1')).toEqual(['user', 'unpaired']);
  });

  it('starts a workshop in a folder of its own, reads the draft after each turn and saves it', async () => {
    // Arrange
    const { workshops, folders, library, runtime, said } = setup();
    await workshops.sweep();

    // Act
    const [started] = await workshops.start('agentType', 'A reviewer for SQL', {
      floorId: 'floor-1',
    });
    const working = workshops.list()[0]?.working;
    const session = runtime.lastSession;
    session.emit({ type: 'message', role: 'agent', text: 'Which harness?' });
    session.emit({ type: 'plan', items: [] });
    folders.files.set(
      '/workshops/workshop-1/AGENT.md',
      '---\ntitle: SQL reviewer\nrun-mode: plan\n---\nReview SQL.',
    );
    session.finishTurn();
    await settle();
    const listed = workshops.list()[0];
    const [saved] = await workshops.save('workshop-1');

    // Assert
    expect({
      started: [started?.title, started?.folder, started?.floorId],
      cwd: runtime.requests[0]?.cwd,
      persona: runtime.requests[0]?.instructions.includes('AGENT.md'),
      working,
      listed: [listed?.title, listed?.working, listed?.draft?.split('\n')[1]],
      transcript: await said('workshop-1'),
      saved,
      library: library.saved.map(([kind, , options]) => [kind, options]),
      after: [workshops.list(), folders.folders.size, session.closed, folders.cleared],
    }).toEqual({
      started: ['A reviewer for SQL', '/workshops/workshop-1', 'floor-1'],
      cwd: '/workshops/workshop-1',
      persona: true,
      working: true,
      listed: ['SQL reviewer', false, 'title: SQL reviewer'],
      transcript: undefined,
      saved: { id: 'saved-1' },
      library: [['agentType', { targetId: undefined, floorId: 'floor-1' }]],
      after: [[], 0, true, true],
    });
  });

  it('gives the agent the settings the user chose in its first prompt, and keeps them out of the transcript', async () => {
    // Arrange
    const { workshops, runtime } = setup();

    // Act
    await workshops.start('agentType', 'A reviewer for SQL', {
      preferences: { defaultRunMode: 'streamlined', tools: [] },
    });
    const [entries] = await workshops.transcript('workshop-1');

    // Assert
    expect({
      prompt: runtime.lastSession.prompts,
      transcript: entries?.map((entry) => (entry.kind === 'user' ? entry.text : entry.kind)),
    }).toEqual({
      prompt: [
        'The user chose these settings; keep them in the AGENT.md frontmatter unless asked to change them: run-mode: streamlined; tools: none.\n\nA reviewer for SQL',
      ],
      transcript: ['A reviewer for SQL'],
    });
  });

  it('sends only what the user wrote when no setting was chosen', async () => {
    // Arrange
    const { workshops, runtime } = setup();

    // Act
    await workshops.start('agentType', 'A reviewer for SQL', { preferences: {} });

    // Assert
    expect(runtime.lastSession.prompts).toEqual(['A reviewer for SQL']);
  });

  it('keeps the conversation, and lets the agent write only in its folder', async () => {
    // Arrange
    const { workshops, runtime, said } = setup();
    await workshops.start('skill', 'A lint skill');
    const session = runtime.lastSession;

    // Act
    session.emit({ type: 'message', role: 'agent', text: 'Sure.' });
    session.emit({ type: 'notice', severity: 'info', text: 'Hi' });
    const inside = await session.requestPermission({
      id: 'p',
      title: 'Write',
      toolKind: 'edit',
      paths: ['/workshops/workshop-1/SKILL.md'],
      options: [{ id: 'ok', name: 'Allow', kind: 'allow_once' }],
    });
    session.finishTurn('max_tokens');
    await settle();

    // Assert
    expect({ inside, said: await said('workshop-1') }).toEqual({
      inside: { outcome: 'selected', optionId: 'ok' },
      said: ['user', 'agent', 'info: Hi', 'warning: office:stop-max-tokens'],
    });
  });

  it('says in the conversation that it refused a write, and says nothing of another refusal', async () => {
    // Arrange
    const { workshops, runtime, said } = setup();
    await workshops.start('skill', 'A lint skill');
    const session = runtime.lastSession;
    const asked = (toolKind: 'edit' | 'execute') => ({
      id: toolKind,
      title: 'Write',
      toolKind,
      paths: ['/elsewhere/SKILL.md'],
      options: [{ id: 'no', name: 'Reject', kind: 'reject_once' as const }],
    });

    // Act
    await session.requestPermission(asked('execute'));
    await session.requestPermission(asked('edit'));

    // Assert
    expect(await said('workshop-1')).toEqual(['user', 'warning: office:workshop-write-refused']);
  });

  it('says in the conversation when it refused a write because of its size', async () => {
    // Arrange
    const { workshops, runtime, said } = setup();
    await workshops.start('skill', 'A lint skill');

    // Act
    await runtime.lastSession.requestPermission({
      id: 'p',
      title: 'Write',
      toolKind: 'edit',
      paths: ['/workshops/workshop-1/SKILL.md'],
      partlyUnread: true,
      options: [{ id: 'no', name: 'Reject', kind: 'reject_once' }],
    });

    // Assert
    expect(await said('workshop-1')).toEqual([
      'user',
      'warning: office:workshop-write-refused-size',
    ]);
  });

  describe("the agent's questions", () => {
    const question = (id: string) => ({
      id,
      title: 'Which linter?',
      detail: 'Pick one',
      question: true,
      options: [
        { id: 'choice:0', name: 'Biome', kind: 'allow_once' as const },
        { id: 'decline', name: 'None', kind: 'reject_once' as const },
      ],
    });

    it('shows a question without the words that are only for matching limits', async () => {
      // Arrange
      const { workshops, runtime } = setup();
      await workshops.start('skill', 'A lint skill');

      // Act
      const asked = {
        ...question('q'),
        command: 'echo secret-command',
        commandContext: ['secret-context'],
        otherShell: true,
      };
      void runtime.lastSession.requestPermission(asked);

      // Assert
      expect(JSON.stringify(workshops.list()[0]?.question)).not.toContain('secret-');
      expect(workshops.list()[0]?.question).not.toHaveProperty('otherShell');
    });

    it('writes out what would not show in a question’s title and detail', async () => {
      // Arrange
      const { workshops, runtime } = setup();
      await workshops.start('skill', 'A lint skill');

      // Act
      void runtime.lastSession.requestPermission({
        ...question('q'),
        title: 'Which\u202E one?',
        detail: 'Pick\u200B one',
      });

      // Assert
      expect(workshops.list()[0]?.question).toMatchObject({
        title: 'Which\\u202e one?',
        detail: 'Pick\\u200b one',
      });
    });

    it('adds no detail to a question that has none', async () => {
      // Arrange
      const { workshops, runtime } = setup();
      await workshops.start('skill', 'A lint skill');
      const { detail: _none, ...asked } = question('q');

      // Act
      void runtime.lastSession.requestPermission(asked);

      // Assert
      expect(workshops.list()[0]?.question).not.toHaveProperty('detail');
    });

    it('takes no answer meant for the question before the one on show', async () => {
      // Arrange
      const { workshops, runtime } = setup();
      await workshops.start('skill', 'A lint skill');
      const session = runtime.lastSession;
      const first = session.requestPermission(question('q'));
      const earlier = workshops.list()[0]!.question!.id;
      void session.requestPermission(question('q'));
      await first;

      // Act
      const [, stale] = workshops.answer('workshop-1', earlier, 'choice:0');

      // Assert
      expect({ stale, waits: workshops.list()[0]?.question?.id !== earlier }).toEqual({
        stale: new WorkshopQuestionFailure('workshop-1', 'choice:0'),
        waits: true,
      });
    });

    it('holds a question as a card until the user picks an answer', async () => {
      // Arrange
      const { workshops, runtime } = setup();
      await workshops.start('skill', 'A lint skill');
      const session = runtime.lastSession;

      // Act
      const decision = session.requestPermission(question('q'));
      const shown = workshops.list()[0]?.question;
      const [, unknown] = workshops.answer('workshop-1', shown!.id, 'choice:7');
      const [, gone] = workshops.answer('nope', shown!.id, 'choice:0');
      const answered = workshops.answer('workshop-1', shown!.id, 'choice:0');
      const [, twice] = workshops.answer('workshop-1', shown!.id, 'choice:0');

      // Assert
      expect({
        shown,
        unknown,
        gone,
        answered,
        twice,
        decision: await decision,
        after: workshops.list()[0]?.question,
      }).toEqual({
        shown: { ...question('q'), id: 'permission-1', requestedAt: TEST_NOW },
        unknown: new WorkshopQuestionFailure('workshop-1', 'choice:7'),
        gone: new WorkshopNotFoundFailure('nope'),
        answered: Ok(undefined),
        twice: new WorkshopQuestionFailure('workshop-1', 'choice:0'),
        decision: { outcome: 'selected', optionId: 'choice:0' },
        after: undefined,
      });
    });

    it('cancels a question when another comes, the answer stops or the workshop ends', async () => {
      // Arrange
      const { workshops, runtime } = setup();
      await workshops.start('skill', 'A lint skill');
      const session = runtime.lastSession;

      // Act
      const first = session.requestPermission(question('first'));
      const second = session.requestPermission(question('second'));
      await workshops.stop('workshop-1');
      const third = session.requestPermission(question('third'));
      await workshops.close('workshop-1');

      // Assert
      expect(await Promise.all([first, second, third])).toEqual([
        { outcome: 'cancelled' },
        { outcome: 'cancelled' },
        { outcome: 'cancelled' },
      ]);
    });
  });

  it('changes a skill starting from its file, and keeps the draft when the agent writes nothing more', async () => {
    // Arrange
    const { workshops, folders, runtime } = setup();

    // Act
    const [started] = await workshops.start('skill', 'Make it shorter', { targetId: 'lint' });
    const written = folders.files.get('/workshops/workshop-1/SKILL.md');
    folders.files.clear();
    runtime.lastSession.finishTurn();
    await settle();

    // Assert
    expect({
      started: [
        started?.title,
        started?.targetId,
        started?.base === SKILL,
        started?.draft === SKILL,
      ],
      written,
      draft: workshops.list()[0]?.draft,
      persona: runtime.requests[0]?.instructions.includes('holds the current version'),
    }).toEqual({
      started: ['lint', 'lint', true, true],
      written: SKILL,
      draft: SKILL,
      persona: true,
    });
  });

  it('tells a playbook’s agent what the library gives it to know', async () => {
    // Arrange
    const { workshops, runtime } = setup();

    // Act
    const [started] = await workshops.start('playbook', 'A way to try ideas out');

    // Assert
    expect({
      title: started?.title,
      persona: runtime.requests[0]?.instructions.endsWith('Agent types: software-engineer'),
      file: runtime.requests[0]?.instructions.includes('PLAYBOOK.md'),
    }).toEqual({ title: 'A way to try ideas out', persona: true, file: true });
  });

  it('sends more, refuses while it answers, and stops an answer', async () => {
    // Arrange
    const { workshops, runtime, said } = setup();
    await workshops.start('rule', 'No force push');
    const session = runtime.lastSession;

    // Act
    const [, busy] = await workshops.send('workshop-1', 'And no -f');
    const [, stopped] = await workshops.stop('workshop-1');
    await settle();
    const [, idleStop] = await workshops.stop('workshop-1');
    const [, sent] = await workshops.send('workshop-1', 'And no -f');
    session.failTurn('The agent went away.');
    await settle();

    // Assert
    expect({
      busy,
      stopped,
      idleStop,
      sent,
      cancelled: session.cancelled,
      said: await said('workshop-1'),
    }).toEqual({
      busy: new WorkshopBusyFailure('workshop-1'),
      stopped: undefined,
      idleStop: undefined,
      sent: undefined,
      cancelled: 1,
      said: ['user', 'user', 'error: The agent went away.'],
    });
  });

  it('refuses what it cannot do', async () => {
    // Arrange
    const { workshops, folders, runtime } = setup();
    await workshops.start('skill', 'A lint skill');
    runtime.lastSession.finishTurn();
    await settle();

    // Act
    const failures = [
      (await workshops.start('skill', '  '))[1],
      (await workshops.start('skill', 'Change it', { targetId: 'gone' }))[1],
      (await workshops.send('workshop-1', ' '))[1],
      (await workshops.send('gone', 'Hi'))[1],
      (await workshops.stop('gone'))[1],
      (await workshops.save('gone'))[1],
      (await workshops.close('gone'))[1],
      (await workshops.transcript('gone'))[1],
      (await workshops.save('workshop-1'))[1],
    ];
    await workshops.start('skill', 'Another');
    folders.files.set('/workshops/workshop-2/SKILL.md', '  \n');
    runtime.lastSession.finishTurn();
    await settle();
    const [, blank] = await workshops.save('workshop-2');

    // Assert
    expect({ failures, blank, open: workshops.list().length }).toEqual({
      failures: [
        expect.any(InvalidChatMessageFailure),
        new SkillNotFoundFailure('gone'),
        expect.any(InvalidChatMessageFailure),
        new WorkshopNotFoundFailure('gone'),
        new WorkshopNotFoundFailure('gone'),
        new WorkshopNotFoundFailure('gone'),
        new WorkshopNotFoundFailure('gone'),
        new WorkshopNotFoundFailure('gone'),
        new WorkshopDraftFailure('Nothing is written yet.'),
      ],
      blank: new WorkshopDraftFailure('Nothing is written yet.'),
      open: 2,
    });
  });

  describe('secrets', () => {
    it('says which values the draft needs typed at save, from the start of a change and after each turn', async () => {
      // Arrange
      const { workshops, folders, runtime } = setup();

      // Act
      await workshops.start('harness', 'Another key', { targetId: 'harness-1' });
      const change = workshops.list()[0]?.secretFields;
      await workshops.start('harness', 'An agent');
      const fresh = workshops.list()[1]?.secretFields;
      folders.files.set('/workshops/workshop-2/HARNESS.md', '---\nname: B\n---');
      runtime.lastSession.finishTurn();
      await settle();

      // Assert
      expect({ change, fresh, after: workshops.list()[1]?.secretFields }).toEqual({
        change: [{ name: 'API_KEY', kept: true }],
        fresh: undefined,
        after: [{ name: 'API_KEY', kept: false }],
      });
    });

    it('hands the typed values to the library only, never to an event, the transcript or the workshop', async () => {
      // Arrange
      const { workshops, folders, library, runtime, events, transcripts } = setup();
      await workshops.start('harness', 'An agent');
      folders.files.set('/workshops/workshop-1/HARNESS.md', '---\nname: A\n---');
      runtime.lastSession.finishTurn();
      await settle();
      library.refusal = new InvalidSkillFailure('bad');
      const [, refused] = await workshops.save('workshop-1', { API_KEY: 'key-refused' });
      const kept = JSON.stringify(workshops.list());
      library.refusal = undefined;

      // Act
      const [saved] = await workshops.save('workshop-1', { API_KEY: 'key-saved' });

      // Assert
      const seen = JSON.stringify([events.events, events.notices, [...transcripts.transcripts]]);
      expect({
        refused,
        saved,
        library: library.saved.map(([kind, , options]) => [kind, options?.secrets]),
        leaked: ['key-refused', 'key-saved'].filter(
          (value) => seen.includes(value) || kept.includes(value),
        ),
      }).toEqual({
        refused: new InvalidSkillFailure('bad'),
        saved: { id: 'saved-1' },
        library: [['harness', { API_KEY: 'key-saved' }]],
        leaked: [],
      });
    });
  });

  it('refuses a saved draft the library does not take, keeping the workshop open', async () => {
    // Arrange
    const { workshops, folders, library, runtime } = setup();
    await workshops.start('skill', 'A lint skill');
    folders.files.set('/workshops/workshop-1/SKILL.md', 'not a skill');
    runtime.lastSession.finishTurn();
    await settle();
    library.refusal = new InvalidSkillFailure('bad');

    // Act
    const [, refused] = await workshops.save('workshop-1');

    // Assert
    expect({ refused, open: workshops.list().length }).toEqual({
      refused: new InvalidSkillFailure('bad'),
      open: 1,
    });
  });

  it('leaves nothing behind when it cannot start', async () => {
    // Arrange
    const { workshops, folders, harnesses, runtime } = setup();
    const unavailable = new HarnessUnavailableFailure('harness-1', 'down');

    // Act
    folders.failing = 'create';
    const [, create] = await workshops.start('skill', 'Hi');
    folders.failing = 'write';
    const [, write] = await workshops.start('skill', 'Hi', { targetId: 'lint' });
    folders.failing = undefined;
    runtime.nextFailure = unavailable;
    const [, open] = await workshops.start('skill', 'Hi');
    harnesses.failOn('get', new StorageFailure('disk'));
    const [, read] = await workshops.start('skill', 'Hi');
    const empty = setup();
    await empty.harnesses.remove('harness-1');
    const [, missing] = await empty.workshops.start('skill', 'Hi');

    // Assert
    expect({
      failures: [create, write, open, read, missing],
      folders: folders.folders.size,
    }).toEqual({
      failures: [
        new StorageFailure('disk full'),
        new StorageFailure('disk full'),
        unavailable,
        new StorageFailure('disk'),
        new HarnessNotFoundFailure('harness-1'),
      ],
      folders: 0,
    });
  });

  it('keeps a workshop’s context size, compacting mark and compactions, and shows a compaction as the office’s', async () => {
    // Arrange
    const { workshops, runtime, said } = setup();
    await workshops.start('skill', 'A skill for SQL');
    const session = runtime.lastSession;
    const record = { at: TEST_NOW, reason: 'mid-turn', before: 210_000, after: 40_000 } as const;

    // Act
    session.emit({ type: 'usage', usage: { used: 210_000, size: 1_000_000 } });
    session.emit({ type: 'compacting', active: true });
    const compacting = workshops.list()[0]?.compacting;
    session.emit({ type: 'compaction', record });
    session.emit({ type: 'compacting', active: false });

    // Assert
    const workshop = workshops.list()[0]!;
    expect({
      compacting,
      context: [workshop.usage, 'compacting' in workshop, workshop.compactions],
      said: await said('workshop-1'),
    }).toEqual({
      compacting: true,
      context: [{ used: 210_000, size: 1_000_000 }, false, [record]],
      said: ['user', 'compaction'],
    });
  });

  it('forgets a closed workshop’s context and ignores what its agent still reports', async () => {
    // Arrange
    const { workshops, runtime } = setup();
    await workshops.start('skill', 'One');
    const session = runtime.lastSession;
    session.emit({ type: 'compacting', active: true });

    // Act
    await workshops.close('workshop-1');
    session.emit({ type: 'usage', usage: { used: 10, size: 100 } });
    await workshops.start('skill', 'Two');

    // Assert
    expect(
      workshops.list().map((workshop) => [workshop.id, workshop.usage, workshop.compacting]),
    ).toEqual([['workshop-2', undefined, undefined]]);
  });

  it('ends a turn quietly for a workshop closed while it answered, or while its draft was read', async () => {
    // Arrange
    const { workshops, folders, runtime } = setup();
    await workshops.start('skill', 'One');
    const first = runtime.lastSession;
    await workshops.start('skill', 'Two');
    const second = runtime.lastSession;

    // Act
    await workshops.close('workshop-1');
    first.finishTurn();
    folders.whileReading = async () => {
      folders.whileReading = undefined;
      await workshops.close('workshop-2');
    };
    second.finishTurn();
    await settle();
    await workshops.start('skill', 'Three');
    await workshops.shutdown();

    // Assert
    expect({
      open: workshops.list(),
      closed: runtime.sessions.map((session) => session.closed),
    }).toEqual({
      open: [],
      closed: [true, true, true],
    });
  });
});
