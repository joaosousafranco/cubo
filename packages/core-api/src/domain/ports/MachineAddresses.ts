/** The network addresses of this computer's own interfaces: LAN, VPN and loopback, as text. */
export abstract class MachineAddresses {
  abstract addresses(): readonly string[];
}
