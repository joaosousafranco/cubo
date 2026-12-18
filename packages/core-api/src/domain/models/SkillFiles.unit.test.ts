import { TestModels } from '../../../test/TestModels';
import { InvalidSkillFailure } from './InvalidSkillFailure';
import { MAX_SKILL_FILE_TEXT, MAX_SKILL_FILES, MAX_SKILL_TEXT } from './Skill';

const models = new TestModels();

const NOW = '2026-12-11T10:00:00.000Z';
const SKILL =
  '---\nname: review-a-change\ndescription: Review a change before it lands.\n---\n\n# Review\nRead the diff.\n';

describe('SkillFiles', () => {
  it('reads a SKILL.md: its id, description, who runs it and its instructions', () => {
    // Act
    const [plain] = models.skillFiles.parseSkill(SKILL);
    const [invocable] = models.skillFiles.parseSkill(
      '﻿---\r\n  stray line\r\nname: "test-first"\r\ndescription: >-\r\n  Write the test\r\n  first.\r\nuser-invocable: yes\r\nother: x\r\n---\r\nDo it.',
    );

    // Assert
    expect({ plain, invocable }).toEqual({
      plain: {
        id: 'review-a-change',
        description: 'Review a change before it lands.',
        userInvocable: false,
        body: '# Review\nRead the diff.',
      },
      invocable: {
        id: 'test-first',
        description: 'Write the test first.',
        userInvocable: true,
        body: 'Do it.',
      },
    });
  });

  it.each([
    ['no frontmatter', 'Just text', /starts with frontmatter/],
    ['an unclosed frontmatter', '---\nname: x\n', /starts with frontmatter/],
    ['no name', '---\ndescription: d\n---\nx', /lower-case letters/],
    ['a name that is no id', '---\nname: Review It\ndescription: d\n---\nx', /lower-case letters/],
    ['a long name', `---\nname: ${'a'.repeat(65)}\ndescription: d\n---\nx`, /at most 64/],
    ['no description', '---\nname: x\n---\nbody', /needs a description/],
    [
      'a long description',
      `---\nname: x\ndescription: ${'d'.repeat(1025)}\n---\nbody`,
      /at most 1024/,
    ],
    ['no instructions', '---\nname: x\ndescription: d\n---\n  \n', /needs instructions/],
    [
      'too much text',
      `---\nname: x\ndescription: d\n---\n${'x'.repeat(MAX_SKILL_TEXT)}`,
      /at most 100000/,
    ],
  ])('refuses %s', (_, text, why) => {
    // Act
    const [, failure] = models.skillFiles.parseSkill(text);

    // Assert
    expect(failure).toBeInstanceOf(InvalidSkillFailure);
    expect(failure?.message).toMatch(why);
  });

  it('makes a skill, new or replacing one, always the user’s', () => {
    // Act
    const [fresh] = models.skillFiles.skillFrom(`${SKILL}\r\n`, NOW);
    const [replaced] = models.skillFiles.skillFrom(SKILL, NOW, {
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const [, invalid] = models.skillFiles.skillFrom('nope', NOW);

    // Assert
    expect({ fresh, created: replaced?.createdAt, invalid }).toEqual({
      fresh: {
        id: 'review-a-change',
        description: 'Review a change before it lands.',
        userInvocable: false,
        text: SKILL.trim(),
        builtIn: false,
        createdAt: NOW,
        updatedAt: NOW,
      },
      created: '2026-01-01T00:00:00.000Z',
      invalid: expect.any(InvalidSkillFailure),
    });
  });

  it('keeps the files of a skill’s folder that are text, inside it and within the limits', () => {
    // Arrange
    const big = 'x'.repeat(MAX_SKILL_FILE_TEXT);
    const files = [
      { path: 'scripts/run.sh', text: 'echo' },
      { path: '../escape.sh', text: 'no' },
      { path: 'a/./b.md', text: 'no' },
      { path: '/etc/passwd', text: 'no' },
      { path: 'SKILL.md', text: 'no' },
      { path: 'logo.png', text: 'P\0NG' },
      { path: 'huge.txt', text: `${big}x` },
      { path: 'big/0.txt', text: 'x' },
      ...[1, 2, 3, 4].map((n) => ({ path: `big/${n}.txt`, text: big })),
      ...Array.from({ length: MAX_SKILL_FILES }, (_, n) => ({
        path: `z/${String(n).padStart(2, '0')}.md`,
        text: 'z',
      })),
    ];

    // Act
    const kept = models.skillFiles.skillFilesFrom(files);

    // Assert
    expect({
      first: kept.slice(0, 5).map((file) => file.path),
      count: kept.length,
      last: kept.at(-1)?.path,
    }).toEqual({
      first: ['big/0.txt', 'big/1.txt', 'big/2.txt', 'big/3.txt', 'scripts/run.sh'],
      count: MAX_SKILL_FILES,
      last: 'z/44.md',
    });
  });

  it('keeps a replaced skill’s files', () => {
    // Act
    const [skill] = models.skillFiles.skillFrom(SKILL, NOW, {
      files: [{ path: 'a.md', text: 'A' }],
    });
    const [bare] = models.skillFiles.skillFrom(SKILL, NOW, { files: [] });

    // Assert
    expect({ files: skill?.files, bare: bare && 'files' in bare }).toEqual({
      files: [{ path: 'a.md', text: 'A' }],
      bare: false,
    });
  });

  it('lists a person’s skills in their instructions, and nothing without any', () => {
    // Act
    const section = models.skillFiles.skillsSection([
      { id: 'review-a-change', description: 'Review a change.', userInvocable: false },
      { id: 'test-first', description: 'Write the test first.', userInvocable: true },
    ]);

    // Assert
    expect([section, models.skillFiles.skillsSection([])]).toEqual([
      '## Your skills\nBefore work a skill covers, read it with the office tool `skills_read` and follow it.\n- review-a-change: Review a change.\n- test-first: Write the test first. (the user may also ask for it by name)',
      undefined,
    ]);
  });
});
