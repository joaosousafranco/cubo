import { TestModels } from '../../../test/TestModels';
import type { MachineInfo } from '../ports/Machine';
import { MIN_SAMPLES, type SlotSample } from './Slots';

const models = new TestModels();

const ROOMY: MachineInfo = { cores: 8, memoryBytes: 16 * 1024 ** 3, load: 1 };

const samples = (count: number, sample: SlotSample): SlotSample[] =>
  Array.from({ length: count }, () => sample);

describe('Slots', () => {
  it('keeps the count while it learns, unless the computer carries fewer', () => {
    // Arrange
    const few = samples(MIN_SAMPLES - 1, { busy: 1, waiting: 0 });

    // Act
    const learning = models.slots.suggestSlots(4, few, ROOMY);
    const small = models.slots.suggestSlots(4, few, {
      cores: 2,
      memoryBytes: 8 * 1024 ** 3,
      load: 0,
    });

    // Assert
    expect({ learning, small }).toEqual({
      learning: { suggested: 4, reason: 'learning' },
      small: { suggested: 2, reason: 'machine' },
    });
  });

  it('suggests one more when tasks often waited, and fewer when people rarely filled the slots', () => {
    // Arrange
    const busy = [...samples(70, { busy: 4, waiting: 0 }), ...samples(30, { busy: 4, waiting: 2 })];
    const quiet = samples(100, { busy: 1, waiting: 0 });

    // Act
    const waits = models.slots.suggestSlots(4, busy, ROOMY);
    const fewer = models.slots.suggestSlots(6, quiet, ROOMY);

    // Assert
    expect({ waits, fewer }).toEqual({
      waits: { suggested: 5, reason: 'waits', usualBusy: 4, waitedShare: 0.3 },
      fewer: { suggested: 2, reason: 'quiet', usualBusy: 1, waitedShare: 0 },
    });
  });

  it('keeps a count that fits, and never suggests more than a loaded computer carries', () => {
    // Arrange
    const fits = [...samples(95, { busy: 3, waiting: 0 }), ...samples(5, { busy: 4, waiting: 1 })];
    const waited = samples(100, { busy: 4, waiting: 3 });

    // Act
    const same = models.slots.suggestSlots(4, fits, ROOMY);
    const loaded = models.slots.suggestSlots(4, waited, { ...ROOMY, load: 8 });
    const tiny = models.slots.suggestSlots(1, samples(100, { busy: 0, waiting: 0 }), {
      cores: 0,
      memoryBytes: 0,
      load: 0,
    });

    // Assert
    expect({ same: same.reason, loaded, tiny: tiny.suggested }).toEqual({
      same: 'fits',
      loaded: { suggested: 4, reason: 'machine', usualBusy: 4, waitedShare: 1 },
      tiny: 1,
    });
  });
});
