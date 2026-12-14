import { PRESET_LEVELS } from '#shared/kernel/Autonomy';

import type { Floor } from './Floor';
import { setDial, setTypeDial } from './FloorDial';
import { InvalidFloorFailure } from './failures/InvalidFloorFailure';

const floor: Floor = { id: 'f1', name: 'Shop', path: '/shop', departments: [], createdAt: '2026-01-01T00:00:00.000Z' };

describe('setDial', () => {
  it('gives a preset its levels', () => {
    // Arrange
    const changes = { preset: 'balanced', planFirst: true } as const;

    // Act
    const [dialed] = setDial(floor, changes);

    // Assert
    expect(dialed?.autonomy).toEqual({ preset: 'balanced', levels: PRESET_LEVELS.balanced, planFirst: true });
  });

  it('keeps custom levels, naming the preset they match', () => {
    // Arrange
    const custom = { ...PRESET_LEVELS.careful, network: 'go' } as const;

    // Act
    const [own] = setDial(floor, { preset: 'custom', levels: custom, planFirst: false });
    const [same] = setDial(floor, { preset: 'custom', levels: PRESET_LEVELS.autopilot, planFirst: false });

    // Assert
    expect([own?.autonomy?.preset, own?.autonomy?.levels.network, same?.autonomy?.preset]).toEqual([
      'custom',
      'go',
      'autopilot',
    ]);
  });

  it('refuses a custom dial without levels', () => {
    // Arrange
    const changes = { preset: 'custom', planFirst: false } as const;

    // Act
    const [, failure] = setDial(floor, changes);

    // Assert
    expect(failure).toBeInstanceOf(InvalidFloorFailure);
  });
});

describe('setTypeDial', () => {
  it('puts a type on a preset of its own, changes it, and puts it back on the floor’s dial', () => {
    // Arrange
    const dialed = setTypeDial(floor, 'software-engineer', 'balanced');

    // Act
    const both = setTypeDial(dialed, 'tester', 'careful');
    const changed = setTypeDial(both, 'software-engineer', 'autopilot');
    const back = setTypeDial(setTypeDial(changed, 'software-engineer', null), 'tester', null);

    // Assert
    expect([dialed.typeDials, changed.typeDials, back]).toEqual([
      { 'software-engineer': 'balanced' },
      { 'software-engineer': 'autopilot', tester: 'careful' },
      floor,
    ]);
  });
});
