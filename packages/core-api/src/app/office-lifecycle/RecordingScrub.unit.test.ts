import { RecordingScrub } from '../../../test/RecordingScrub';

const scrub = new RecordingScrub({
  user: 'jdoe',
  host: 'jdoe-laptop.local',
  home: '/Users/jdoe',
  temp: ['/var/folders/ab/T/', '/private/var/folders/ab/T'],
});

describe('RecordingScrub', () => {
  it('keeps the temporary folders under a neutral one', () => {
    // Act
    const written = scrub.json([
      '/var/folders/ab/T/cubo-project-1',
      '/private/var/folders/ab/T/cubo-project-1',
    ]);

    // Assert
    expect(JSON.parse(written)).toEqual(['/tmp/cubo-project-1', '/tmp/cubo-project-1']);
  });

  it('replaces the home folder, the host and the user wherever a text holds them', () => {
    // Act
    const written = scrub.json({
      output: 'JDoe@jdoe-laptop /Users/jdoe/code on JDOE-LAPTOP.local by jdoe_bot',
    });

    // Assert
    expect(JSON.parse(written)).toEqual({
      output: 'user@host /home/user/code on host by user_bot',
    });
  });

  it('leaves longer words, keys and values that are not text as they are', () => {
    // Arrange
    const recording = { jdoe: 'jdoes', count: 2, open: true, task: null };

    // Act
    const written = scrub.json(recording);

    // Assert
    expect(JSON.parse(written)).toEqual(recording);
  });

  it('finds a Windows path whatever its backslashes are escaped to', () => {
    // Arrange
    const windows = new RecordingScrub({
      user: 'jdoe',
      host: '',
      home: 'C:\\Users\\jdoe',
      temp: ['C:\\Users\\jdoe\\AppData\\Local\\Temp'],
    });

    // Act
    const written = windows.json(['C:\\Users\\jdoe\\AppData\\Local\\Temp\\cubo-project-1']);

    // Assert
    expect(JSON.parse(written)).toEqual(['/tmp\\cubo-project-1']);
  });

  it('replaces nothing for a home of one character', () => {
    // Arrange
    const rootless = new RecordingScrub({ user: '', host: '', home: '/', temp: [] });

    // Act
    const written = rootless.json(['/srv/app']);

    // Assert
    expect(JSON.parse(written)).toEqual(['/srv/app']);
  });

  it.each([
    ['a colour code', '\u001b[32mjdoe@jdoe-laptop\u001b[0m', '\u001b[32muser@host\u001b[0m'],
    ['an erase code', '\u001b[Jjdoe', '\u001b[Juser'],
    ['a charset code', '\u001b(Bjdoe', '\u001b(Buser'],
  ])('replaces a name a terminal wrote right after %s', (_code, output, scrubbed) => {
    // Act
    const written = scrub.json({ data: output });

    // Assert
    expect(JSON.parse(written)).toEqual({ data: scrubbed });
  });

  it.each([
    ['split over two chunks', ['jd', 'oe$ ']],
    ['coloured in the middle', ['jd\u001b[1moe']],
    ['after a code that moves the cursor', ['cd\u001b[5Gjd', 'oe']],
    ['a home folder cut in two', ['cd /Users/j', 'doe']],
  ])('refuses to write terminal output that still names the machine: %s', (_case, chunks) => {
    // Arrange
    const events = chunks.map((data) => ({ type: 'terminal', tabId: 't1', data }));

    // Act
    const write = () => scrub.json({ events });

    // Assert
    expect(write).toThrow('The recording still names this machine');
  });

  it.each([
    ['a title split over two chunks', ['\u001b]0;jd', 'oe\u0007$ ']],
    ['a title ended the other way', ['\u001b]2;code on jdoe-lap', 'top\u001b\\']],
    ['a link split over two chunks', ['\u001b]8;;file:///Users/j', 'doe/a\u0007a']],
  ])('refuses to write a terminal title that still names the machine: %s', (_case, chunks) => {
    // Arrange
    const events = chunks.map((data) => ({ type: 'terminal', tabId: 't1', data }));

    // Act
    const write = () => scrub.json({ events });

    // Assert
    expect(write).toThrow('The recording still names this machine');
  });

  it('writes terminal titles that are already neutral, split or whole', () => {
    // Arrange
    const events = [
      '\u001b]0;user@host: /home/user\u0007',
      '\u001b]0;us',
      'er@host\u001b\\$ ',
      '\u001b]8;;file://host/home/user/a\u0007a\u001b]8;;\u0007',
    ].map((data) => ({ type: 'terminal', tabId: 't1', data }));

    // Act
    const written = scrub.json({ events });

    // Assert
    expect(JSON.parse(written)).toEqual({ events });
  });

  it('reads each tab’s output apart', () => {
    // Arrange
    const events = [
      { type: 'terminal', tabId: 't1', data: 'jd' },
      { type: 'terminal', tabId: 't2', data: 'oe' },
    ];

    // Act
    const written = scrub.json({ events });

    // Assert
    expect(JSON.parse(written)).toEqual({ events });
  });
});
