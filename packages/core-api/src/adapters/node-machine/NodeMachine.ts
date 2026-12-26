import {
  availableParallelism,
  hostname,
  loadavg,
  type NetworkInterfaceInfo,
  networkInterfaces,
  totalmem,
} from 'node:os';
import { Injectable } from '@nestjs/common';

import type { Machine, MachineInfo } from '../../domain/ports/Machine';
import type { MachineAddresses } from '../../domain/ports/MachineAddresses';

/** This computer, as Node sees it: its load and the addresses of its interfaces. Windows has no load average and reports none. */
@Injectable()
export class NodeMachine implements Machine, MachineAddresses {
  info(): MachineInfo {
    return {
      cores: availableParallelism(),
      memoryBytes: totalmem(),
      load: Math.max(0, ...loadavg().slice(0, 1)),
    };
  }

  /** The interfaces of this computer, as Node lists them: one that is down may list nothing. */
  protected interfaces(): NodeJS.Dict<NetworkInterfaceInfo[]> {
    return networkInterfaces();
  }

  /** The addresses of its interfaces, and the names it answers to on a local network. */
  addresses(): readonly string[] {
    const name = hostname().toLowerCase();
    return [
      ...Object.values(this.interfaces()).flatMap((found) =>
        (found ?? []).map(({ address }) => address),
      ),
      name,
      `${name}.local`,
    ];
  }
}
