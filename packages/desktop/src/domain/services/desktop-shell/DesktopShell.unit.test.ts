import type { AppLifecycle } from '../../ports/AppLifecycle';
import type { ServerListener, ServerProcess } from '../../ports/ServerProcess';
import type { TrayItem } from '../../ports/TrayIcon';
import { TrayLanguage } from '../tray-language/TrayLanguage';
import { DesktopShell, STOP_TIMEOUT_MS } from './DesktopShell';

const URL = 'http://127.0.0.1:4517/?token=abc';
const FRESH = 'http://127.0.0.1:4517/?token=abc&fresh=1';

class FakeServer implements ServerProcess {
  listener: ServerListener | undefined;
  starts = 0;
  stops = 0;
  kills = 0;
  linkRequests = 0;
  start(listener: ServerListener): void {
    this.starts += 1;
    this.listener = listener;
  }
  stop(): void {
    this.stops += 1;
  }
  kill(): void {
    this.kills += 1;
  }
  requestConsoleLink(): void {
    this.linkRequests += 1;
  }
  link(url: string): void {
    this.listener?.consoleLink(url);
  }
  say(line: string): void {
    this.listener?.output(line);
  }
  complain(line: string): void {
    this.listener?.error(line);
  }
  exit(code: number | null): void {
    this.listener?.exited(code);
  }
}

class FakeApp implements AppLifecycle {
  secondInstance: (() => void) | undefined;
  quits = 0;
  constructor(private readonly alone = true) {}
  claimSingleInstance(): boolean {
    return this.alone;
  }
  onSecondInstance(listener: () => void): void {
    this.secondInstance = listener;
  }
  quit(): void {
    this.quits += 1;
  }
}

