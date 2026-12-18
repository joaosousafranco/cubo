import type { SlotReason } from '@cubo/contract/contract/Usage';
import { Injectable } from '@nestjs/common';

import type { MachineInfo } from '../ports/Machine';
import { MAX_WORKING_LIMIT } from './OfficeSettings';

/** How busy the office was at one moment: people working, and tasks waiting for a slot. */
export type SlotSample = { readonly busy: number; readonly waiting: number };

/** Samples it takes before the office suggests from what it saw: an hour of minutes. */
export const MIN_SAMPLES = 60;
/** What one more person working takes of memory, on average, with their agent and its tools. */
export const MEMORY_PER_SLOT_GB = 1.5;
/** Tasks waited in at least this share of the samples: one more slot helps. */
export const WAITED_OFTEN = 0.2;
/** Busier than this per core, the computer has no room for one more. */
export const LOADED_PER_CORE = 0.9;

const GB = 1024 ** 3;

export type SlotSuggestion = {
  readonly suggested: number;
  readonly reason: SlotReason;
  readonly usualBusy?: number;
  readonly waitedShare?: number;
};

/** How many people the office suggests may work at once, from how full its slots have been. */
@Injectable()
export class Slots {
  /** The ninetieth percentile: what usually works at once, leaving out the rare peaks. */
  private usual(values: readonly number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))]!;
  }

  /**
   * The slots the office suggests: one more when tasks often waited, fewer when people rarely filled them, never more than
   * this computer carries. The user accepts it; nothing changes on its own.
   */
  suggestSlots(
    current: number,
    samples: readonly SlotSample[],
    machine: MachineInfo,
  ): SlotSuggestion {
    const memoryCap = Math.floor(machine.memoryBytes / GB / MEMORY_PER_SLOT_GB);
    const machineCap = Math.max(1, Math.min(machine.cores, memoryCap, MAX_WORKING_LIMIT));
    const loaded = machine.load / Math.max(1, machine.cores) > LOADED_PER_CORE;
    const cap = loaded ? Math.min(machineCap, current) : machineCap;
    if (samples.length < MIN_SAMPLES) {
      const suggested = Math.min(current, cap);
      return { suggested, reason: suggested < current ? 'machine' : 'learning' };
    }
    const usualBusy = this.usual(samples.map((sample) => sample.busy));
    const waitedShare = samples.filter((sample) => sample.waiting > 0).length / samples.length;
    const demand =
      waitedShare >= WAITED_OFTEN
        ? current + 1
        : waitedShare === 0 && usualBusy < current - 1
          ? Math.max(1, usualBusy + 1)
          : current;
    const suggested = Math.max(1, Math.min(demand, cap));
    const reason: SlotReason =
      suggested < demand
        ? 'machine'
        : demand > current
          ? 'waits'
          : demand < current
            ? 'quiet'
            : 'fits';
    return { suggested, reason, usualBusy, waitedShare };
  }
}
