import { aTask } from '../../../../test/builders';
import { testOffice } from '../../../../test/TestOffice';
import { MAX_SAMPLES } from './SlotWatch';

describe('SlotWatch', () => {
  it('shows the slots now, the computer, and learns from a sample a minute', async () => {
    // Arrange
    const office = testOffice({
      tasks: [
        aTask({ status: 'working' }),
        aTask({ id: 'waits', staffId: undefined, status: 'queued' }),
      ],
    });
    await office.journal.load();

    // Act
    for (let minute = 0; minute < MAX_SAMPLES + 1; minute += 1) office.slotWatch.sample();
    const view = office.slotWatch.view();

    // Assert
    expect(view).toEqual({
      slots: 4,
      busy: 1,
      waiting: 1,
      suggested: 5,
      reason: 'waits',
      usualBusy: 1,
      waitedShare: 1,
      machine: { cores: 8, memoryGb: 16, load: 0.5 },
    });
  });
});
