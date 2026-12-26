import { mock } from '@jsfsi-core/ts-crossplatform';

import { OfficeAddresses } from '../src/domain/models/OfficeAddresses';
import type { MachineAddresses } from '../src/domain/ports/MachineAddresses';

/** The addresses of an office that listens on port 4517 (and the given others) of this computer's loopback address. */
export function listeningOffice(...otherPorts: number[]): OfficeAddresses {
  const addresses = new OfficeAddresses(
    mock<MachineAddresses>({ addresses: () => ['192.168.1.20'] }),
  );
  addresses.listening([4517, ...otherPorts], ['127.0.0.1']);
  return addresses;
}