function setup({ alone = true, locale = 'en-GB' } = {}) {
  const server = new FakeServer();
  const app = new FakeApp(alone);
  const opened: string[] = [];
  const errors: { title: string; message: string }[] = [];
  const tray: { tooltip: string; items: readonly TrayItem[] }[] = [];
  const timers: { ms: number; action: () => void; cancelled: boolean }[] = [];
  const shell = new DesktopShell({
    server,
    app,
    tray: { show: (tooltip, items) => void tray.push({ tooltip, items }) },
    browser: { open: (url) => void opened.push(url) },
    dialog: { error: (title, message) => void errors.push({ title, message }) },
    labels: new TrayLanguage().labelsFor(locale),
    after: (ms, action) => {
      const timer = { ms, action, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
  });
  const click = (label: string) => tray[0]?.items.find((item) => item.label === label)?.action();
  return { shell, server, app, opened, errors, tray, timers, click };
}

describe('DesktopShell', () => {
  it('shows the tray menu and starts the office', () => {
    // Arrange
    const { shell, server, tray } = setup();

    // Act
    shell.start();

    // Assert
    expect({
      starts: server.starts,
      tray: tray.map((t) => [t.tooltip, t.items.map((item) => item.label)]),
    }).toEqual({
      starts: 1,
      tray: [['Cubo', ['Open Cubo', 'Quit']]],
    });
  });

  it('labels the menu in Portuguese on a Portuguese system', () => {
    // Arrange
    const { shell, tray } = setup({ locale: 'pt-PT' });

    // Act
    shell.start();

    // Assert
    expect(tray[0]?.items.map((item) => item.label)).toEqual(['Abrir o Cubo', 'Sair']);
  });

  it('only quits when another copy already runs: that copy opens the browser', () => {
    // Arrange
    const { shell, server, app, tray } = setup({ alone: false });

    // Act
    shell.start();

    // Assert
    expect({ starts: server.starts, tray: tray.length, quits: app.quits }).toEqual({
      starts: 0,
      tray: 0,
      quits: 1,
    });
  });

  it('opens the office in the browser once, when the server says where it runs', () => {
    // Arrange
    const { shell, server, opened } = setup();
    shell.start();

    // Act
    server.say('Some other line');
    server.say(`Cubo is running at ${URL}`);
    server.say(`Cubo is running at ${URL}`);

    // Assert
    expect(opened).toEqual([URL]);
  });

  it('asks the server for a fresh link from the tray, and does nothing before it runs', () => {
    // Arrange
    const { shell, server, opened, click } = setup();
    shell.start();

    // Act
    click('Open Cubo');
    const askedBeforeRunning = server.linkRequests;
    server.say(`Cubo is running at ${URL}`);
    click('Open Cubo');

    // Assert
    expect({ askedBeforeRunning, asked: server.linkRequests, opened }).toEqual({
      askedBeforeRunning: 0,
      asked: 1,
      opened: [URL],
    });
  });

  it('opens the link the server made for the tray, not the one it printed at the start', () => {
    // Arrange
    const { shell, server, opened, click } = setup();
    shell.start();
    server.say(`Cubo is running at ${URL}`);
    click('Open Cubo');

    // Act
    server.link(FRESH);

    // Assert
    expect(opened).toEqual([URL, FRESH]);
  });

  it('asks the server for a fresh link when the user starts the app again', () => {
    // Arrange
    const { shell, server, app, opened } = setup();
    shell.start();
    server.say(`Cubo is running at ${URL}`);

    // Act
    app.secondInstance?.();
    server.link(FRESH);

    // Assert
    expect({ asked: server.linkRequests, opened }).toEqual({ asked: 1, opened: [URL, FRESH] });
  });

  it.each([
    ['a file', 'file:///etc/passwd'],
    ['a program', 'ms-msdt:/id'],
    ['nothing', ''],
  ])('opens no link that is %s', (_name, link) => {
    // Arrange
    const { shell, server, opened } = setup();
    shell.start();
    server.say(`Cubo is running at ${URL}`);

    // Act
    server.link(link);

    // Assert
    expect(opened).toEqual([URL]);
  });

  it('stops the server on Quit and quits once it has ended', () => {
    // Arrange
    const { shell, server, app, timers, click } = setup();
    shell.start();
    server.say(`Cubo is running at ${URL}`);

    // Act
    click('Quit');
    const quitsWhileStopping = app.quits;
    server.exit(0);

    // Assert
    expect({
      stops: server.stops,
      quitsWhileStopping,
      quits: app.quits,
      timer: timers.map((t) => [t.ms, t.cancelled]),
    }).toEqual({ stops: 1, quitsWhileStopping: 0, quits: 1, timer: [[STOP_TIMEOUT_MS, true]] });
  });

  it('ends a server that does not stop in time', () => {
    // Arrange
    const { shell, server, app, timers, click } = setup();
    shell.start();
    click('Quit');

    // Act
    timers[0]?.action();
    server.exit(null);

    // Assert
    expect({ kills: server.kills, quits: app.quits, ms: STOP_TIMEOUT_MS }).toEqual({
      kills: 1,
      quits: 1,
      ms: 5000,
    });
  });

  it('asks the server to stop only once when Quit is chosen twice', () => {
    // Arrange
    const { shell, server, click } = setup();
    shell.start();

    // Act
    click('Quit');
    click('Quit');

    // Assert
    expect(server.stops).toBe(1);
  });

  it('shows what the server said when it cannot start, and quits', () => {
    // Arrange
    const { shell, server, app, errors, opened } = setup();
    shell.start();

    // Act
    server.complain('Cubo could not listen on 127.0.0.1:4517: Error: listen EADDRINUSE');
    server.exit(1);

    // Assert
    expect({ errors, quits: app.quits, opened }).toEqual({
      errors: [
        {
          title: 'Cubo could not start',
          message: 'Cubo could not listen on 127.0.0.1:4517: Error: listen EADDRINUSE',
        },
      ],
      quits: 1,
      opened: [],
    });
  });

  it('keeps only the last lines the server wrote to its errors', () => {
    // Arrange
    const { shell, server, errors } = setup();
    shell.start();

    // Act
    for (let line = 1; line <= 30; line += 1) server.complain(`line ${line}`);
    server.exit(1);

    // Assert
    const lines = errors[0]?.message.split('\n') ?? [];
    expect([lines.length, lines[0], lines.at(-1)]).toEqual([20, 'line 11', 'line 30']);
  });

  it('says how the server ended when it wrote nothing', () => {
    // Arrange
    const { shell, server, errors } = setup();
    shell.start();

    // Act
    server.exit(null);

    // Assert
    expect(errors).toEqual([
      {
        title: 'Cubo could not start',
        message: 'The office ended without a message (exit code none).',
      },
    ]);
  });

  it('tells the user when a running office stops by itself, and quits', () => {
    // Arrange
    const { shell, server, app, errors } = setup();
    shell.start();
    server.say(`Cubo is running at ${URL}`);

    // Act
    server.exit(3);

    // Assert
    expect({ errors, quits: app.quits }).toEqual({
      errors: [
        { title: 'Cubo stopped', message: 'The office ended without a message (exit code 3).' },
      ],
      quits: 1,
    });
  });

  it('quits at once when Quit is chosen after the server has ended', () => {
    // Arrange
    const { shell, server, app, click } = setup();
    shell.start();
    server.exit(1);

    // Act
    click('Quit');

    // Assert
    expect({ stops: server.stops, quits: app.quits }).toEqual({ stops: 0, quits: 2 });
  });
});
