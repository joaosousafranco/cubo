import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { MachineAddresses } from '../ports/MachineAddresses';

/** What agents are told when a tool of theirs would reach the office itself. */
export const OFFICE_ADDRESS_REFUSAL = "The office's own console is not open to agents.";

/** What agents are told when a tool of theirs would open a file of this computer. */
export const FILE_ADDRESS_REFUSAL =
  'The floor browser opens web pages, not files of this computer: serve the page over http.';

const DEFAULT_PORTS: Readonly<Record<string, number>> = {
  'http:': 80,
  'https:': 443,
  'ws:': 80,
  'wss:': 443,
};

const URL_IN_TEXT = /\b[a-z][a-z0-9+.-]*:\/\/[^\s'"<>`\\]+/gi;
const HOST_PORT_IN_TEXT = /(?<![\w.:[-])(\[[0-9a-f:.]+\]|[a-z0-9][a-z0-9.-]*):(\d{1,5})(?!\d)/gi;
const LOOPBACK_V4 = /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const MAPPED_V4 = /^\[::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})\]$/;

/**
 * The addresses of the office itself: where it listens, as a web address would name it. Tools agents use on the web
 * must not reach them, so an agent cannot use the console, which the person alone is meant to use. Nothing is refused
 * until the office listens.
 */
@Injectable()
export class OfficeAddresses {
  private officePorts: readonly number[] = [];
  private officeHosts: readonly string[] = [];

  constructor(private readonly machine: MachineAddresses) {}

  /** Once the office listens: the ports it serves on (the console's too in development) and the names it was given. */
  listening(ports: readonly number[], hosts: readonly string[]): void {
    this.officePorts = [...ports];
    this.officeHosts = hosts.map((host) => this.hostOf(host));
  }

  ports(): readonly number[] {
    return this.officePorts;
  }

  /** Whether a web address (http, https, ws or wss) is the office's, however its host is spelled. */
  refuses(url: string): boolean {
    const parsed = this.parse(url);
    if (!parsed) return false;
    const port = Number(parsed.port || DEFAULT_PORTS[parsed.protocol]);
    return this.officePorts.includes(port) && this.isOfficeHost(this.hostOf(parsed.hostname));
  }

  /** Whether a text names the office anywhere: a web address, or a `host:port` pair as a command line has it. */
  named(text: string): boolean {
    const addresses = text.match(URL_IN_TEXT) ?? [];
    const pairs = [...text.matchAll(HOST_PORT_IN_TEXT)].map(
      ([, host, port]) => `http://${host}:${port}`,
    );
    return [...addresses, ...pairs].some((candidate) => this.refuses(candidate));
  }

  private parse(url: string): URL | undefined {
    const parsed = URL.parse(url);
    return parsed && parsed.protocol in DEFAULT_PORTS ? parsed : undefined;
  }

  /** A host as `URL` writes it: lower case, no trailing dot, IPv6 in brackets and compressed. */
  private hostOf(host: string): string {
    const bare = host.replace(/^\[|\]$/g, '');
    const parsed = URL.parse(`http://${bare.includes(':') ? `[${bare}]` : bare}`);
    return (parsed?.hostname ?? host.toLowerCase()).replace(/\.$/, '');
  }

  private isOfficeHost(host: string): boolean {
    const plain = this.unmapped(host);
    return (
      plain === 'localhost' ||
      plain.endsWith('.localhost') ||
      LOOPBACK_V4.test(plain) ||
      ['0.0.0.0', '[::]', '[::1]'].includes(plain) ||
      this.officeHosts.includes(plain) ||
      this.machine.addresses().some((address) => this.hostOf(address) === plain)
    );
  }

  /** An IPv4 address written as an IPv6 one (`::ffff:7f00:1`) is the IPv4 address. */
  private unmapped(host: string): string {
    const mapped = MAPPED_V4.exec(host);
    if (!mapped) return host;
    const [high, low] = [Number.parseInt(mapped[1]!, 16), Number.parseInt(mapped[2]!, 16)];
    return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
  }
}
