import { TaskStates } from '@cubo/contract/kernel/TaskStates';

import { aFloor, aHarness, anAgentType, aPerson, aRule, aSnapshot } from '../../../test/fixtures';
import { OfficeSelectors } from './OfficeSelectors';
import { MAX_SENTENCE, MIN_SENTENCE, SentenceRules } from './SentenceRules';

const rules = new SentenceRules(new OfficeSelectors(new TaskStates()));
const PLAN = { preset: 'careful', planFirst: true } as const;
const floorWith = (planFirst: boolean) =>
  aFloor({
    autonomy: {
      ...PLAN,
      planFirst,
      levels: {
        read: 'go',
        edit: 'ask',
        run: 'ask',
        network: 'ask',
        commit: 'ask',
        pullRequest: 'ask',
        delete: 'ask',
        schedule: 'ask',
        shape: 'ask',
        outside: 'ask',
      },
    },
  });

describe('SentenceRules', () => {
  it.each([
    [true, true],
    [undefined, false],
  ] as const)('are in force only when the office says so (%s)', (sentenceRules, expected) => {
    // Arrange
    const snapshot = aSnapshot(sentenceRules ? { sentenceRules } : {});

    // Act
    const inForce = rules.inForce(snapshot);

    // Assert
    expect(inForce).toBe(expected);
  });

  it.each([
    ['a suggested sentence rule, not in force', 'sentence', true, undefined, false],
    ['a suggested sentence rule, in force', 'sentence', true, true, true],
    ['a suggested instruction', 'instruction', true, undefined, true],
    ['a kept rule', 'instruction', false, true, false],
  ] as const)('waits for your OK: %s', (_name, kind, suggested, sentenceRules, expected) => {
    // Arrange
    const snapshot = aSnapshot(sentenceRules ? { sentenceRules } : {});

    // Act
    const waits = rules.waits(snapshot, aRule({ kind, suggested }));

    // Assert
    expect(waits).toBe(expected);
  });

  it.each([
    ['x'.repeat(MIN_SENTENCE - 1), 'short'],
    [`  ${'x'.repeat(MIN_SENTENCE - 1)}   `, 'short'],
    ['x'.repeat(MIN_SENTENCE), undefined],
    ['x'.repeat(MAX_SENTENCE), undefined],
    [` ${'x'.repeat(MAX_SENTENCE)} `, undefined],
    ['x'.repeat(MAX_SENTENCE + 1), 'long'],
  ])('finds what is wrong with a sentence', (text, expected) => {
    // Act
    const problem = rules.problem(text);

    // Assert
    expect(problem).toBe(expected);
  });

  it.each([
    ['every harness has a mode that asks', { manual: 'default', plan: 'plan' }, false, false],
    ['the harness has no mode that asks', {}, false, true],
    [
      'the harness asks only in plan mode, and the floor does not plan',
      { plan: 'ro' },
      false,
      true,
    ],
    ['the harness asks only in plan mode, and the floor plans first', { plan: 'ro' }, true, false],
  ] as const)('says whether some actions go unseen: %s', (_name, modeMap, planFirst, expected) => {
    // Arrange
    const snapshot = aSnapshot({
      floors: [floorWith(planFirst)],
      harnesses: [aHarness({ modeMap })],
      staff: [],
    });

    // Act
    const unseen = rules.unseen(snapshot, floorWith(planFirst));

    // Assert
    expect(unseen).toBe(expected);
  });

  it('reads the harness of each person on the floor, in their type’s run mode where the floor has no dial', () => {
    // Arrange
    const snapshot = aSnapshot({
      harnesses: [aHarness(), aHarness({ id: 'other', modeMap: { plan: 'ro' } })],
      agentTypes: [anAgentType({ harnessId: 'other', defaultRunMode: 'plan' })],
      staff: [aPerson(), aPerson({ id: 'elsewhere', floorId: 'floor-2' })],
    });

    // Act
    const planning = rules.unseen(snapshot, aFloor());
    const working = rules.unseen(
      { ...snapshot, agentTypes: [anAgentType({ harnessId: 'other' })] },
      aFloor(),
    );

    // Assert
    expect([planning, working]).toEqual([false, true]);
  });

  it('takes a harness or a type the office does not list for one that may not ask', () => {
    // Arrange
    const snapshot = aSnapshot({ harnesses: [] });
    const withoutType = aSnapshot({ agentTypes: [] });

    // Act
    const found = [rules.unseen(snapshot, aFloor()), rules.unseen(withoutType, aFloor())];

    // Assert
    expect(found).toEqual([true, false]);
  });
});
