import type { SlotsView } from '@cubo/contract/contract/Usage';
import { Injectable } from '@nestjs/common';
import type { SlotSample } from '../../models/Slots';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Slots } from '../../models/Slots';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Staffing } from '../../models/Staffing';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Machine } from '../../ports/Machine';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsService } from '../settings-service/SettingsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';

/** How often the office looks at how busy it is. */
export const SAMPLE_MS = 60_000;
/** A week of samples, one a minute. */
export const MAX_SAMPLES = 7 * 24 * 60;

const GB = 1024 ** 3;

/** Watches how busy the slots are, a sample a minute, and suggests how many there should be. */
@Injectable()
export class SlotWatch {
  private readonly samples: SlotSample[] = [];

  constructor(
    private readonly tasks: TaskJournal,
    private readonly settings: SettingsService,
    private readonly machine: Machine,
    private readonly slots: Slots,
    private readonly staffing: Staffing,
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
      ...this.slots.suggestSlots(slots, this.samples, machine),
      machine: {
        cores: machine.cores,
        memoryGb: Math.round(machine.memoryBytes / GB),
        load: Math.round(machine.load * 100) / 100,
      },
    };
  }

  private now(): SlotSample {
    const tasks = this.tasks.all();
    return {
      busy: this.staffing.peopleWorking(tasks),
      waiting: tasks.filter((task) => task.status === 'queued').length,
    };
  }
}
