import { COMMANDS } from './Commands';

const RULE = { kind: 'sentence', title: '', text: 'Ask me before anything is published' };

describe('rule commands', () => {
  it.each(['block', 'ask'])('take a rule in your own words that says %s', (outcome) => {
    // Act
    const added = COMMANDS['rules.add'].safeParse({ ...RULE, outcome });
    const updated = COMMANDS['rules.update'].safeParse({ ruleId: 'rule-1', outcome });

    // Assert
    expect([added.data, updated.data]).toEqual([
      { ...RULE, outcome },
      { ruleId: 'rule-1', outcome },
    ]);
  });

  it('refuse an outcome that would let an action through', () => {
    // Act
    const added = COMMANDS['rules.add'].safeParse({ ...RULE, outcome: 'allow' });
    const updated = COMMANDS['rules.update'].safeParse({ ruleId: 'rule-1', outcome: 'allow' });

    // Assert
    expect([added.success, updated.success]).toEqual([false, false]);
  });
});
