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
});
