import { availableParallelism, loadavg, totalmem } from 'node:os';
import { Injectable } from '@nestjs/common';

import type { Machine, MachineInfo } from '../../domain/ports/Machine';

/** This computer, as Node sees it; Windows has no load average and reports none. */
@Injectable()
export class NodeMachine implements Machine {
  info(): MachineInfo {
    return {
      cores: availableParallelism(),
      memoryBytes: totalmem(),
      load: Math.max(0, ...loadavg().slice(0, 1)),
    };
  }
}
