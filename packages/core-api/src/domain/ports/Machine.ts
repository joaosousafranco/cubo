/** What this computer carries: its cores, its memory and how loaded it is now (the one-minute load average). */
export type MachineInfo = {
  readonly cores: number;
  readonly memoryBytes: number;
  readonly load: number;
};

export abstract class Machine {
  abstract info(): MachineInfo;
}
