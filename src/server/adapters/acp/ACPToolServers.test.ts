import { stdioServer, toolServersFor } from './ACPToolServers';

const tools = { name: 'cubo', url: 'http://127.0.0.1:4517/mcp', token: 'key-1' };
const shim = { command: '/usr/bin/node', args: ['/office/mcp-shim.js'] };

describe('toolServersFor', () => {
  it('gives an agent that reaches HTTP servers the office’s server, with the task’s key', () => {
    // Act
    const servers = toolServersFor(tools, { mcpCapabilities: { http: true } }, shim);

    // Assert
    expect(servers).toEqual([
      {
        type: 'http',
        name: 'cubo',
        url: 'http://127.0.0.1:4517/mcp',
        headers: [{ name: 'Authorization', value: 'Bearer key-1' }],
      },
    ]);
  });

  it('gives any other agent the stdio shim, which finds the server through its environment', () => {
    // Act
    const servers = toolServersFor(tools, {}, shim);

    // Assert
    expect(servers).toEqual([
      {
        name: 'cubo',
        command: '/usr/bin/node',
        args: ['/office/mcp-shim.js'],
        env: [
          { name: 'CUBO_MCP_URL', value: 'http://127.0.0.1:4517/mcp' },
          { name: 'CUBO_MCP_TOKEN', value: 'key-1' },
        ],
      },
    ]);
  });

  it('passes the shim what its command needs in its environment, such as the desktop app’s marker', () => {
    // Arrange
    const desktopShim = { ...shim, env: { ELECTRON_RUN_AS_NODE: '1' } };

    // Act
    const servers = toolServersFor(tools, {}, desktopShim);

    // Assert
    expect(servers.map((server) => ('env' in server ? server.env : undefined))).toEqual([
      [
        { name: 'ELECTRON_RUN_AS_NODE', value: '1' },
        { name: 'CUBO_MCP_URL', value: 'http://127.0.0.1:4517/mcp' },
        { name: 'CUBO_MCP_TOKEN', value: 'key-1' },
      ],
    ]);
  });

  it.each([
    ['the session has no tools', undefined, { mcpCapabilities: { http: true } }],
    ['the agent cannot reach HTTP servers and there is no shim', tools, { mcpCapabilities: { http: false } }],
  ])('gives no servers when %s', (_case, endpoint, capabilities) => {
    // Act
    const servers = toolServersFor(endpoint, capabilities, undefined);

    // Assert
    expect(servers).toEqual([]);
  });
});

describe('stdioServer', () => {
  it('describes a server the agent starts itself, with its environment', () => {
    // Act
    const servers = [
      stdioServer({ name: 'browser', command: 'node', args: ['cli.js'], env: { A: '1' } }),
      stdioServer({ name: 'bare', command: 'tool', args: [] }),
    ];

    // Assert
    expect(servers).toEqual([
      { name: 'browser', command: 'node', args: ['cli.js'], env: [{ name: 'A', value: '1' }] },
      { name: 'bare', command: 'tool', args: [], env: [] },
    ]);
  });
});
