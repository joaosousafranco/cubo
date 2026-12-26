import { mock } from '@jsfsi-core/ts-crossplatform';

import type { MachineAddresses } from '../ports/MachineAddresses';
import { OFFICE_ADDRESS_REFUSAL, OfficeAddresses } from './OfficeAddresses';

const LAN = '192.168.1.20';

function listening(
  given: { ports?: number[]; hosts?: string[]; machine?: string[] } = {},
): OfficeAddresses {
  const addresses = new OfficeAddresses(
    mock<MachineAddresses>({ addresses: () => given.machine ?? [LAN, 'fe80::1', '10.0.0.5'] }),
  );
  addresses.listening(given.ports ?? [4517], given.hosts ?? ['127.0.0.1']);
  return addresses;
}

describe('OfficeAddresses', () => {
  it('says what agents are told', () => {
    expect(OFFICE_ADDRESS_REFUSAL).toBe("The office's own console is not open to agents.");
  });

  describe('the floor browsers’ debugging ports', () => {
    it('refuses a floor browser’s port from when it launches, and names it in a text', () => {
      // Arrange
      const addresses = listening();

      // Act
      const before = addresses.refuses('http://127.0.0.1:9222/json/version');
      addresses.browserListening('floor-1', 9222);
      const after = [
        addresses.refuses('http://127.0.0.1:9222/json/version'),
        addresses.refuses('ws://localhost:9222/devtools/browser/x'),
        addresses.refuses('http://example.com:9222/'),
        addresses.named('curl 127.0.0.1:9222/json'),
        addresses.ports(),
        addresses.refusedPorts(),
      ];

      // Assert
      expect([before, after]).toEqual([false, [true, true, false, true, [4517], [4517, 9222]]]);
    });

    it('keeps every port of a profile until its own browser ends, even when a relaunch overlaps', () => {
      // Arrange
      const addresses = listening();
      addresses.browserListening('floor-1', 9222);

      // Act
      addresses.browserListening('floor-1', 9333);
      addresses.browserEnded('floor-1', 9333);
      const oldStillRefused = addresses.refusedPorts();
      addresses.browserListening('floor-1', 9333);
      addresses.browserEnded('floor-1', 9222);
      const newStillRefused = addresses.refusedPorts();
      addresses.browserEnded('floor-1', 9333);

      // Assert
      expect([oldStillRefused, newStillRefused, addresses.refusedPorts()]).toEqual([
        [4517, 9222],
        [4517, 9333],
        [4517],
      ]);
    });

    it('tells a watcher when the refused ports change, until it stops watching', () => {
      // Arrange
      const addresses = listening();
      const heard: string[] = [];
      const stop = addresses.onRefusedPortsChange(() => heard.push('changed'));

      // Act
      addresses.browserListening('floor-1', 9222);
      addresses.browserEnded('floor-1', 1);
      addresses.browserEnded('floor-1', 9222);
      stop();
      addresses.browserListening('floor-2', 9333);

      // Assert
      expect(heard).toEqual(['changed', 'changed']);
    });
  });

  describe('refuses', () => {
    it.each([
      'http://127.0.0.1:4517/',
      'http://localhost:4517',
      'http://LOCALHOST.:4517/x',
      'http://[::1]:4517',
      'http://127.1:4517',
      'http://127.200.3.4:4517',
      'http://2130706433:4517',
      'http://0x7f.0.0.1:4517',
      'http://0.0.0.0:4517',
      'http://[::]:4517',
      'http://[::ffff:127.0.0.1]:4517',
      'http://app.localhost:4517',
      'ws://127.0.0.1:4517/api/events',
      'wss://127.0.0.1:4517/api/events',
      'https://user:pass@127.0.0.1:4517/',
      `http://${LAN}:4517`,
      'http://[fe80::1]:4517',
      'http://[::ffff:c0a8:114]:4517',
      'http://10.0.0.5:4517/api/snapshot',
    ])('the office address %s', (url) => {
      // Arrange
      const addresses = listening();

      // Act
      const refused = addresses.refuses(url);

      // Assert
      expect(refused).toBe(true);
    });

    it.each([
      'http://127.0.0.1:5173',
      'https://example.com',
      'https://example.com:4517',
      'http://192.168.1.21:4517',
      'http://127.0.0.1',
      'http://127.0.0.1:4518',
      'file:///127.0.0.1:4517',
      'about:blank',
      'not a url',
      '',
    ])('lets %s through', (url) => {
      // Arrange
      const addresses = listening();

      // Act
      const refused = addresses.refuses(url);

      // Assert
      expect(refused).toBe(false);
    });

    it('refuses the dev web port as well when the office has one', () => {
      // Arrange
      const addresses = listening({ ports: [4517, 4518] });

      // Act
      const refused = [
        addresses.refuses('http://127.0.0.1:4518'),
        addresses.refuses('http://127.0.0.1:4519'),
      ];

      // Assert
      expect(refused).toEqual([true, false]);
    });

    it('fills in the default port the URL leaves out', () => {
      // Arrange
      const web = listening({ ports: [80, 443] });

      // Act
      const refused = [
        web.refuses('http://localhost/'),
        web.refuses('https://localhost/'),
        web.refuses('ws://localhost/'),
        web.refuses('wss://localhost/'),
        web.refuses('http://localhost:8080/'),
      ];

      // Assert
      expect(refused).toEqual([true, true, true, true, false]);
    });

    it('refuses the host the office was told to serve, by name', () => {
      // Arrange
      const addresses = listening({ hosts: ['Office.Example.com', 'localhost'] });

      // Act
      const refused = [
        addresses.refuses('https://office.example.com:4517/'),
        addresses.refuses('https://other.example.com:4517/'),
      ];

      // Assert
      expect(refused).toEqual([true, false]);
    });

    it('keeps a name it was given that is no host, and still refuses the rest', () => {
      // Arrange
      const addresses = listening({ hosts: ['not a host'] });

      // Act
      const refused = [
        addresses.refuses('http://localhost:4517/'),
        addresses.refuses('http://elsewhere.example:4517/'),
      ];

      // Assert
      expect(refused).toEqual([true, false]);
    });

    it('reads the machine’s addresses at the time of the check, so a new VPN address counts', () => {
      // Arrange
      const found: string[] = [];
      const addresses = new OfficeAddresses(mock<MachineAddresses>({ addresses: () => found }));
      addresses.listening([4517], []);
      const before = addresses.refuses('http://172.16.0.9:4517');
      found.push('172.16.0.9');

      // Act
      const after = addresses.refuses('http://172.16.0.9:4517');

      // Assert
      expect({ before, after }).toEqual({ before: false, after: true });
    });

    it('refuses nothing before the office listens', () => {
      // Arrange
      const addresses = new OfficeAddresses(mock<MachineAddresses>({ addresses: () => [LAN] }));

      // Act
      const refused = addresses.refuses('http://127.0.0.1:4517/');

      // Assert
      expect(refused).toBe(false);
    });
  });

  describe('named', () => {
    it.each([
      'curl -s 127.0.0.1:4517/api/snapshot',
      'curl http://localhost:4517/api/commands/rules.add -X POST',
      'wget "http://[::1]:4517/"',
      'node -e "fetch(\'http://127.0.0.1:4517/mcp\')"',
      'curl 2130706433:4517',
      'curl [::1]:4517/x',
      `curl ${LAN}:4517`,
      '{"url":"http://app.localhost:4517/"}',
    ])('refuses a text that names the office: %s', (text) => {
      // Arrange
      const addresses = listening();

      // Act
      const refused = addresses.named(text);

      // Assert
      expect(refused).toBe(true);
    });

    it.each([
      'curl -s 127.0.0.1:5173/',
      'curl https://example.com/api',
      'npm test',
      'sleep 12:45',
      'git push origin main',
      'curl http://localhost:3000 http://example.com:4517',
      '',
    ])('lets a text that does not name it through: %s', (text) => {
      // Arrange
      const addresses = listening();

      // Act
      const refused = addresses.named(text);

      // Assert
      expect(refused).toBe(false);
    });

    it('refuses when only one of several addresses names the office', () => {
      // Arrange
      const addresses = listening();

      // Act
      const refused = addresses.named('curl https://example.com && curl localhost:4517');

      // Assert
      expect(refused).toBe(true);
    });
  });

  describe('ports', () => {
    it('lists the ports the office listens on', () => {
      // Arrange
      const addresses = listening({ ports: [4517, 4518] });

      // Act
      const ports = addresses.ports();

      // Assert
      expect(ports).toEqual([4517, 4518]);
    });
  });
});
