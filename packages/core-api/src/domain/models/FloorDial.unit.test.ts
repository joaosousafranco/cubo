import { PRESET_LEVELS } from '@cubo/contract/kernel/Autonomy';
import { TestModels } from '../../../test/TestModels';

import type { Floor } from './Floor';
import { InvalidFloorFailure } from './InvalidFloorFailure';

const models = new TestModels();

const floor: Floor = {
  id: 'f1',
  name: 'Shop',
  path: '/shop',
  departments: [],
  createdAt: '2026-01-01T00:00:00.000Z',
};

describe('FloorDial', () => {
  describe('setDial', () => {
    it('gives a preset its levels', () => {
      // Arrange
      const changes = { preset: 'balanced', planFirst: true } as const;

      // Act
      const [dialed] = models.floorDial.setDial(floor, changes);

      // Assert
      expect(dialed?.autonomy).toEqual({
        preset: 'balanced',
        levels: PRESET_LEVELS.balanced,
        planFirst: true,
      });
    });

    it('keeps custom levels, naming the preset they match', () => {
      // Arrange
      const custom = { ...PRESET_LEVELS.careful, network: 'go' } as const;

      // Act
      const [own] = models.floorDial.setDial(floor, {
        preset: 'custom',
        levels: custom,
        planFirst: false,
      });
      const [same] = models.floorDial.setDial(floor, {
        preset: 'custom',
        levels: PRESET_LEVELS.autopilot,
        planFirst: false,
      });

      // Assert
      expect([
        own?.autonomy?.preset,
        own?.autonomy?.levels.network,
        same?.autonomy?.preset,
      ]).toEqual(['custom', 'go', 'autopilot']);
    });

    it('refuses a custom dial without levels', () => {
      // Arrange
      const changes = { preset: 'custom', planFirst: false } as const;

      // Act
      const [, failure] = models.floorDial.setDial(floor, changes);

      // Assert
      expect(failure).toBeInstanceOf(InvalidFloorFailure);
    });
  });

  describe('setTypeDial', () => {
    it('puts a type on a preset of its own, changes it, and puts it back on the floor’s dial', () => {
      // Arrange
      const dialed = models.floorDial.setTypeDial(floor, 'software-engineer', 'balanced');

      // Act
      const both = models.floorDial.setTypeDial(dialed, 'tester', 'careful');
      const changed = models.floorDial.setTypeDial(both, 'software-engineer', 'autopilot');
      const back = models.floorDial.setTypeDial(
        models.floorDial.setTypeDial(changed, 'software-engineer', null),
        'tester',
        null,
      );

      // Assert
      expect([dialed.typeDials, changed.typeDials, back]).toEqual([
        { 'software-engineer': 'balanced' },
        { 'software-engineer': 'autopilot', tester: 'careful' },
        floor,
      ]);
    });
  });
});
