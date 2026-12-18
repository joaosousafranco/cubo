import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { Autonomy, PRESET_LEVELS } from '@cubo/contract/kernel/Autonomy';
import { ModelTiers } from '@cubo/contract/kernel/ModelTiers';

import { aFloor, anAgentType, aTask, NOW } from '../../../test/fixtures';
import { TrackRecord } from './TrackRecord';

const trackRecord = new TrackRecord(new Autonomy(), new ModelTiers());

const DAY = 24 * 60 * 60 * 1000;
const now = Date.parse(NOW);
const developer = anAgentType();
let ids = 0;

function ended(daysAgo: number, overrides: Partial<TaskView> = {}): TaskView {
  ids += 1;
  return aTask({
    id: `task-${ids}`,
    status: 'closed',
    outcome: 'delivered',
    closedAt: new Date(now - daysAgo * DAY).toISOString(),
    tokens: 100,
    ...overrides,
  });
}

/** Five delivered the first time with no touch from you. */
const STRONG = [1, 2, 3, 4, 5].map((day) => ended(day));
/** Five dropped after a round of review each. */
const WEAK = [1, 2, 3, 4, 5].map((day) =>
  ended(day, { outcome: 'dropped', reviewRounds: 1, touches: 1 }),
);

describe('TrackRecord', () => {
  describe('trackRecord', () => {
    it('counts the type’s top-level work that ended in the last 30 days, and in the 30 before', () => {
      // Arrange
      const tasks = [
        ended(1),
        ended(2, { reviewRounds: 2, touches: 3, tokens: 300 }),
        ended(3, { outcome: 'kept', touches: 1, tokens: undefined }),
        ended(4, {
          outcome: 'dropped',
          closedAt: undefined,
          updatedAt: new Date(now - 4 * DAY).toISOString(),
        }),
        ended(40, { touches: 1 }),
        ended(70),
        ended(1, { parentTaskId: 'task-1' }),
        ended(1, { agentTypeId: 'tester' }),
        aTask({ id: 'open', status: 'working' }),
      ];

      // Act
      const record = trackRecord.trackRecord({ tasks }, developer, now);

      // Assert
      expect(record).toEqual({
        agentTypeId: 'software-engineer',
        facts: { ended: 4, delivered: 2, firstTime: 1, reviewRounds: 2, untouched: 2, tokens: 500 },
        before: {
          ended: 1,
          delivered: 1,
          firstTime: 1,
          reviewRounds: 0,
          untouched: 0,
          tokens: 100,
        },
        trends: {},
        suggestions: [],
      });
    });

    it('is nothing while none of the type’s work ended, and looks only at the floor asked for', () => {
      // Arrange
      const tasks = [ended(1, { floorId: 'floor-2' })];

      // Act
      const office = trackRecord.trackRecord({ tasks }, developer, now);
      const floor = trackRecord.trackRecord({ tasks }, developer, now, { floor: aFloor() });
      const nothing = trackRecord.trackRecord({ tasks: [] }, developer, now);

      // Assert
      expect([office?.facts.ended, floor, nothing]).toEqual([1, undefined, undefined]);
    });

    it('says how each fact moved against the 30 days before', () => {
      // Arrange
      const before = [31, 32, 33].map((day) =>
        ended(day, { outcome: 'dropped', reviewRounds: 1, touches: 1 }),
      );
      before.push(ended(34, { tokens: 1000 }));
      const better = trackRecord.trackRecord({ tasks: [...before, ...STRONG] }, developer, now);
      const worse = trackRecord.trackRecord(
        { tasks: [...STRONG.map((task) => ({ ...task, closedAt: before[0]!.closedAt })), ...WEAK] },
        developer,
        now,
      );
      const same = trackRecord.trackRecord(
        {
          tasks: [
            ...STRONG,
            ...STRONG.map((task) => ({
              ...task,
              id: `${task.id}-old`,
              closedAt: before[0]!.closedAt,
            })),
          ],
        },
        developer,
        now,
      );

      // Assert
      expect([better?.trends, worse?.trends, same?.trends]).toEqual([
        {
          firstTime: 'better',
          reviewRounds: 'better',
          untouched: 'better',
          tokensPerDelivery: 'better',
        },
        { firstTime: 'worse', reviewRounds: 'worse', untouched: 'worse' },
        { firstTime: 'same', reviewRounds: 'same', untouched: 'same', tokensPerDelivery: 'same' },
      ]);
    });

    it('suggests a step up the dial and a lighter tier when the work holds up, and a step down when it does not', () => {
      // Arrange
      const careful = aFloor({
        autonomy: { preset: 'careful', levels: PRESET_LEVELS.careful, planFirst: false },
      });
      const pro = anAgentType({ model: 'tier:pro' });

      // Act
      const up = trackRecord.trackRecord({ tasks: STRONG }, pro, now, { floor: careful });
      const office = trackRecord.trackRecord({ tasks: STRONG }, pro, now);
      const down = trackRecord.trackRecord({ tasks: WEAK }, developer, now, {
        floor: aFloor({ typeDials: { 'software-engineer': 'balanced' } }),
      });

      // Assert
      expect([up?.suggestions, office?.suggestions, down?.suggestions]).toEqual([
        [
          { kind: 'dial', from: 'careful', to: 'balanced' },
          { kind: 'tier', from: 'pro', to: 'standard' },
        ],
        [{ kind: 'tier', from: 'pro', to: 'standard' }],
        [{ kind: 'dial', from: 'balanced', to: 'careful' }],
      ]);
    });

    it('suggests nothing past the ends of the dial and the tiers, on a custom dial, between strong and weak, or too soon', () => {
      // Arrange
      const top = aFloor({ typeDials: { 'software-engineer': 'autopilot' } });
      const custom = aFloor({
        autonomy: { preset: 'custom', levels: PRESET_LEVELS.careful, planFirst: false },
      });
      const middling = [...STRONG.slice(0, 3), ...WEAK.slice(0, 2)];

      // Act
      const suggested = [
        trackRecord.trackRecord({ tasks: STRONG }, anAgentType({ model: 'tier:lite' }), now, {
          floor: top,
        }),
        trackRecord.trackRecord({ tasks: STRONG }, anAgentType({ model: 'opus' }), now, {
          floor: custom,
        }),
        trackRecord.trackRecord({ tasks: WEAK }, developer, now, { floor: aFloor() }),
        trackRecord.trackRecord({ tasks: middling }, developer, now, { floor: aFloor() }),
        trackRecord.trackRecord({ tasks: STRONG.slice(1) }, developer, now, { floor: aFloor() }),
      ].map((record) => record?.suggestions);

      // Assert
      expect(suggested).toEqual([[], [], [], [], []]);
    });
  });

  describe('typePreset', () => {
    it('is the type’s own preset on the floor, else the floor’s dial, else the type’s run mode, and none on a custom dial', () => {
      // Arrange
      const dial = {
        preset: 'balanced',
        levels: PRESET_LEVELS.balanced,
        planFirst: false,
      } as const;

      // Act
      const presets = [
        trackRecord.typePreset(
          aFloor({ autonomy: dial, typeDials: { 'software-engineer': 'autopilot' } }),
          developer,
        ),
        trackRecord.typePreset(aFloor({ autonomy: dial }), developer),
        trackRecord.typePreset(aFloor(), anAgentType({ defaultRunMode: 'yolo' })),
        trackRecord.typePreset(aFloor({ autonomy: { ...dial, preset: 'custom' } }), developer),
      ];

      // Assert
      expect(presets).toEqual(['autopilot', 'balanced', 'autopilot', undefined]);
    });
  });

  describe('tokensPerDelivery', () => {
    it('spreads all the tokens over what was delivered, and is nothing while nothing was', () => {
      // Act
      const spread = trackRecord.tokensPerDelivery(
        trackRecord.factsOf([ended(1), ended(2, { outcome: 'dropped' })]),
      );
      const none = trackRecord.tokensPerDelivery(
        trackRecord.factsOf([ended(1, { outcome: 'dropped' })]),
      );

      // Assert
      expect([spread, none]).toEqual([200, undefined]);
    });
  });

  describe('earnedRunMode', () => {
    it('names the run mode of the preset a type earned on the floor, and nothing otherwise', () => {
      // Arrange
      const floor = aFloor({ typeDials: { 'software-engineer': 'balanced' } });

      // Act
      const modes = [
        trackRecord.earnedRunMode(floor, 'software-engineer'),
        trackRecord.earnedRunMode(floor, 'tester'),
        trackRecord.earnedRunMode(aFloor(), 'software-engineer'),
        trackRecord.earnedRunMode(undefined, 'software-engineer'),
        trackRecord.earnedRunMode(floor, undefined),
      ];

      // Assert
      expect(modes).toEqual(['streamlined', undefined, undefined, undefined, undefined]);
    });
  });
});
