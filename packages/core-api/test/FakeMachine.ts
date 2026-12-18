import type { Machine, MachineInfo } from '../src/domain/ports/Machine';

/** A computer of eight cores and 16 GB, idle unless a test says otherwise. */
export class FakeMachine implements Machine {
  current: MachineInfo = { cores: 8, memoryBytes: 16 * 1024 ** 3, load: 0.5 };

  info(): MachineInfo {
    return this.current;
  }
}
