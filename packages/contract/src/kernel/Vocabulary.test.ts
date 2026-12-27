import * as AgentManifest from './AgentManifest';
import * as Apps from './Apps';
import * as Automations from './Automations';
import * as Connectors from './Connectors';
import * as DepartmentColor from './DepartmentColor';
import * as Designs from './Designs';
import * as HarnessSignIn from './HarnessSignIn';
import * as Interview from './Interview';
import * as Notebook from './Notebook';
import * as Playbooks from './Playbooks';
import * as Preferences from './Preferences';
import * as Review from './Review';
import * as Rewind from './Rewind';
import * as RuleReview from './RuleReview';
import * as Rules from './Rules';
import * as Teamwork from './Teamwork';
import * as Workshops from './Workshops';

/**
 * The words and limits the server and the console share. Each list names each word once, and each limit is a whole
 * number above zero: a duplicate or a zero would be a typo that both sides would quietly agree on.
 */
const VOCABULARY = {
  AgentManifest,
  Apps,
  Automations,
  Connectors,
  DepartmentColor,
  Designs,
  HarnessSignIn,
  Interview,
  Notebook,
  Playbooks,
  Preferences,
  Review,
  RuleReview,
  Rewind,
  Rules,
  Teamwork,
  Workshops,
};

const exported = Object.entries(VOCABULARY).flatMap(([module, values]) =>
  Object.entries(values).map(([name, value]): [string, unknown] => [`${module}.${name}`, value]),
);

describe('The shared vocabulary', () => {
  it.each(exported.filter(([, value]) => Array.isArray(value)))(
    '%s names each word once',
    (_, words) => {
      // Arrange
      const list = Array.isArray(words) ? words : [];

      // Act
      const distinct = new Set(list);

      // Assert
      expect(list.length).toBeGreaterThan(0);
      expect(distinct.size).toBe(list.length);
    },
  );

  it.each(exported.filter(([, value]) => typeof value === 'number'))(
    '%s is a whole number above zero',
    (_, limit) => {
      // Act
      const whole = Number.isInteger(limit) && Number(limit) > 0;

      // Assert
      expect(whole).toBe(true);
    },
  );

  it('keeps the loop range and the slide size consistent', () => {
    // Act
    const loop = Interview.LOOP_MINUTES.min < Interview.LOOP_MINUTES.max;
    const slide = Designs.SLIDE_WIDTH / Designs.SLIDE_HEIGHT;

    // Assert
    expect(loop).toBe(true);
    expect(slide).toBeCloseTo(16 / 9);
    expect(Playbooks.ALL_CHECKS).toBe('checks');
    expect(Workshops.CONNECTION_SIGN_IN_FIELD).toBe('sign-in');
  });
});
