import type { SlotsView } from '#shared/contract/Usage';

import type { SlotSample } from '../../models/office/Slots';
import { suggestSlots } from '../../models/office/Slots';
import { peopleWorking } from '../../models/staff/Staffing';
import type { Task } from '../../models/task/Task';
import type { Machine } from '../../ports/Machine';
import type { SettingsProvider } from '../tasks/TaskRunner';

/** How often the office looks at how busy it is. */
export const SAMPLE_MS = 60_000;
/** A week of samples, one a minute. */
export const MAX_SAMPLES = 7 * 24 * 60;

const GB = 1024 ** 3;

/** Watches how busy the slots are, a sample a minute, and suggests how many there should be. */
export class SlotWatch {
  private readonly samples: SlotSample[] = [];

  constructor(
    private readonly tasks: { all(): readonly Task[] },
    private readonly settings: SettingsProvider,
    private readonly machine: Machine,
  ) {}

  sample(): void {
    this.samples.push(this.now());
    if (this.samples.length > MAX_SAMPLES) this.samples.shift();
  }

  view(): SlotsView {
    const { busy, waiting } = this.now();
    const slots = this.settings.current().maxWorking;
    const machine = this.machine.info();
    return {
      slots,
      busy,
      waiting,
      ...suggestSlots(slots, this.samples, machine),
      machine: {
        cores: machine.cores,
        memoryGb: Math.round(machine.memoryBytes / GB),
        load: Math.round(machine.load * 100) / 100,
      },
    };
  }

  private now(): SlotSample {
    const tasks = this.tasks.all();
    return { busy: peopleWorking(tasks), waiting: tasks.filter((task) => task.status === 'queued').length };
  }
}
